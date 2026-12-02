// Team API (staff OpenAPI · Team). Every route needs team.manage; every change writes
// audit_log with before/after. All reads and writes are filtered by the caller's tenant,
// so another tenant's user or invite is simply "not found".
//
//   GET    /team/users                       people + open invites (status filter)
//   POST   /team/invites                     { emails[], role | roles[] }
//   POST   /team/invites/{id}/resend
//   DELETE /team/invites/{id}
//   PATCH  /team/users/{id}                  { role | roles[] }   (last active admin protected)
//   POST   /team/users/{id}/deactivate       signs them out everywhere (last active admin protected)
//   POST   /team/users/{id}/reactivate
//   GET    /team/roles                       { role: permissions[] }
//   PUT    /team/roles/{role}/permissions    permissions[]  (admin locked; team.manage admin-only)
//   GET    /team/settings, PATCH /team/settings
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Queryable } from '../../db/index.js';
import { auditAs } from '../../lib/audit.js';
import { isUuid, requirePermission, requireStaff } from '../../middleware/auth.js';
import { AppError, conflict, invalid, notFound } from '../../middleware/errors.js';
import { primaryRole } from '../auth/me.routes.js';
import { emailSchema } from '../auth/email-rules.js';
import { revokeAllSessions } from '../auth/sessions.js';
import { PERMISSIONS } from '../auth/workspace.service.js';
import { checkRoleKeys, resendInvite } from './invites.service.js';

const lastAdmin = () => conflict('Someone else has to be an admin first. A workspace always needs an active admin.', 'last_admin');
const idParam = z.object({ id: z.string().refine(isUuid, 'Not found.') });

type UserRow = {
  id: string;
  name: string;
  email: string;
  sign_in_method: string;
  status: 'invited' | 'active' | 'deactivated';
  last_sign_in_at: Date | null;
  roles: string[];
};

const userDto = (u: UserRow) => ({
  kind: 'user' as const,
  id: u.id,
  name: u.name,
  email: u.email,
  role: primaryRole(u.roles),
  roles: u.roles,
  sign_in_method: u.sign_in_method,
  status: u.status,
  last_sign_in_at: u.last_sign_in_at,
});

const USER_SQL = `
  SELECT u.id, u.name, u.email, u.sign_in_method, u.status, u.last_sign_in_at,
         coalesce(array_agg(ur.role_key ORDER BY ur.role_key) FILTER (WHERE ur.role_key IS NOT NULL), '{}') AS roles
    FROM users u
    LEFT JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
   WHERE u.tenant_id = $1`;

async function getUser(db: Queryable, tenantId: string, userId: string) {
  const { rows } = await db.query<UserRow>(`${USER_SQL} AND u.id = $2 GROUP BY u.id`, [tenantId, userId]);
  if (!rows[0]) throw notFound('Person not found.');
  return rows[0];
}

/** Other active admins (enabled admin role) in the tenant, excluding `userId`. */
async function otherActiveAdmins(db: Queryable, tenantId: string, userId: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    `SELECT count(*) AS n FROM users u
       JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id AND ur.role_key = 'admin'
      WHERE u.tenant_id = $1 AND u.status = 'active' AND u.id <> $2`,
    [tenantId, userId],
  );
  return Number(rows[0]!.n);
}

const rolesBody = z
  .object({ role: z.string().trim().min(1).optional(), roles: z.array(z.string().trim().min(1)).max(10).optional() })
  .strict()
  .refine((b) => b.role || b.roles?.length, { message: 'Pick at least one role.', path: ['roles'] })
  .transform((b) => b.roles ?? [b.role!]);

const SETTINGS_KEYS = ['session_office_days', 'session_tablet_idle_min', 'po_approval_limit', 'quotation_valid_days'] as const;

