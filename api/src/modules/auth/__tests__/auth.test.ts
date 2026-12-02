import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearSentEmails, sentEmails } from '../../../lib/email.js';
import { C, T1, T2, U, setup } from '../../../test/helpers.js';
import { hashToken, newToken } from '../tokens.js';

type T = Awaited<ReturnType<typeof setup>>;
let t: T;

beforeEach(async () => {
  clearSentEmails();
  // Real sessions only: no dev header shortcut in these tests.
  t = await setup({ config: { devAuth: false } });
});
afterEach(async () => {
  await t.close();
});

const post = (url: string, payload?: unknown, cookie?: string) =>
  t.app.inject({ method: 'POST', url, payload: payload as object, headers: cookie ? { cookie } : {} });
const get = (url: string, cookie?: string) => t.app.inject({ url, headers: cookie ? { cookie } : {} });

/** "name=value" from a response's Set-Cookie. */
function cookieFrom(res: { headers: Record<string, unknown> }, name: string): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : [raw];
  const c = list.map(String).find((x) => x.startsWith(`${name}=`));
  if (!c) throw new Error(`no ${name} cookie`);
  return c.split(';')[0]!;
}
const lastEmail = (to: string) => [...sentEmails()].reverse().find((e) => e.to === to);
const linkToken = (to: string) => decodeURIComponent(/[?&]link=([^\s&]+)/.exec(lastEmail(to)!.text)![1]!);
const codeFor = (to: string) => /\b(\d{6})\b/.exec(lastEmail(to)!.text)![1]!;

async function staffSignIn(email: string) {
  expect((await post('/api/staff/v1/auth/email-link', { email })).statusCode).toBe(202);
  const res = await post('/api/staff/v1/auth/email-link/consume', { token: linkToken(email) });
  expect(res.statusCode).toBe(200);
  return { res, cookie: cookieFrom(res, 'pnb_staff_session') };
}

async function customerSignUp(email: string, persona = 'general_contractor') {
  expect((await post('/api/customer/v1/auth/signup', { email, persona })).statusCode).toBe(202);
  const res = await post('/api/customer/v1/auth/verify', { email, code: codeFor(email) });
  expect(res.statusCode).toBe(200);
  return { res, cookie: cookieFrom(res, 'pnb_session') };
}

