import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearSentEmails, sentEmails } from '../../../lib/email.js';
import { T1, T2, U, setup } from '../../../test/helpers.js';
import { makeCreateInvite } from '../invites.service.js';

type T = Awaited<ReturnType<typeof setup>>;
let t: T;

beforeEach(async () => {
  clearSentEmails();
  t = await setup();
});
afterEach(async () => {
  await t.close();
});

const api = (as: string, method: string, url: string, payload?: unknown) =>
  t.app.inject({ method: method as 'GET', url: `/api/staff/v1${url}`, headers: t.as(as), payload: payload as object });
const q = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await t.db.query<R>(sql, params)).rows;
const tokenIn = (to: string) => decodeURIComponent(/token=([^\s&]+)/.exec([...sentEmails()].reverse().find((e) => e.to === to)!.text)![1]!);

describe('createInvite', () => {
  const invite = (email: string, roleKeys: string[], tenantId = T1, invitedBy: string = U.admin) =>
    makeCreateInvite(t.db, 'http://app.test')({ tenantId, email, roleKeys, invitedBy });

  it('creates an open invite, stores only the token hash, emails the accept link, and audits', async () => {
    const { inviteId } = await invite('Ana@UsStair.test', ['pm', 'estimator']);
    const [row] = await q<{ email: string; role_keys: string[]; token_hash: string }>(`SELECT email, role_keys, token_hash FROM invites WHERE id = $1`, [inviteId]);
    expect(row).toMatchObject({ email: 'ana@usstair.test', role_keys: ['estimator', 'pm'] });
    const mail = sentEmails().at(-1)!;
    expect(mail.to).toBe('ana@usstair.test');
    expect(mail.subject).toBe('Alex Admin invited you to U.S. Stair Corporation on PLAN N BID');
    expect(mail.text).toContain('http://app.test/accept-invite?token=');
    expect(mail.text).not.toContain(row!.token_hash);
    expect(await q(`SELECT action, entity_id FROM audit_log WHERE action = 'invite.create'`)).toEqual([{ action: 'invite.create', entity_id: inviteId }]);
  });

  it('validates roles exist, are enabled, and are never supplier', async () => {
    await expect(invite('a@usstair.test', ['wizard'])).rejects.toMatchObject({ status: 422, code: 'invalid_role' });
    await expect(invite('a@usstair.test', ['supplier'])).rejects.toMatchObject({ status: 422, code: 'invalid_role' });
    await expect(invite('a@usstair.test', [])).rejects.toMatchObject({ status: 422 });
    await t.db.query(`UPDATE tenant_roles SET enabled = false WHERE tenant_id = $1 AND key = 'sales'`, [T1]);
    await expect(invite('a@usstair.test', ['sales'])).rejects.toMatchObject({ status: 422, code: 'invalid_role' });
    expect(await q(`SELECT 1 FROM invites`)).toHaveLength(0);
  });

  it('rejects emails outside the company domain while email links are off', async () => {
    await expect(invite('tom@gmail.com', ['detailer'])).resolves.toMatchObject({ inviteId: expect.any(String) });
    await t.db.query(`UPDATE tenants SET email_link_enabled = false WHERE id = $1`, [T1]);
    await expect(invite('ray@gmail.com', ['detailer'])).rejects.toMatchObject({ status: 422, code: 'outside_domain' });
    await expect(invite('ray@usstair.test', ['detailer'])).resolves.toBeTruthy();
  });

  it('dedupes open invites: same id, one row, newest link and roles win', async () => {
    const a = await invite('ana@usstair.test', ['estimator']);
    const first = tokenIn('ana@usstair.test');
    const b = await invite('ana@usstair.test', ['pm']);
    expect(b.inviteId).toBe(a.inviteId);
    expect(await q(`SELECT role_keys FROM invites WHERE email = 'ana@usstair.test'`)).toEqual([{ role_keys: ['pm'] }]);
    // The first link no longer works; the new one does.
    expect((await t.app.inject({ method: 'POST', url: '/api/staff/v1/auth/invite/lookup', payload: { token: first } })).statusCode).toBe(422);
    expect((await t.app.inject({ method: 'POST', url: '/api/staff/v1/auth/invite/lookup', payload: { token: tokenIn('ana@usstair.test') } })).statusCode).toBe(200);
  });

  it("can't invite someone who is already active on the team", async () => {
    await expect(invite('pm@usstair.test', ['pm'])).rejects.toMatchObject({ status: 409, code: 'already_member' });
  });
});