async function settingsOf(db: Queryable, tenantId: string) {
  const { rows } = await db.query<{ sso_provider: string | null; email_domain: string | null; email_link_enabled: boolean; settings: Record<string, unknown> }>(
    `SELECT sso_provider, email_domain, email_link_enabled, settings FROM tenants WHERE id = $1`,
    [tenantId],
  );
  const t = rows[0]!;
  return {
    sso_provider: t.sso_provider,
    email_domain: t.email_domain,
    email_link_enabled: t.email_link_enabled,
    session_office_days: (t.settings.session_office_days as number | undefined) ?? 14,
    session_tablet_idle_min: (t.settings.session_tablet_idle_min as number | undefined) ?? 30,
    po_approval_limit: (t.settings.po_approval_limit as number | undefined) ?? null,
    quotation_valid_days: (t.settings.quotation_valid_days as number | undefined) ?? (t.settings.quotation_validity_days as number | undefined) ?? 30,
  };
}

export const teamRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  const guard = { preHandler: [requireStaff(), requirePermission('team.manage')] };

  // ---- people ---------------------------------------------------------------

  app.get('/team/users', guard, async (req) => {
    const { status } = z.object({ status: z.enum(['active', 'invited', 'deactivated']).optional() }).parse(req.query);
    const t = req.ctx.tenantId;
    const users = await db.query<UserRow>(`${USER_SQL} GROUP BY u.id ORDER BY u.status = 'deactivated', lower(u.name), u.email`, [t]);
    const invites = await db.query<{ id: string; email: string; role_keys: string[]; created_at: Date; expires_at: Date; invited_by: string | null }>(
      `SELECT i.id, i.email, i.role_keys, i.created_at, i.expires_at, inv.name AS invited_by
         FROM invites i LEFT JOIN users inv ON inv.tenant_id = i.tenant_id AND inv.id = i.invited_by
        WHERE i.tenant_id = $1 AND i.accepted_at IS NULL AND i.cancelled_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = i.tenant_id AND u.email = i.email AND u.status = 'active')
        ORDER BY i.created_at DESC`,
      [t],
    );
    const people = [
      ...users.rows.map(userDto),
      ...invites.rows.map((i) => ({
        kind: 'invite' as const,
        id: i.id,
        invite_id: i.id,
        name: '',
        email: i.email,
        role: primaryRole(i.role_keys),
        roles: [...i.role_keys].sort(),
        sign_in_method: 'email_link',
        status: 'invited' as const,
        last_sign_in_at: null,
        invited_at: i.created_at,
        expires_at: i.expires_at,
        expired: i.expires_at.getTime() < Date.now(),
        invited_by: i.invited_by,
      })),
    ];
    return status ? people.filter((p) => p.status === status) : people;
  });

  app.post('/team/invites', guard, async (req, reply) => {
    const body = z
      .object({
        emails: z.array(z.string()).min(1, 'Add at least one email.').max(50, 'Invite up to 50 people at a time.'),
        role: z.string().trim().min(1).optional(),
        roles: z.array(z.string().trim().min(1)).max(10).optional(),
      })
      .strict()
      .parse(req.body);
    const roleKeys = body.roles ?? (body.role ? [body.role] : []);
    await checkRoleKeys(db, req.ctx.tenantId, roleKeys);

    // Check every email before sending any invite.
    const emails: string[] = [];
    body.emails.forEach((e, i) => {
      const p = emailSchema.safeParse(e);
      if (!p.success) throw invalid(`emails.${i}`, `"${e}" isn't an email address.`);
      if (!emails.includes(p.data)) emails.push(p.data);
    });

    const created = [];
    for (const email of emails) {
      const { inviteId } = await app.deps.createInvite({ tenantId: req.ctx.tenantId, email, roleKeys, invitedBy: req.ctx.userId });
      created.push({ kind: 'invite' as const, id: inviteId, invite_id: inviteId, email, role: primaryRole(roleKeys), roles: [...roleKeys].sort(), status: 'invited' as const, sign_in_method: 'email_link', name: '', last_sign_in_at: null });
    }
    return reply.status(201).send(created);
  });

  app.post('/team/invites/:id/resend', guard, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const ok = await resendInvite(db, app.config.appUrl, req.ctx.tenantId, id, req.ctx.userId);
    if (!ok) throw notFound('Invite not found.');
    return reply.status(202).send();
  });

  app.delete('/team/invites/:id', guard, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    await db.transaction(async (tx) => {
      const { rows } = await tx.query<{ email: string }>(
        `UPDATE invites SET cancelled_at = now(), updated_at = now()
          WHERE id = $1 AND tenant_id = $2 AND accepted_at IS NULL AND cancelled_at IS NULL RETURNING email`,
        [id, req.ctx.tenantId],
      );
      if (!rows[0]) throw notFound('Invite not found.');
      await auditAs(tx, req.ctx, 'invite.cancel', 'invite', id, { email: rows[0].email, open: true }, { cancelled: true });
    });
    return reply.status(204).send();
  });

  app.patch('/team/users/:id', guard, async (req) => {
    const { id } = idParam.parse(req.params);
    const wanted = rolesBody.parse(req.body);
    const t = req.ctx.tenantId;
    const after = await db.transaction(async (tx) => {
      await tx.query(`SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE`, [t]);
      const before = await getUser(tx, t, id);
      if (before.status === 'deactivated') throw conflict('Reactivate this person before changing their role.', 'deactivated');
      const keys = await checkRoleKeys(tx, t, wanted);
      if (before.roles.includes('admin') && !keys.includes('admin') && before.status === 'active' && (await otherActiveAdmins(tx, t, id)) === 0) {
        throw lastAdmin();
      }
      await tx.query(`DELETE FROM user_roles WHERE tenant_id = $1 AND user_id = $2 AND NOT (role_key = ANY($3::text[]))`, [t, id, keys]);
      for (const k of keys) {
        await tx.query(`INSERT INTO user_roles (tenant_id, user_id, role_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [t, id, k]);
      }
      await tx.query(`UPDATE users SET updated_at = now() WHERE id = $1 AND tenant_id = $2`, [id, t]);
      const after = await getUser(tx, t, id);
      await auditAs(tx, req.ctx, 'user.roles', 'user', id, { roles: before.roles }, { roles: after.roles });
      return after;
    });
    return userDto(after);
  });

  app.post('/team/users/:id/deactivate', guard, async (req) => {
    const { id } = idParam.parse(req.params);
    const t = req.ctx.tenantId;
    const after = await db.transaction(async (tx) => {
      await tx.query(`SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE`, [t]);
      const before = await getUser(tx, t, id);
      if (id === req.ctx.userId) throw conflict("You can't deactivate yourself. Ask another admin.", 'self');
      if (before.status === 'deactivated') return before;
      if (before.roles.includes('admin') && before.status === 'active' && (await otherActiveAdmins(tx, t, id)) === 0) throw lastAdmin();
      await tx.query(`UPDATE users SET status = 'deactivated', updated_at = now() WHERE id = $1 AND tenant_id = $2`, [id, t]);
      await revokeAllSessions(tx, t, 'staff', id);
      await auditAs(tx, req.ctx, 'user.deactivate', 'user', id, { status: before.status }, { status: 'deactivated', sessions_revoked: true });
      return getUser(tx, t, id);
    });
    return userDto(after);
  });

  app.post('/team/users/:id/reactivate', guard, async (req) => {
    const { id } = idParam.parse(req.params);
    const t = req.ctx.tenantId;
    const after = await db.transaction(async (tx) => {
      const before = await getUser(tx, t, id);
      if (before.status !== 'deactivated') return before;
      await tx.query(`UPDATE users SET status = 'active', updated_at = now() WHERE id = $1 AND tenant_id = $2`, [id, t]);
      await auditAs(tx, req.ctx, 'user.reactivate', 'user', id, { status: before.status }, { status: 'active' });
      return getUser(tx, t, id);
    });
    return userDto(after);
  });

  // ---- roles and permissions ---------------------------------------------------

  app.get('/team/roles', guard, async (req) => {
    const { rows } = await db.query<{ key: string; perms: string[] }>(
      `SELECT tr.key, coalesce(array_agg(rp.permission ORDER BY rp.permission) FILTER (WHERE rp.allowed), '{}') AS perms
         FROM tenant_roles tr
         LEFT JOIN role_permissions rp ON rp.tenant_id = tr.tenant_id AND rp.role_key = tr.key
        WHERE tr.tenant_id = $1 AND tr.enabled AND tr.key <> 'supplier'
        GROUP BY tr.key ORDER BY tr.key`,
      [req.ctx.tenantId],
    );
    return Object.fromEntries(rows.map((r) => [r.key, r.perms]));
  });

  app.put('/team/roles/:role/permissions', guard, async (req) => {
    const { role } = z.object({ role: z.string().trim().min(1).max(40) }).parse(req.params);
    const perms = [...new Set(z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length).parse(req.body))].sort();
    if (role === 'admin' || role === 'supplier') throw new AppError(409, 'role_locked', `The ${role} role's permissions can't be changed.`);
    if (perms.includes('team.manage')) throw invalid('permissions', 'Only admins can invite people and change roles.', 'admin_only');
    const t = req.ctx.tenantId;
    return db.transaction(async (tx) => {
      const r = await tx.query(`SELECT 1 FROM tenant_roles WHERE tenant_id = $1 AND key = $2 AND enabled`, [t, role]);
      if (!r.rows.length) throw notFound('Role not found.');
      const before = await tx.query<{ permission: string }>(
        `SELECT permission FROM role_permissions WHERE tenant_id = $1 AND role_key = $2 AND allowed ORDER BY permission`,
        [t, role],
      );
      for (const p of PERMISSIONS) {
        await tx.query(
          `INSERT INTO role_permissions (tenant_id, role_key, permission, allowed) VALUES ($1, $2, $3, $4)
           ON CONFLICT (tenant_id, role_key, permission) DO UPDATE SET allowed = EXCLUDED.allowed, updated_at = now()
           WHERE role_permissions.allowed IS DISTINCT FROM EXCLUDED.allowed`,
          [t, role, p, perms.includes(p)],
        );
      }
      await auditAs(tx, req.ctx, 'role.permissions', 'role', null, { role, permissions: before.rows.map((x) => x.permission) }, { role, permissions: perms });
      return { role, permissions: perms };
    });
  });

  // ---- sign-in settings -----------------------------------------------------------

  app.get('/team/settings', guard, async (req) => settingsOf(db, req.ctx.tenantId));

  app.patch('/team/settings', guard, async (req) => {
    const body = z
      .object({
        sso_provider: z.enum(['microsoft', 'google']).nullable().optional(),
        email_domain: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Enter a domain like usstair.com.')
          .nullable()
          .optional(),
        email_link_enabled: z.boolean().optional(),
        session_office_days: z.number().int().min(1).max(90).optional(),
        session_tablet_idle_min: z.number().int().min(5).max(480).optional(),
        po_approval_limit: z.number().min(0).max(100_000_000).nullable().optional(),
        quotation_valid_days: z.number().int().min(1).max(365).optional(),
      })
      .strict()
      .parse(req.body);
    const t = req.ctx.tenantId;
    return db.transaction(async (tx) => {
      const before = await settingsOf(tx, t);
      const json: Record<string, unknown> = {};
      for (const k of SETTINGS_KEYS) if (body[k] !== undefined) json[k] = body[k];
      await tx.query(
        `UPDATE tenants SET
            sso_provider = CASE WHEN $2 THEN $3 ELSE sso_provider END,
            email_domain = CASE WHEN $4 THEN $5 ELSE email_domain END,
            email_link_enabled = coalesce($6, email_link_enabled),
            settings = settings || $7::jsonb,
            updated_at = now()
          WHERE id = $1`,
        [t, body.sso_provider !== undefined, body.sso_provider ?? null, body.email_domain !== undefined, body.email_domain ?? null, body.email_link_enabled ?? null, JSON.stringify(json)],
      );
      const after = await settingsOf(tx, t);
      await auditAs(tx, req.ctx, 'tenant.settings', 'tenant', t, before, after);
      return after;
    });
  });
};