describe('staff email-link sign-in', () => {
  it('signs an invited user in with a session cookie; /me works with the cookie', async () => {
    const { res, cookie } = await staffSignIn('pm@usstair.test');
    expect(res.json()).toMatchObject({ user: { id: U.pm }, portal: 'staff', roles: ['estimator', 'pm'] });
    const raw = String([res.headers['set-cookie']].flat().find((c) => String(c).startsWith('pnb_staff_session=')));
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Lax/);
    expect(raw).toMatch(/Secure/);
    expect(raw).toMatch(/Path=\/api\/staff\/v1/);
    expect((await get('/api/staff/v1/me', cookie)).json()).toMatchObject({ user: { email: 'pm@usstair.test' } });
  });

  it('stores only hashes of link tokens', async () => {
    await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test' });
    const token = linkToken('pm@usstair.test');
    const { rows } = await t.db.query<{ token_hash: string }>(`SELECT token_hash FROM login_links`);
    expect(rows).toEqual([{ token_hash: hashToken(token) }]);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('unknown, deactivated and existing emails get the same response', async () => {
    const a = await post('/api/staff/v1/auth/email-link', { email: 'nobody@usstair.test' });
    const b = await post('/api/staff/v1/auth/email-link', { email: 'gone@usstair.test' });
    const c = await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test' });
    for (const r of [a, b, c]) {
      expect(r.statusCode).toBe(202);
      expect(r.body).toBe('');
    }
    expect(sentEmails().map((e) => e.to)).toEqual(['pm@usstair.test']);
  });

  it('a link works once', async () => {
    await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test' });
    const token = linkToken('pm@usstair.test');
    expect((await post('/api/staff/v1/auth/email-link/consume', { token })).statusCode).toBe(200);
    const again = await post('/api/staff/v1/auth/email-link/consume', { token });
    expect(again.statusCode).toBe(401);
    expect(again.json()).toMatchObject({ code: 'link_invalid' });
  });

  it('an expired link fails', async () => {
    await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test' });
    await t.db.query(`UPDATE login_links SET expires_at = now() - interval '1 second'`);
    expect((await post('/api/staff/v1/auth/email-link/consume', { token: linkToken('pm@usstair.test') })).statusCode).toBe(401);
  });

  it('a made-up token fails', async () => {
    expect((await post('/api/staff/v1/auth/email-link/consume', { token: newToken() })).statusCode).toBe(401);
  });

  it('sign-out revokes the session', async () => {
    const { cookie } = await staffSignIn('pm@usstair.test');
    const out = await post('/api/staff/v1/auth/logout', undefined, cookie);
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/Max-Age=0/);
    expect((await get('/api/staff/v1/me', cookie)).statusCode).toBe(401);
  });

  it("a deactivated user's session stops working", async () => {
    const { cookie } = await staffSignIn('evan@usstair.test');
    await t.db.query(`UPDATE users SET status = 'deactivated' WHERE id = $1`, [U.evan]);
    expect((await get('/api/staff/v1/me', cookie)).statusCode).toBe(401);
  });

  it('an expired session stops working', async () => {
    const { cookie } = await staffSignIn('evan@usstair.test');
    await t.db.query(`UPDATE sessions SET expires_at = now() - interval '1 second'`);
    expect((await get('/api/staff/v1/me', cookie)).statusCode).toBe(401);
  });

  it('turning email links off stops links for non-SSO accounts', async () => {
    await t.db.query(`UPDATE tenants SET email_link_enabled = false WHERE id = $1`, [T1]);
    expect((await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test' })).statusCode).toBe(202);
    expect(sentEmails()).toHaveLength(0);
  });

  it('rate limits link sending per email', async () => {
    for (let i = 0; i < 5; i++) expect((await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test' })).statusCode).toBe(202);
    const r = await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test' });
    expect(r.statusCode).toBe(429);
    expect(r.json()).toMatchObject({ code: 'rate_limited' });
  });

  it('rejects malformed input with 422', async () => {
    const r = await post('/api/staff/v1/auth/email-link', { email: 'not-an-email' });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: 'invalid', field: 'email' });
  });
});

describe('workspace sign-up', () => {
  it('creates a tenant (onboarding not started), default roles, and the first user as admin', async () => {
    expect((await post('/api/staff/v1/auth/email-link', { email: 'Owner@Acme-Steel.com', create_workspace: true })).statusCode).toBe(202);
    const res = await post('/api/staff/v1/auth/email-link/consume', { token: linkToken('owner@acme-steel.com') });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      portal: 'admin',
      onboarding_required: true,
      roles: ['admin'],
      tenant: { name: 'Acme Steel', slug: 'acme-steel', email_domain: 'acme-steel.com', onboarding_status: 'not_started' },
      user: { email: 'owner@acme-steel.com', name: 'Owner' },
    });
    expect(res.json().permissions).toHaveLength(7);
    const tenantId = res.json().tenant.id;
    const roles = await t.db.query<{ key: string }>(`SELECT key FROM tenant_roles WHERE tenant_id = $1 ORDER BY key`, [tenantId]);
    expect(roles.rows.map((r) => r.key)).toEqual(['admin', 'detailer', 'estimator', 'pm', 'purchasing', 'sales', 'supplier']);
    const audit = await t.db.query(`SELECT 1 FROM audit_log WHERE tenant_id = $1 AND action = 'workspace.create'`, [tenantId]);
    expect(audit.rows).toHaveLength(1);
  });

  it('needs a work email', async () => {
    const r = await post('/api/staff/v1/auth/email-link', { email: 'me@gmail.com', create_workspace: true });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ code: 'personal_email', field: 'email' });
  });

  it('someone already on a team is signed in there instead of getting a second workspace', async () => {
    await post('/api/staff/v1/auth/email-link', { email: 'pm@usstair.test', create_workspace: true });
    const res = await post('/api/staff/v1/auth/email-link/consume', { token: linkToken('pm@usstair.test') });
    expect(res.json()).toMatchObject({ user: { id: U.pm }, tenant: { id: T1 } });
    expect((await t.db.query(`SELECT 1 FROM tenants`)).rows).toHaveLength(3);
  });

  it('a public sign-up can never choose a role', async () => {
    const r = await post('/api/staff/v1/auth/email-link', { email: 'x@acme.com', create_workspace: true, role: 'admin' });
    expect(r.statusCode).toBe(422);
  });
});