describe('team API permissions', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/team/users'],
    ['POST', '/team/invites', { emails: ['x@usstair.test'], role: 'pm' }],
    ['POST', '/team/invites/00000000-0000-4000-f000-000000000001/resend'],
    ['DELETE', '/team/invites/00000000-0000-4000-f000-000000000001'],
    ['PATCH', `/team/users/${U.evan}`, { role: 'pm' }],
    ['POST', `/team/users/${U.evan}/deactivate`],
    ['POST', `/team/users/${U.departed}/reactivate`],
    ['GET', '/team/roles'],
    ['PUT', '/team/roles/pm/permissions', ['projects.manage']],
    ['GET', '/team/settings'],
    ['PATCH', '/team/settings', { email_link_enabled: false }],
  ];

  it('every route is 403 for non-admins (even a PM) and 401 when signed out', async () => {
    for (const [m, url, body] of routes) {
      expect((await api(U.pm, m, url, body)).statusCode, `${m} ${url}`).toBe(403);
      expect((await api(U.evan, m, url, body)).statusCode, `${m} ${url}`).toBe(403);
      expect((await t.app.inject({ method: m as 'GET', url: `/api/staff/v1${url}`, payload: body as object })).statusCode).toBe(401);
    }
    expect(await q(`SELECT 1 FROM audit_log`)).toHaveLength(0);
  });
});

