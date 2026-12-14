import { afterEach, describe, expect, it } from 'vitest';
import { clearSentEmails, sentEmails } from '../../../lib/email.js';
import { setup, T1, T3, U } from '../../../test/helpers.js';
import type { CreateInvite } from '../../team/invites.service.js';

/** README §8 answers: 2 estimators, 1 PM, stairs + railings, one person is both PM and estimator. */
const E2E_ANSWERS: Record<string, unknown> = {
  company: { name: 'NewCo Metals', email_domain: 'newco.test' },
  sign_in: { provider: 'microsoft', email_link: true },
  trades: { keys: ['stairs', 'railings'], other: [] },
  team_size: { estimating: 2, project_management: 1, purchasing: 0, detailing: 0, sales: 0 },
  people: {
    people: [
      { name: 'Pat Both', email: 'pat@newco.test', job: 'project_management' },
      { name: 'Eve Est', email: 'eve@newco.test', job: 'estimating' },
    ],
  },
  multi_role: { people: [{ name: 'Pat Both', roles: ['pm', 'estimator'] }] },
  quote_approver: { role: 'pm' },
  po_approval: { role: 'admin', limit: 10000 },
  detailing: { mode: 'outside' },
  customer_types: { types: ['gc', 'erector'] },
  policies: { quotation_validity_days: 45, upload_limit_mb: 100 },
  restricted: { takes_restricted: false, allowed_roles: [] },
  custom_fields: { fields: [{ label: 'Bond required', type: 'bool', required: false }] },
};

let t: Awaited<ReturnType<typeof setup>>;
afterEach(async () => {
  await t.close();
  clearSentEmails();
});

const api = (user: string, method: 'GET' | 'PUT' | 'POST', url: string, payload?: unknown) =>
  t.app.inject({ method, url: `/api/staff/v1${url}`, headers: t.as(user), payload: payload as object });

async function answerAll(user: string, answers = E2E_ANSWERS) {
  for (const [key, answer] of Object.entries(answers)) {
    const res = await api(user, 'PUT', `/onboarding/answers/${key}`, { answer });
    expect(res.statusCode, `${key}: ${res.body}`).toBe(200);
  }
}

const q = async <R>(sql: string, params: unknown[] = []) => (await t.db.query<R>(sql, params)).rows;

describe('onboarding questions and answers', () => {
  it('only team.manage may use onboarding', async () => {
    t = await setup();
    expect((await t.app.inject({ url: '/api/staff/v1/onboarding' })).statusCode).toBe(401);
    for (const u of [U.pm, U.evan, U.paul]) {
      expect((await api(u, 'GET', '/onboarding')).statusCode).toBe(403);
      expect((await api(u, 'PUT', '/onboarding/answers/company', { answer: { name: 'x', email_domain: 'x.com' } })).statusCode).toBe(403);
      expect((await api(u, 'GET', '/onboarding/preview')).statusCode).toBe(403);
      expect((await api(u, 'POST', '/onboarding/apply')).statusCode).toBe(403);
    }
  });

  it('lists questions, validates and saves answers, and resumes', async () => {
    t = await setup();
    const first = (await api(U.newAdmin, 'GET', '/onboarding')).json();
    expect(first).toMatchObject({ status: 'not_started', version: 1, next_key: 'company', complete: false });
    expect(first.questions).toHaveLength(15);
    expect(first.groups.map((g: { key: string }) => g.key)).toEqual([
      'company', 'portals', 'sign_in', 'trades', 'team', 'people', 'approvals', 'customers', 'policies', 'custom_fields',
    ]);

    const bad = await api(U.newAdmin, 'PUT', '/onboarding/answers/company', { answer: { name: 'NewCo', email_domain: 'not a domain' } });
    expect(bad.statusCode).toBe(422);
    expect(bad.json()).toMatchObject({ code: 'invalid', field: 'answer.email_domain' });
    expect((await api(U.newAdmin, 'PUT', '/onboarding/answers/nope', { answer: {} })).statusCode).toBe(404);

    const ok = await api(U.newAdmin, 'PUT', '/onboarding/answers/company', { answer: { name: 'NewCo', email_domain: 'NewCo.test' } });
    expect(ok.json()).toMatchObject({ answer: { email_domain: 'newco.test' }, status: 'in_progress' });
    const again = (await api(U.newAdmin, 'GET', '/onboarding')).json();
    expect(again).toMatchObject({ status: 'in_progress', next_key: 'business' });
    expect(again.questions[0].answer).toEqual({ name: 'NewCo', email_domain: 'newco.test' });
  });

  it('answers are tenant-isolated', async () => {
    t = await setup();
    await answerAll(U.newAdmin);
    const other = (await api(U.otherAdmin, 'GET', '/onboarding')).json();
    expect(other.questions.every((x: { answer: unknown }) => x.answer === null)).toBe(true);
    expect((await q(`SELECT 1 FROM onboarding_answers WHERE tenant_id <> $1`, [T3])).length).toBe(0);
  });
});

