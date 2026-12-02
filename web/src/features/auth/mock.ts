/**
 * Mock-mode (VITE_MOCK=1) handlers for sign-in and sign-up. No email is sent: the
 * "Check your email" screens offer a dev-only button that opens the mock link / fills
 * the mock code. Tokens and codes here are fake and only work in mock mode.
 */
import { registerMock } from '../../app/mock/mockServer';
import { setDevUserId } from '../../app/mock/devUser';
import { customerMe, findSeedUser, SEED_USERS, staffMe, type SeedCustomer, type SeedStaff } from '../../app/mock/seed';

export const MOCK_CODE = '123456';
export const MOCK_INVITE_TOKEN = 'mock-invite-token-erin-estimator';
const NEW_WORKSPACE_ADMIN = '00000000-0000-4000-b000-000000000002'; // Nora New (NewCo, not onboarded)
const INVITED_USER = '00000000-0000-4000-b000-000000000005'; // Erin Estimator

let lastLink: string | null = null;
let pendingCustomer: { email: string; isNew: boolean } | null = null;

/** Dev helper: the token the last "email" would have carried. */
export const mockLastLinkToken = () => lastLink;

const err = (status: number, code: string, message: string, field?: string) => ({ status, body: { code, message, field: field ?? null } });
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PERSONAL = /@(gmail|yahoo|outlook|hotmail|icloud|aol)\./i;

const staffByEmail = (email: string) => SEED_USERS.find((u): u is SeedStaff => u.kind === 'staff' && u.email === email);
const customer = () => SEED_USERS.find((u): u is SeedCustomer => u.kind === 'customer')!;

registerMock('staff', 'POST', '/auth/email-link', ({ body }) => {
  const b = (body ?? {}) as { email?: string; create_workspace?: boolean };
  const email = (b.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email)) return err(422, 'invalid', 'Enter an email like you@company.com.', 'email');
  if (b.create_workspace && PERSONAL.test(email)) return err(422, 'personal_email', 'Use your company email, not a personal one.', 'email');
  lastLink = `mock-link-${b.create_workspace ? 'new' : 'in'}-${email}`;
  console.info(`[mock email] sign-in link for ${email}: /signin?link=${encodeURIComponent(lastLink)}`);
  return { status: 202 };
});

registerMock('staff', 'POST', '/auth/email-link/consume', ({ body }) => {
  const token = String((body as { token?: string })?.token ?? '');
  const m = /^mock-link-(new|in)-(.+)$/.exec(token);
  if (!m || token !== lastLink) return err(401, 'link_invalid', 'This sign-in link has expired or was already used. Request a new one.');
  lastLink = null;
  const u = m[1] === 'new' ? (findSeedUser(NEW_WORKSPACE_ADMIN) as SeedStaff) : staffByEmail(m[2]!);
  if (!u) return err(401, 'link_invalid', 'This sign-in link has expired or was already used. Request a new one.');
  setDevUserId(u.id);
  return { body: staffMe(u) };
});

registerMock('staff', 'POST', '/auth/invite/lookup', ({ body }) => {
  if ((body as { token?: string })?.token !== MOCK_INVITE_TOKEN) {
    return err(422, 'invite_invalid', 'This invite has expired, was cancelled, or was already used. Ask your admin to send a new one.', 'token');
  }
  const u = findSeedUser(INVITED_USER) as SeedStaff;
  return {
    body: {
      email: u.email,
      tenant: { name: 'U.S. Stair' },
      roles: u.roles,
      role_labels: ['Estimator'],
      invited_by: 'Alex Admin',
      invited_at: new Date(Date.now() - 86_400_000).toISOString(),
      expires_at: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    },
  };
});

registerMock('staff', 'POST', '/auth/accept-invite', ({ body }) => {
  if ((body as { token?: string })?.token !== MOCK_INVITE_TOKEN) {
    return err(422, 'invite_invalid', 'This invite has expired, was cancelled, or was already used. Ask your admin to send a new one.', 'token');
  }
  const u = findSeedUser(INVITED_USER) as SeedStaff;
  setDevUserId(u.id);
  return { body: { id: u.id, name: u.name, email: u.email, role: u.roles[0], status: 'active', sign_in_method: 'email_link' } };
});

registerMock('customer', 'GET', '/auth/tenant', () => ({ body: { name: 'U.S. Stair', slug: 'us-stair' } }));

registerMock('customer', 'POST', '/auth/signup', ({ body }) => {
  const b = (body ?? {}) as { email?: string };
  const email = (b.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email)) return err(422, 'invalid', 'Enter an email like you@company.com.', 'email');
  if (PERSONAL.test(email)) return err(422, 'personal_email', 'Use your company email, so your team can share quotations.', 'email');
  pendingCustomer = { email, isNew: email !== customer().email };
  console.info(`[mock email] code for ${email}: ${MOCK_CODE}`);
  return { status: 202 };
});

registerMock('customer', 'POST', '/auth/login', ({ body }) => {
  const email = String((body as { email?: string })?.email ?? '').trim().toLowerCase();
  if (email === customer().email) pendingCustomer = { email, isNew: false };
  return { status: 202 };
});

registerMock('customer', 'POST', '/auth/resend-code', () => ({ status: 202 }));

registerMock('customer', 'POST', '/auth/verify', ({ body }) => {
  const b = (body ?? {}) as { email?: string; code?: string };
  const email = String(b.email ?? '').trim().toLowerCase();
  if (!pendingCustomer || pendingCustomer.email !== email || b.code !== MOCK_CODE) {
    return err(401, 'code_invalid', "That code didn't work. Check the email or send a new code.", 'code');
  }
  const c = customer();
  setDevUserId(c.id);
  const isNew = pendingCustomer.isNew;
  pendingCustomer = null;
  const me = customerMe(c);
  // A new sign-up in mock mode borrows the seeded customer's account, named after the new domain.
  const domain = email.split('@')[1]!;
  const company = isNew ? { ...me.company, name: domain.split('.')[0]!.replace(/^\w/, (x) => x.toUpperCase()) } : me.company;
  return { body: { ...me, user: { ...me.user, email }, company, is_new: isNew } };
});