describe('accept invite', () => {
  async function invite(email: string, roleKeys: string[], tenantId = T1) {
    const token = newToken();
    await t.db.query(
      `INSERT INTO invites (tenant_id, email, role_keys, invited_by, token_hash, expires_at) VALUES ($1, $2, $3, $4, $5, now() + interval '7 days')`,
      [tenantId, email, roleKeys, tenantId === T1 ? U.admin : U.otherAdmin, hashToken(token)],
    );
    return token;
  }

  it('lookup shows who invited whom as what', async () => {
    const token = await invite('ana@usstair.test', ['pm', 'estimator']);
    const r = await post('/api/staff/v1/auth/invite/lookup', { token });
    expect(r.json()).toMatchObject({ email: 'ana@usstair.test', tenant: { name: 'U.S. Stair Corporation' }, invited_by: 'Alex Admin', roles: ['pm', 'estimator'] });
  });

  it('creates the user with the invite roles, signs them in, and works once', async () => {
    const token = await invite('ana@usstair.test', ['pm', 'estimator']);
    const r = await post('/api/staff/v1/auth/accept-invite', { token, name: 'Ana S.' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ name: 'Ana S.', email: 'ana@usstair.test', role: 'pm', status: 'active' });
    const me = await get('/api/staff/v1/me', cookieFrom(r, 'pnb_staff_session'));
    expect(me.json()).toMatchObject({ roles: ['estimator', 'pm'], tenant: { id: T1 } });
    expect((await post('/api/staff/v1/auth/accept-invite', { token })).json()).toMatchObject({ code: 'invite_invalid' });
  });

  it('reactivates a deactivated person', async () => {
    const token = await invite('gone@usstair.test', ['estimator']);
    expect((await post('/api/staff/v1/auth/accept-invite', { token })).statusCode).toBe(200);
    expect((await t.db.query<{ status: string }>(`SELECT status FROM users WHERE id = $1`, [U.departed])).rows[0]!.status).toBe('active');
  });

  it('expired and cancelled invites fail', async () => {
    const a = await invite('a@usstair.test', ['estimator']);
    const b = await invite('b@usstair.test', ['estimator']);
    await t.db.query(`UPDATE invites SET expires_at = now() - interval '1 second' WHERE email = 'a@usstair.test'`);
    await t.db.query(`UPDATE invites SET cancelled_at = now() WHERE email = 'b@usstair.test'`);
    expect((await post('/api/staff/v1/auth/accept-invite', { token: a })).statusCode).toBe(422);
    expect((await post('/api/staff/v1/auth/accept-invite', { token: b })).statusCode).toBe(422);
  });

  it('never grants the reserved supplier role or a disabled role', async () => {
    await t.db.query(`UPDATE tenant_roles SET enabled = false WHERE tenant_id = $1 AND key = 'sales'`, [T1]);
    const token = await invite('s@usstair.test', ['supplier', 'sales']);
    const r = await post('/api/staff/v1/auth/accept-invite', { token });
    expect(r.statusCode).toBe(422);
    expect((await t.db.query(`SELECT 1 FROM users WHERE email = 's@usstair.test'`)).rows).toHaveLength(0);
  });

  it("an invite from tenant B lands the user in tenant B only", async () => {
    const token = await invite('new@second.test', ['estimator'], T2);
    const r = await post('/api/staff/v1/auth/accept-invite', { token });
    const me = (await get('/api/staff/v1/me', cookieFrom(r, 'pnb_staff_session'))).json();
    expect(me.tenant.id).toBe(T2);
  });
});