describe('preview and apply', () => {
  it('cannot apply until required questions are answered', async () => {
    t = await setup();
    const p = (await api(U.newAdmin, 'GET', '/onboarding/preview')).json();
    expect(p.ready).toBe(false);
    expect(p.missing).toContain('company');
    const res = await api(U.newAdmin, 'POST', '/onboarding/apply');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'incomplete' });
  });

  it('README §8: preview → apply → roles, permissions, seats, invites, status', async () => {
    t = await setup();
    await answerAll(U.newAdmin);

    const preview = (await api(U.newAdmin, 'GET', '/onboarding/preview')).json();
    expect(preview.ready).toBe(true);
    expect(preview.diff.first_apply).toBe(true);
    expect(preview.config.seats).toEqual([
      { name: 'Pat Both', email: 'pat@newco.test', role_keys: ['pm', 'estimator'] },
      { name: 'Eve Est', email: 'eve@newco.test', role_keys: ['estimator'] },
    ]);
    expect(preview.diff.seats.new).toHaveLength(2);

    const res = await api(U.newAdmin, 'POST', '/onboarding/apply');
    expect(res.statusCode).toBe(200);
    expect(res.json().invites).toEqual({ sent: ['pat@newco.test', 'eve@newco.test'], linked: [], failed: [] });

    // Roles and permissions match the answers.
    const roles = await q<{ key: string; enabled: boolean }>(`SELECT key, enabled FROM tenant_roles WHERE tenant_id = $1 ORDER BY key`, [T3]);
    expect(Object.fromEntries(roles.map((r) => [r.key, r.enabled]))).toMatchObject({
      admin: true, pm: true, estimator: true, purchasing: false, detailer: false, sales: false, supplier: false,
    });
    const senders = await q<{ role_key: string }>(
      `SELECT role_key FROM role_permissions WHERE tenant_id = $1 AND permission = 'quotations.send' AND allowed ORDER BY role_key`,
      [T3],
    );
    expect(senders.map((r) => r.role_key)).toEqual(['admin', 'pm']);

    // Invites for each planned seat with an email; status applied; settings; trades; custom fields.
    const invites = await q<{ email: string; role_keys: string[] }>(`SELECT email, role_keys FROM invites WHERE tenant_id = $1 ORDER BY email`, [T3]);
    expect(invites).toEqual([
      { email: 'eve@newco.test', role_keys: ['estimator'] },
      { email: 'pat@newco.test', role_keys: ['pm', 'estimator'] },
    ]);
    expect(sentEmails().map((e) => e.to).sort()).toEqual(['eve@newco.test', 'pat@newco.test']);
    const seats = await q<{ status: string; invite_id: string | null }>(`SELECT status, invite_id FROM planned_seats WHERE tenant_id = $1`, [T3]);
    expect(seats.every((s) => s.status === 'invited' && s.invite_id)).toBe(true);

    const tenant = (await q<{ name: string; onboarding_status: string; sso_provider: string; settings: Record<string, unknown> }>(
      `SELECT name, onboarding_status, sso_provider, settings FROM tenants WHERE id = $1`,
      [T3],
    ))[0]!;
    expect(tenant).toMatchObject({ name: 'NewCo Metals', onboarding_status: 'applied', sso_provider: 'microsoft' });
    expect(tenant.settings).toMatchObject({ po_approval_limit: 10000, quotation_validity_days: 45, upload_limit_mb: 100 });
    const trades = await q<{ key: string }>(`SELECT key FROM tenant_trades WHERE tenant_id = $1 AND enabled ORDER BY key`, [T3]);
    expect(trades.map((r) => r.key)).toEqual(['railings', 'stairs']);
    expect((await q(`SELECT 1 FROM custom_field_definitions WHERE tenant_id = $1 AND key = 'bond_required'`, [T3])).length).toBe(1);

    // The admin no longer needs onboarding.
    expect((await api(U.newAdmin, 'GET', '/me')).json().onboarding_required).toBe(false);
  });

  it('applying twice creates no duplicates and sends no second invites', async () => {
    t = await setup();
    await answerAll(U.newAdmin);
    await api(U.newAdmin, 'POST', '/onboarding/apply');
    const counts = async () => ({
      seats: (await q(`SELECT 1 FROM planned_seats WHERE tenant_id = $1`, [T3])).length,
      invites: (await q(`SELECT 1 FROM invites WHERE tenant_id = $1`, [T3])).length,
      roles: (await q(`SELECT 1 FROM tenant_roles WHERE tenant_id = $1`, [T3])).length,
      perms: (await q(`SELECT 1 FROM role_permissions WHERE tenant_id = $1`, [T3])).length,
      trades: (await q(`SELECT 1 FROM tenant_trades WHERE tenant_id = $1`, [T3])).length,
      fields: (await q(`SELECT 1 FROM custom_field_definitions WHERE tenant_id = $1`, [T3])).length,
    });
    const before = await counts();

    const preview = (await api(U.newAdmin, 'GET', '/onboarding/preview')).json();
    expect(preview.diff.has_changes).toBe(false);
    expect(preview.diff.seats.unchanged).toHaveLength(2);

    const second = (await api(U.newAdmin, 'POST', '/onboarding/apply')).json();
    expect(second.invites).toEqual({ sent: [], linked: [], failed: [] });
    expect(await counts()).toEqual(before);
    expect((await q(`SELECT 1 FROM onboarding_applies WHERE tenant_id = $1`, [T3])).length).toBe(2);
  });

  it('changed answers → only the difference is applied', async () => {
    t = await setup();
    await answerAll(U.newAdmin);
    await api(U.newAdmin, 'POST', '/onboarding/apply');
    const stamp = async () =>
      (await q<{ updated_at: Date }>(`SELECT updated_at FROM role_permissions WHERE tenant_id = $1 AND role_key = 'estimator' AND permission = 'prices.view'`, [T3]))[0]!
        .updated_at;
    const estimatorStamp = await stamp();

    // Add one salesperson with an email; make sales the quote approver.
    await api(U.newAdmin, 'PUT', '/onboarding/answers/team_size', {
      answer: { estimating: 2, project_management: 1, purchasing: 0, detailing: 0, sales: 1 },
    });
    await api(U.newAdmin, 'PUT', '/onboarding/answers/people', {
      answer: { people: [...(E2E_ANSWERS.people as { people: object[] }).people, { name: 'Sal Sales', email: 'sal@newco.test', job: 'sales' }] },
    });
    await api(U.newAdmin, 'PUT', '/onboarding/answers/quote_approver', { answer: { role: 'sales' } });

    const { diff } = (await api(U.newAdmin, 'GET', '/onboarding/preview')).json();
    expect(diff.first_apply).toBe(false);
    expect(diff.roles.enabled).toEqual(['sales']);
    // The first apply took quotations.send from sales (pm approved); now sales approves again.
    expect(diff.permissions.granted).toEqual([{ role: 'sales', permission: 'quotations.send' }]);
    expect(diff.permissions.revoked).toEqual([{ role: 'pm', permission: 'quotations.send' }]);
    expect(diff.seats.new).toEqual([{ name: 'Sal Sales', email: 'sal@newco.test', role_keys: ['sales'] }]);
    expect(diff.seats.unchanged).toHaveLength(2);

    const res = (await api(U.newAdmin, 'POST', '/onboarding/apply')).json();
    expect(res.invites.sent).toEqual(['sal@newco.test']);
    expect(await stamp()).toEqual(estimatorStamp); // untouched row
    const senders = await q<{ role_key: string }>(
      `SELECT role_key FROM role_permissions WHERE tenant_id = $1 AND permission = 'quotations.send' AND allowed ORDER BY role_key`,
      [T3],
    );
    expect(senders.map((r) => r.role_key)).toEqual(['admin', 'sales']);
  });

  it('never removes users or the last admin; roles people hold stay on', async () => {
    t = await setup();
    // U.S. Stair already has estimators. Answer "no estimators" and apply as its admin.
    await answerAll(U.admin, { ...E2E_ANSWERS, company: { name: 'U.S. Stair', email_domain: 'usstair.test' }, people: { people: [] }, multi_role: { people: [] }, team_size: { estimating: 0, project_management: 0, purchasing: 0, detailing: 0, sales: 0 } });
    const { diff } = (await api(U.admin, 'GET', '/onboarding/preview')).json();
    expect(diff.roles.kept_in_use.map((k: { key: string }) => k.key).sort()).toEqual(['estimator', 'pm', 'purchasing']);
    expect((await api(U.admin, 'POST', '/onboarding/apply')).statusCode).toBe(200);

    const users = await q<{ status: string }>(`SELECT status FROM users WHERE tenant_id = $1 ORDER BY id`, [T1]);
    expect(users.filter((u) => u.status === 'active')).toHaveLength(5);
    expect(users.filter((u) => u.status === 'deactivated')).toHaveLength(1);
    const est = await q<{ enabled: boolean }>(`SELECT enabled FROM tenant_roles WHERE tenant_id = $1 AND key = 'estimator'`, [T1]);
    expect(est[0]!.enabled).toBe(true);
    // Admin keeps team.manage, so the admin can still manage the team.
    expect((await api(U.admin, 'GET', '/me')).json().permissions).toContain('team.manage');
    expect((await api(U.evan, 'GET', '/projects')).statusCode).toBe(200);
  });

  it('a failed invite does not roll back the config; the next apply retries it', async () => {
    let fail = true;
    const sent: string[] = [];
    const createInvite: CreateInvite = async ({ email }) => {
      if (fail && email.startsWith('eve')) throw new Error('SMTP down');
      sent.push(email);
      return { inviteId: (await t.db.query<{ id: string }>(
        `INSERT INTO invites (tenant_id, email, role_keys, token_hash, expires_at) VALUES ($1, $2, '{pm}', 'h-' || gen_random_uuid(), now() + interval '1 day') RETURNING id`,
        [T3, email],
      )).rows[0]!.id };
    };
    t = await setup({ createInvite });
    await answerAll(U.newAdmin);
    const first = (await api(U.newAdmin, 'POST', '/onboarding/apply')).json();
    expect(first.invites.sent).toEqual(['pat@newco.test']);
    expect(first.invites.failed).toEqual([{ email: 'eve@newco.test', message: 'SMTP down' }]);
    expect((await q<{ onboarding_status: string }>(`SELECT onboarding_status FROM tenants WHERE id = $1`, [T3]))[0]!.onboarding_status).toBe('applied');

    fail = false;
    const second = (await api(U.newAdmin, 'POST', '/onboarding/apply')).json();
    expect(second.invites.sent).toEqual(['eve@newco.test']);
    expect(sent).toEqual(['pat@newco.test', 'eve@newco.test']);
  });

  it('links an existing pending invite instead of sending another', async () => {
    t = await setup();
    await t.db.query(
      `INSERT INTO invites (tenant_id, email, role_keys, token_hash, expires_at) VALUES ($1, 'pat@newco.test', '{pm}', 'h', now() + interval '1 day')`,
      [T3],
    );
    await answerAll(U.newAdmin);
    const res = (await api(U.newAdmin, 'POST', '/onboarding/apply')).json();
    expect(res.invites).toMatchObject({ sent: ['eve@newco.test'], linked: ['pat@newco.test'] });
    expect((await q(`SELECT 1 FROM invites WHERE tenant_id = $1 AND email = 'pat@newco.test'`, [T3])).length).toBe(1);
  });

  it('business and portals answers land in tenant settings; customer portal off closes customer sign-up', async () => {
    t = await setup();
    await answerAll(U.newAdmin, {
      ...E2E_ANSWERS,
      business: { kind: 'fabricator', manufacturing: 'outside', manufacturer_name: 'Desert Steel Works' },
      portals: { customer: false },
    });
    expect((await api(U.newAdmin, 'PUT', '/onboarding/answers/business', { answer: { kind: 'installer', manufacturing: 'outside' } })).json()).toMatchObject({
      field: 'answer.manufacturer_name',
    });
    expect((await api(U.newAdmin, 'POST', '/onboarding/apply')).statusCode).toBe(200);
    const [tenant] = await q<{ settings: Record<string, unknown> }>(`SELECT settings FROM tenants WHERE id = $1`, [T3]);
    expect(tenant!.settings).toMatchObject({
      business_kind: 'fabricator',
      manufacturing: 'outside',
      manufacturer_name: 'Desert Steel Works',
      portals: { staff: true, customer: false, supplier: false },
    });
    const signup = await t.app.inject({ method: 'POST', url: '/api/customer/v1/auth/signup', payload: { email: 'x@gc.test', persona: 'other', tenant: 'newco' } });
    expect(signup.json()).toMatchObject({ code: 'portal_off' });
  });

  it('tenant isolation: applying in one tenant changes nothing in another', async () => {
    t = await setup();
    const snapshot = async () => JSON.stringify(await q(`SELECT key, enabled FROM tenant_roles WHERE tenant_id = $1 ORDER BY key`, [T1]));
    const before = await snapshot();
    await answerAll(U.newAdmin);
    await api(U.newAdmin, 'POST', '/onboarding/apply');
    expect(await snapshot()).toBe(before);
    expect((await q(`SELECT 1 FROM planned_seats WHERE tenant_id <> $1`, [T3])).length).toBe(0);
  });
});