describe('people', () => {
  it('lists users and open invites with role, status, sign-in method; filters by status', async () => {
    await api(U.admin, 'POST', '/team/invites', { emails: ['ana@usstair.test'], roles: ['pm', 'estimator'] });
    const all = (await api(U.admin, 'GET', '/team/users')).json();
    expect(all.find((p: { email: string }) => p.email === 'pm@usstair.test')).toMatchObject({ kind: 'user', role: 'pm', roles: ['estimator', 'pm'], status: 'active', sign_in_method: 'email_link' });
    expect(all.find((p: { email: string }) => p.email === 'ana@usstair.test')).toMatchObject({ kind: 'invite', status: 'invited', roles: ['estimator', 'pm'], invited_by: 'Alex Admin' });
    // Tenant scoped: nobody from Test Fab Co.
    expect(all.some((p: { email: string }) => p.email.endsWith('@second.test'))).toBe(false);
    const invited = (await api(U.admin, 'GET', '/team/users?status=invited')).json();
    expect(invited.map((p: { email: string }) => p.email)).toEqual(['ana@usstair.test']);
    expect((await api(U.admin, 'GET', '/team/users?status=deactivated')).json().map((p: { email: string }) => p.email)).toEqual(['gone@usstair.test']);
  });

  it('POST /team/invites validates every email before sending any', async () => {
    const r = await api(U.admin, 'POST', '/team/invites', { emails: ['ok@usstair.test', 'nope'], role: 'pm' });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ field: 'emails.1' });
    expect(sentEmails()).toHaveLength(0);
    const ok = await api(U.admin, 'POST', '/team/invites', { emails: ['a@usstair.test', 'b@usstair.test', 'a@usstair.test'], role: 'detailer' });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().map((p: { email: string }) => p.email)).toEqual(['a@usstair.test', 'b@usstair.test']);
  });

  it('resend sends a new link; cancel stops the invite from being accepted', async () => {
    const [inv] = (await api(U.admin, 'POST', '/team/invites', { emails: ['ana@usstair.test'], role: 'estimator' })).json();
    const old = tokenIn('ana@usstair.test');
    expect((await api(U.admin, 'POST', `/team/invites/${inv.id}/resend`)).statusCode).toBe(202);
    const fresh = tokenIn('ana@usstair.test');
    expect(fresh).not.toBe(old);
    expect((await api(U.admin, 'DELETE', `/team/invites/${inv.id}`)).statusCode).toBe(204);
    const accept = await t.app.inject({ method: 'POST', url: '/api/staff/v1/auth/accept-invite', payload: { token: fresh } });
    expect(accept.statusCode).toBe(422);
    expect((await api(U.admin, 'DELETE', `/team/invites/${inv.id}`)).statusCode).toBe(404);
    const actions = (await q<{ action: string }>(`SELECT action FROM audit_log ORDER BY at, action`)).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['invite.create', 'invite.resend', 'invite.cancel']));
  });

  it('change roles (several allowed) with before/after in the audit log', async () => {
    const r = await api(U.admin, 'PATCH', `/team/users/${U.evan}`, { roles: ['estimator', 'purchasing'] });
    expect(r.json()).toMatchObject({ id: U.evan, roles: ['estimator', 'purchasing'] });
    expect((await api(U.evan, 'GET', '/me')).json().permissions).toEqual(['bids_pos', 'prices.view', 'takeoff_estimate']);
    const [a] = await q(`SELECT before, after FROM audit_log WHERE action = 'user.roles'`);
    expect(a).toEqual({ before: { roles: ['estimator'] }, after: { roles: ['estimator', 'purchasing'] } });
    expect((await api(U.admin, 'PATCH', `/team/users/${U.evan}`, { roles: ['supplier'] })).statusCode).toBe(422);
  });

  it('the last active admin cannot be demoted or deactivated (409)', async () => {
    const demote = await api(U.admin, 'PATCH', `/team/users/${U.admin}`, { role: 'pm' });
    expect(demote.statusCode).toBe(409);
    expect(demote.json()).toMatchObject({ code: 'last_admin' });
    // With a second admin, the first can step down; then the second is the last one.
    await api(U.admin, 'PATCH', `/team/users/${U.pm}`, { roles: ['admin', 'pm'] });
    expect((await api(U.admin, 'PATCH', `/team/users/${U.admin}`, { role: 'pm' })).statusCode).toBe(200);
    expect((await api(U.pm, 'POST', `/team/users/${U.admin}/deactivate`)).statusCode).toBe(200);
    // Priya is now the only active admin. Even someone else holding team.manage (e.g. a
    // role configured by onboarding) can't deactivate or demote her.
    await api(U.pm, 'POST', `/team/users/${U.admin}/reactivate`);
    await t.db.query(`UPDATE role_permissions SET allowed = true WHERE tenant_id = $1 AND role_key = 'pm' AND permission = 'team.manage'`, [T1]);
    await t.db.query(`INSERT INTO role_permissions (tenant_id, role_key, permission, allowed) VALUES ($1, 'pm', 'team.manage', true) ON CONFLICT DO NOTHING`, [T1]);
    expect((await api(U.admin, 'POST', `/team/users/${U.pm}/deactivate`)).json()).toMatchObject({ code: 'last_admin' });
    expect((await api(U.admin, 'PATCH', `/team/users/${U.pm}`, { role: 'estimator' })).json()).toMatchObject({ code: 'last_admin' });
    expect(await q(`SELECT status FROM users WHERE id = $1`, [U.pm])).toEqual([{ status: 'active' }]);
  });

  it("you can't deactivate yourself", async () => {
    await api(U.admin, 'PATCH', `/team/users/${U.pm}`, { roles: ['admin', 'pm'] });
    expect((await api(U.pm, 'POST', `/team/users/${U.pm}/deactivate`)).json()).toMatchObject({ code: 'self' });
  });

  it('deactivation revokes sessions at once; reactivation lets them sign in again', async () => {
    await t.app.inject({ method: 'POST', url: '/api/staff/v1/auth/email-link', payload: { email: 'evan@usstair.test' } });
    const link = decodeURIComponent(/link=([^\s&]+)/.exec(sentEmails().at(-1)!.text)![1]!);
    const signIn = await t.app.inject({ method: 'POST', url: '/api/staff/v1/auth/email-link/consume', payload: { token: link } });
    const cookie = String([signIn.headers['set-cookie']].flat()[0]).split(';')[0]!;
    expect((await t.app.inject({ url: '/api/staff/v1/me', headers: { cookie } })).statusCode).toBe(200);

    expect((await api(U.admin, 'POST', `/team/users/${U.evan}/deactivate`)).json()).toMatchObject({ status: 'deactivated' });
    expect(await q(`SELECT 1 FROM sessions WHERE subject_id = $1 AND revoked_at IS NULL`, [U.evan])).toHaveLength(0);
    expect((await t.app.inject({ url: '/api/staff/v1/me', headers: { cookie } })).statusCode).toBe(401);

    expect((await api(U.admin, 'POST', `/team/users/${U.evan}/reactivate`)).json()).toMatchObject({ status: 'active' });
    expect((await t.app.inject({ url: '/api/staff/v1/me', headers: { cookie } })).statusCode).toBe(401); // old session stays revoked
  });
});

