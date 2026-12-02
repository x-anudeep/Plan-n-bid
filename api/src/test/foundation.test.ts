import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createPgliteDb } from '../db/pglite.js';
import { migrationFiles, runMigrations, runSeed } from '../db/migrations.js';
import { withTenant } from '../db/index.js';
import { requirePermission, requireStaff } from '../middleware/auth.js';
import { buildApp } from '../server.js';
import { C, P, T1, T2, U, setup } from './helpers.js';

describe('migrations and seed', () => {
  it('apply on an empty database, and a second run applies nothing', async () => {
    const db = await createPgliteDb();
    try {
      const applied = await runMigrations(db);
      expect(applied).toEqual(migrationFiles().map((f) => f.split('/').pop()));
      expect(await runMigrations(db)).toEqual([]);
      const { rows } = await db.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
      );
      expect(rows.map((r) => r.table_name)).toEqual(
        expect.arrayContaining([
          'tenants', 'users', 'tenant_roles', 'user_roles', 'role_permissions', 'invites', 'login_links', 'sessions',
          'customer_companies', 'customer_users', 'auth_codes', 'projects', 'project_files', 'activity', 'audit_log',
          'onboarding_answers', 'tenant_trades', 'planned_seats', 'custom_field_definitions', 'onboarding_applies',
        ]),
      );
    } finally {
      await db.close();
    }
  });

  it('seed (with demo data) runs twice without duplicates', async () => {
    const db = await createPgliteDb({ migrate: true });
    const counts = async () => {
      const out: Record<string, number> = {};
      for (const t of ['tenants', 'users', 'user_roles', 'tenant_roles', 'role_permissions', 'customer_companies', 'customer_users', 'projects']) {
        out[t] = Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`)).rows[0]!.n);
      }
      return out;
    };
    try {
      await runSeed(db, { demo: true });
      const first = await counts();
      await runSeed(db, { demo: true });
      expect(await counts()).toEqual(first);

      // U.S. Stair has ~20 projects across every stage, some unassigned; Test Fab Co has 3.
      const t1 = await db.query<{ stage: string; unassigned: boolean }>(`SELECT stage, estimator_id IS NULL AS unassigned FROM projects WHERE tenant_id = $1`, [T1]);
      expect(t1.rows).toHaveLength(20);
      expect(new Set(t1.rows.map((r) => r.stage))).toEqual(new Set(['new', 'takeoff', 'estimate', 'quotation_sent', 'revision_requested', 'awarded', 'lost']));
      expect(t1.rows.some((r) => r.unassigned)).toBe(true);
      expect((await db.query(`SELECT 1 FROM projects WHERE tenant_id = $1`, [T2])).rows).toHaveLength(3);
    } finally {
      await db.close();
    }
  });

  it('default roles and permissions match README §5.2, with supplier reserved', async () => {
    const db = await createPgliteDb({ migrate: true, seed: true });
    try {
      const { rows } = await db.query<{ role_key: string; perms: string[] }>(
        `SELECT tr.key AS role_key, coalesce(array_agg(rp.permission ORDER BY rp.permission) FILTER (WHERE rp.allowed), '{}') AS perms
           FROM tenant_roles tr LEFT JOIN role_permissions rp ON rp.tenant_id = tr.tenant_id AND rp.role_key = tr.key
          WHERE tr.tenant_id = $1 GROUP BY tr.key ORDER BY tr.key`,
        [T1],
      );
      const m = Object.fromEntries(rows.map((r) => [r.role_key, r.perms]));
      expect(m.admin).toHaveLength(7);
      expect(m.pm).toEqual(['prices.view', 'projects.manage', 'quotations.send', 'takeoff_estimate']);
      expect(m.estimator).toEqual(['prices.view', 'takeoff_estimate']);
      expect(m.purchasing).toEqual(['bids_pos', 'prices.view']);
      expect(m.detailer).toEqual(['detailing_receiving']);
      expect(m.sales).toEqual(['quotations.send']);
      expect(m.supplier).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('a row can never point at another tenant’s row', async () => {
    const db = await createPgliteDb({ migrate: true, seed: true });
    try {
      // Tenant 1 project assigned to a tenant 2 estimator.
      await expect(db.query(`UPDATE projects SET estimator_id = $1 WHERE id = $2`, [U.otherEstimator, P.b2611])).rejects.toThrow();
      // Tenant 2 user given a tenant 1 role row.
      await expect(db.query(`INSERT INTO user_roles (tenant_id, user_id, role_key) VALUES ($1, $2, 'pm')`, [T1, U.otherAdmin])).rejects.toThrow();
      // Enum check
      await expect(db.query(`UPDATE projects SET stage = 'bogus' WHERE id = $1`, [P.b2611])).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it('withTenant sets app.tenant_id for the transaction', async () => {
    const db = await createPgliteDb({ migrate: true });
    try {
      const v = await withTenant(db, T2, (tx) => tx.query<{ v: string }>(`SELECT current_setting('app.tenant_id') AS v`));
      expect(v.rows[0]!.v).toBe(T2);
    } finally {
      await db.close();
    }
  });
});

describe('server skeleton', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    t = await setup();
  });
  afterAll(async () => {
    await t.close();
  });

  it('GET /health', async () => {
    const res = await t.app.inject({ url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('unknown routes are 404 in the error shape', async () => {
    const res = await t.app.inject({ url: '/api/staff/v1/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'not_found', message: 'Not found.', field: null });
  });

  it('401 without a user, staff /me with one', async () => {
    const none = await t.app.inject({ url: '/api/staff/v1/me' });
    expect(none.statusCode).toBe(401);
    expect(none.json()).toEqual({ code: 'unauthorized', message: 'Please sign in.', field: null });

    const res = await t.app.inject({ url: '/api/staff/v1/me', headers: t.as(U.pm) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      user: { id: U.pm, name: 'Priya PM', role: 'pm' },
      roles: ['estimator', 'pm'],
      portal: 'staff',
      onboarding_required: false,
      tenant: { id: T1, name: 'U.S. Stair Corporation', slug: 'us-stair' },
    });
  });

  it('admin of a tenant that has not onboarded must onboard', async () => {
    const res = await t.app.inject({ url: '/api/staff/v1/me', headers: t.as(U.newAdmin) });
    expect(res.json()).toMatchObject({ portal: 'admin', onboarding_required: true });
  });

  it('deactivated users are rejected', async () => {
    expect((await t.app.inject({ url: '/api/staff/v1/me', headers: t.as(U.departed) })).statusCode).toBe(401);
  });

  it('customer /me; customers get 401 on staff routes and staff get 401 on customer routes', async () => {
    const me = await t.app.inject({ url: '/api/customer/v1/me', headers: t.as(C.casey) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ portal: 'customer', user: { email: 'casey@buildco.test' }, company: { name: 'BuildCo General Contractors' } });
    expect((await t.app.inject({ url: '/api/staff/v1/me', headers: t.as(C.casey) })).statusCode).toBe(401);
    expect((await t.app.inject({ url: '/api/customer/v1/me', headers: t.as(U.admin) })).statusCode).toBe(401);
  });
});

describe('middleware', () => {
  async function appWithProbe(config: Parameters<typeof buildApp>[0]['config']) {
    const db = await createPgliteDb({ migrate: true, seed: true });
    const app = await buildApp({ db, config });
    app.get('/probe/team', { preHandler: [requireStaff(), requirePermission('team.manage')] }, async () => ({ ok: true }));
    app.post('/probe/validate', async (req) => z.object({ email: z.string().email('Enter an email.') }).parse(req.body));
    app.get('/probe/conflict', async () => {
      const { conflict } = await import('../middleware/errors.js');
      throw conflict('Taken.', 'conflict', 'email');
    });
    await app.ready();
    return { app, close: async () => { await app.close(); await db.close(); } };
  }

  it('requirePermission returns 403 without the permission and passes with it', async () => {
    const { app, close } = await appWithProbe({ nodeEnv: 'test', devAuth: true });
    try {
      const denied = await app.inject({ url: '/probe/team', headers: { 'x-dev-user-id': U.evan } });
      expect(denied.statusCode).toBe(403);
      expect(denied.json()).toEqual({ code: 'forbidden', message: "You don't have permission to do that.", field: null });
      expect((await app.inject({ url: '/probe/team', headers: { 'x-dev-user-id': U.admin } })).statusCode).toBe(200);
      expect((await app.inject({ url: '/probe/team' })).statusCode).toBe(401);
    } finally {
      await close();
    }
  });

  it('validation errors are 422 with the field; conflicts are 409', async () => {
    const { app, close } = await appWithProbe({ nodeEnv: 'test', devAuth: true });
    try {
      const bad = await app.inject({ method: 'POST', url: '/probe/validate', payload: { email: 'nope' } });
      expect(bad.statusCode).toBe(422);
      expect(bad.json()).toEqual({ code: 'invalid', message: 'Enter an email.', field: 'email' });
      const c = await app.inject({ url: '/probe/conflict' });
      expect(c.statusCode).toBe(409);
      expect(c.json()).toEqual({ code: 'conflict', message: 'Taken.', field: 'email' });
    } finally {
      await close();
    }
  });

  it('the dev stub refuses to run in production', async () => {
    const db = await createPgliteDb({ migrate: true, seed: true });
    try {
      await expect(buildApp({ db, config: { nodeEnv: 'production', devAuth: true } })).rejects.toThrow(/production/);
    } finally {
      await db.close();
    }
    // And with dev auth off (what loadConfig always gives in production) the header is ignored.
    const { app, close } = await appWithProbe({ nodeEnv: 'production', devAuth: false });
    try {
      expect((await app.inject({ url: '/probe/team', headers: { 'x-dev-user-id': U.admin } })).statusCode).toBe(401);
    } finally {
      await close();
    }
  });

  it('loadConfig never turns dev auth on in production', async () => {
    const { loadConfig } = await import('../config.js');
    expect(loadConfig({ NODE_ENV: 'production', DEV_AUTH: '1' }).devAuth).toBe(false);
    expect(loadConfig({ NODE_ENV: 'development', DEV_AUTH: '1' }).devAuth).toBe(true);
    expect(loadConfig({ NODE_ENV: 'development' }).devAuth).toBe(false);
  });
});