describe('README §8 end to end (Person B parts)', () => {
  it('onboarding config drives New project; assign; estimator visibility; tenant isolation', async () => {
    t = await setup();
    await answerAll(U.admin, {
      ...E2E_ANSWERS,
      company: { name: 'U.S. Stair', email_domain: 'usstair.test' },
      people: { people: [] },
      multi_role: { people: [] },
      custom_fields: { fields: [{ label: 'Bond required', type: 'bool', required: true }] },
    });
    expect((await api(U.admin, 'POST', '/onboarding/apply')).statusCode).toBe(200);

    // New project screen options come from the applied config.
    const o = (await api(U.admin, 'GET', '/projects/options')).json();
    expect(o.trades.map((x: { key: string }) => x.key).sort()).toEqual(['railings', 'stairs']);
    expect(o.custom_fields).toMatchObject([{ key: 'bond_required', type: 'bool', required: true }]);
    expect(o.upload_limit_mb).toBe(100);

    // Required custom field enforced; then created with a B-#### number.
    expect((await api(U.admin, 'POST', '/projects', { name: 'E2E Stair' })).json()).toMatchObject({ field: 'custom_fields.bond_required' });
    const created = await api(U.admin, 'POST', '/projects', { name: 'E2E Stair', trade: 'stairs', custom_fields: { bond_required: true } });
    expect(created.statusCode).toBe(201);
    const p = created.json();
    expect(p.number).toMatch(/^B-\d{4}$/);

    // Assign → the estimator sees it; another estimator and another tenant do not.
    expect((await t.app.inject({ method: 'PATCH', url: `/api/staff/v1/projects/${p.id}`, headers: t.as(U.admin), payload: { estimator_id: U.evan } })).statusCode).toBe(200);
    const mine = (await api(U.evan, 'GET', '/projects?estimator=me')).json();
    expect(mine.items.map((x: { id: string }) => x.id)).toContain(p.id);
    expect((await api(U.erin, 'GET', `/projects/${p.id}`)).statusCode).toBe(404);
    expect((await api(U.otherAdmin, 'GET', `/projects/${p.id}`)).statusCode).toBe(404);
    expect(T1).toBeTruthy();
  });
});