describe('roles and permissions', () => {
  it('GET /team/roles is the role → permissions matrix (no supplier)', async () => {
    const m = (await api(U.admin, 'GET', '/team/roles')).json();
    expect(Object.keys(m).sort()).toEqual(['admin', 'detailer', 'estimator', 'pm', 'purchasing', 'sales']);
    expect(m.pm).toEqual(['prices.view', 'projects.manage', 'quotations.send', 'takeoff_estimate']);
  });

  it('PUT replaces a role’s permissions and affects its holders right away', async () => {
    const r = await api(U.admin, 'PUT', '/team/roles/estimator/permissions', ['takeoff_estimate']);
    expect(r.json()).toEqual({ role: 'estimator', permissions: ['takeoff_estimate'] });
    expect((await api(U.evan, 'GET', '/me')).json().permissions).toEqual(['takeoff_estimate']);
    const [a] = await q(`SELECT before, after FROM audit_log WHERE action = 'role.permissions'`);
    expect(a).toEqual({ before: { role: 'estimator', permissions: ['prices.view', 'takeoff_estimate'] }, after: { role: 'estimator', permissions: ['takeoff_estimate'] } });
  });

  it('admin permissions are locked and team.manage is admin-only', async () => {
    expect((await api(U.admin, 'PUT', '/team/roles/admin/permissions', [])).json()).toMatchObject({ code: 'role_locked' });
    expect((await api(U.admin, 'PUT', '/team/roles/supplier/permissions', ['bids_pos'])).json()).toMatchObject({ code: 'role_locked' });
    expect((await api(U.admin, 'PUT', '/team/roles/pm/permissions', ['team.manage'])).json()).toMatchObject({ code: 'admin_only' });
    expect((await api(U.admin, 'PUT', '/team/roles/pm/permissions', ['not.a.permission'])).statusCode).toBe(422);
    expect((await api(U.admin, 'PUT', '/team/roles/nope/permissions', [])).statusCode).toBe(404);
  });
});

describe('settings', () => {
  it('PATCH /team/settings updates sign-in settings and is audited', async () => {
    const r = await api(U.admin, 'PATCH', '/team/settings', { email_link_enabled: false, sso_provider: 'microsoft', session_office_days: 7 });
    expect(r.json()).toMatchObject({ email_link_enabled: false, sso_provider: 'microsoft', session_office_days: 7, email_domain: 'usstair.test' });
    expect((await api(U.admin, 'GET', '/team/settings')).json()).toMatchObject({ email_link_enabled: false, session_tablet_idle_min: 30 });
    expect(await q(`SELECT 1 FROM audit_log WHERE action = 'tenant.settings'`)).toHaveLength(1);
    expect((await api(U.admin, 'PATCH', '/team/settings', { email_domain: 'not a domain' })).statusCode).toBe(422);
  });
});

describe('tenant isolation', () => {
  it("tenant B's admin gets 404 on tenant A's people and invites", async () => {
    const [inv] = (await api(U.admin, 'POST', '/team/invites', { emails: ['ana@usstair.test'], role: 'pm' })).json();
    expect((await api(U.otherAdmin, 'PATCH', `/team/users/${U.evan}`, { role: 'pm' })).statusCode).toBe(404);
    expect((await api(U.otherAdmin, 'POST', `/team/users/${U.evan}/deactivate`)).statusCode).toBe(404);
    expect((await api(U.otherAdmin, 'POST', `/team/users/${U.departed}/reactivate`)).statusCode).toBe(404);
    expect((await api(U.otherAdmin, 'POST', `/team/invites/${inv.id}/resend`)).statusCode).toBe(404);
    expect((await api(U.otherAdmin, 'DELETE', `/team/invites/${inv.id}`)).statusCode).toBe(404);
    expect(await q(`SELECT status FROM users WHERE id = $1`, [U.evan])).toEqual([{ status: 'active' }]);
  });

  it('changes in tenant A never affect tenant B', async () => {
    const snapshot = async () =>
      JSON.stringify({
        perms: await q(`SELECT role_key, permission, allowed FROM role_permissions WHERE tenant_id = $1 ORDER BY 1, 2`, [T2]),
        tenant: await q(`SELECT email_link_enabled, sso_provider, settings FROM tenants WHERE id = $1`, [T2]),
        users: await q(`SELECT id, status FROM users WHERE tenant_id = $1 ORDER BY id`, [T2]),
      });
    const before = await snapshot();
    await api(U.admin, 'PUT', '/team/roles/estimator/permissions', []);
    await api(U.admin, 'PATCH', '/team/settings', { email_link_enabled: false, sso_provider: 'google' });
    await api(U.admin, 'POST', `/team/users/${U.evan}/deactivate`);
    expect(await snapshot()).toBe(before);
    // Tenant B's estimator keeps their permissions.
    expect((await api(U.otherEstimator, 'GET', '/me')).json().permissions).toEqual(['prices.view', 'takeoff_estimate']);
  });

  it('a user from tenant B gets 404 for tenant A ids (never 403, never data)', async () => {
    const r = await api(U.otherAdmin, 'PATCH', `/team/users/${U.pm}`, { role: 'pm' });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ code: 'not_found', message: 'Person not found.', field: null });
  });
});