describe('customer sign-up and sign-in with a code', () => {
  it('first verify creates the customer and company (matched by domain), and a session', async () => {
    const { res, cookie } = await customerSignUp('dana@buildco.test');
    expect(res.json()).toMatchObject({
      is_new: true,
      portal: 'customer',
      user: { email: 'dana@buildco.test', persona: 'general_contractor' },
      company: { id: '00000000-0000-4000-d000-000000000001', name: 'BuildCo General Contractors' },
    });
    const me = await get('/api/customer/v1/me', cookie);
    expect(me.json()).toMatchObject({ user: { email: 'dana@buildco.test' }, portal: 'customer' });
  });

  it('a new domain makes a new company in this tenant', async () => {
    const { res } = await customerSignUp('lee@newgc.test');
    expect(res.json().company).toMatchObject({ name: 'Newgc', email_domain: 'newgc.test' });
  });

  it('stores only salted hashes of codes', async () => {
    await post('/api/customer/v1/auth/signup', { email: 'dana@buildco.test', persona: 'general_contractor' });
    const code = codeFor('dana@buildco.test');
    const { rows } = await t.db.query<Record<string, unknown>>(`SELECT * FROM auth_codes`);
    expect(JSON.stringify(rows)).not.toContain(`"${code}"`);
    expect(rows[0]).toMatchObject({ code_salt: expect.any(String), code_hash: expect.any(String) });
  });

  it('a code expires after 10 minutes', async () => {
    await post('/api/customer/v1/auth/signup', { email: 'dana@buildco.test', persona: 'general_contractor' });
    const { rows } = await t.db.query<{ mins: number }>(`SELECT extract(epoch FROM expires_at - created_at) / 60 AS mins FROM auth_codes`);
    expect(Math.round(Number(rows[0]!.mins))).toBe(10);
    await t.db.query(`UPDATE auth_codes SET expires_at = now() - interval '1 second'`);
    const r = await post('/api/customer/v1/auth/verify', { email: 'dana@buildco.test', code: codeFor('dana@buildco.test') });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toMatchObject({ code: 'code_invalid' });
  });

  it('5 wrong codes lock it; even the right code fails after that', async () => {
    await post('/api/customer/v1/auth/signup', { email: 'dana@buildco.test', persona: 'general_contractor' });
    const right = codeFor('dana@buildco.test');
    const wrong = right === '000000' ? '111111' : '000000';
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await post('/api/customer/v1/auth/verify', { email: 'dana@buildco.test', code: wrong })).json().code);
    expect(codes).toEqual(['code_invalid', 'code_invalid', 'code_invalid', 'code_invalid', 'code_locked']);
    const r = await post('/api/customer/v1/auth/verify', { email: 'dana@buildco.test', code: right });
    expect(r.statusCode).toBe(401);
    expect(r.json()).toMatchObject({ code: 'code_locked' });
  });

  it('a code works once', async () => {
    await post('/api/customer/v1/auth/signup', { email: 'dana@buildco.test', persona: 'general_contractor' });
    const code = codeFor('dana@buildco.test');
    expect((await post('/api/customer/v1/auth/verify', { email: 'dana@buildco.test', code })).statusCode).toBe(200);
    expect((await post('/api/customer/v1/auth/verify', { email: 'dana@buildco.test', code })).statusCode).toBe(401);
  });

  it('login: unknown and existing emails get the same response; existing gets a code that signs in', async () => {
    const a = await post('/api/customer/v1/auth/login', { email: 'nobody@buildco.test' });
    const b = await post('/api/customer/v1/auth/login', { email: 'casey@buildco.test' });
    expect([a.statusCode, a.body]).toEqual([202, '']);
    expect([b.statusCode, b.body]).toEqual([202, '']);
    expect(sentEmails().map((e) => e.to)).toEqual(['casey@buildco.test']);
    const v = await post('/api/customer/v1/auth/verify', { email: 'casey@buildco.test', code: codeFor('casey@buildco.test') });
    expect(v.json()).toMatchObject({ is_new: false, user: { id: C.casey } });
  });

  it('resend replaces the code (old one stops working) and is rate limited', async () => {
    await post('/api/customer/v1/auth/signup', { email: 'dana@buildco.test', persona: 'general_contractor' });
    const first = codeFor('dana@buildco.test');
    expect((await post('/api/customer/v1/auth/resend-code', { email: 'dana@buildco.test' })).statusCode).toBe(202);
    const second = codeFor('dana@buildco.test');
    if (first !== second) expect((await post('/api/customer/v1/auth/verify', { email: 'dana@buildco.test', code: first })).statusCode).toBe(401);
    for (let i = 0; i < 3; i++) await post('/api/customer/v1/auth/resend-code', { email: 'dana@buildco.test' });
    expect((await post('/api/customer/v1/auth/resend-code', { email: 'dana@buildco.test' })).statusCode).toBe(429);
  });

  it('needs a work email, and the fabricator’s own staff can’t sign up as customers', async () => {
    expect((await post('/api/customer/v1/auth/signup', { email: 'x@gmail.com', persona: 'other' })).json()).toMatchObject({ code: 'personal_email' });
    expect((await post('/api/customer/v1/auth/signup', { email: 'pm@usstair.test', persona: 'other' })).json()).toMatchObject({ code: 'staff_email' });
  });

  it('a public sign-up can never set a staff role', async () => {
    const r = await post('/api/customer/v1/auth/signup', { email: 'x@acme.test', persona: 'other', role: 'admin' });
    expect(r.statusCode).toBe(422);
    const bad = await post('/api/customer/v1/auth/signup', { email: 'x@acme.test', persona: 'admin' });
    expect(bad.statusCode).toBe(422);
    const { cookie } = await customerSignUp('x@acme.test');
    expect((await t.db.query(`SELECT 1 FROM users WHERE email = 'x@acme.test'`)).rows).toHaveLength(0);
    expect((await get('/api/staff/v1/me', cookie)).statusCode).toBe(401);
  });

  it('customer session gets 401 on staff routes; staff session gets 401 on customer routes', async () => {
    const cust = await customerSignUp('dana@buildco.test');
    const staff = await staffSignIn('admin@usstair.test');
    expect((await get('/api/staff/v1/me', cust.cookie)).statusCode).toBe(401);
    expect((await get('/api/customer/v1/me', staff.cookie)).statusCode).toBe(401);
    // Even with the cookie renamed to the other portal's name, the session type doesn't match.
    const swapped = cust.cookie.replace('pnb_session=', 'pnb_staff_session=');
    expect((await get('/api/staff/v1/me', swapped)).statusCode).toBe(401);
  });

  it('a disabled customer is signed out', async () => {
    const { cookie } = await customerSignUp('dana@buildco.test');
    await t.db.query(`UPDATE customer_users SET status = 'disabled' WHERE email = 'dana@buildco.test'`);
    expect((await get('/api/customer/v1/me', cookie)).statusCode).toBe(401);
  });
});

describe('public fabricator name', () => {
  it('names the default tenant, 404 for an unknown one', async () => {
    expect((await get('/api/customer/v1/auth/tenant')).json()).toEqual({ name: 'U.S. Stair Corporation', slug: 'us-stair', customer_portal: true });
    expect((await get('/api/customer/v1/auth/tenant?tenant=nope')).statusCode).toBe(404);
  });
});

describe('customer portal switched off by onboarding', () => {
  it('refuses customer sign-up, sign-in and codes; the public name still says so', async () => {
    await t.db.query(`UPDATE tenants SET settings = settings || '{"portals": {"staff": true, "customer": false, "supplier": false}}' WHERE id = $1`, [T1]);
    expect((await get('/api/customer/v1/auth/tenant')).json()).toMatchObject({ customer_portal: false });
    for (const [url, body] of [
      ['/api/customer/v1/auth/signup', { email: 'dana@buildco.test', persona: 'general_contractor' }],
      ['/api/customer/v1/auth/login', { email: 'casey@buildco.test' }],
      ['/api/customer/v1/auth/verify', { email: 'casey@buildco.test', code: '123456' }],
    ] as const) {
      const r = await post(url, body);
      expect(r.statusCode).toBe(403);
      expect(r.json()).toMatchObject({ code: 'portal_off' });
    }
    expect(sentEmails()).toHaveLength(0);
  });
});

describe('dev header', () => {
  it('is ignored when dev auth is off', async () => {
    expect((await get('/api/staff/v1/me')).statusCode).toBe(401);
    const r = await t.app.inject({ url: '/api/staff/v1/me', headers: { 'x-dev-user-id': U.admin } });
    expect(r.statusCode).toBe(401);
  });
});
