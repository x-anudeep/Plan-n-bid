/**
 * Mock-mode (VITE_MOCK=1) handlers for the Team endpoints. Same rules as the backend:
 * team.manage required, tenant scoping, last active admin protected, admin role locked.
 */
import { registerMock, type MockRequest } from '../../app/mock/mockServer';
import { findSeedUser, SEED_USERS, type SeedStaff } from '../../app/mock/seed';
import { DEFAULT_ROLE_PERMISSIONS, permissionsForRoles } from '../../app/permissions';
import type { Person, RoleMatrix, TeamSettings } from './api';

type Row = Person & { tenantId: string };
type State = { people: Row[]; matrix: Record<string, RoleMatrix>; settings: Record<string, TeamSettings> };

const HOUR = 3_600_000;
const ROLES = ['admin', 'pm', 'estimator', 'purchasing', 'detailer', 'sales'];

function initial(): State {
  const people: Row[] = SEED_USERS.filter((u): u is SeedStaff => u.kind === 'staff').map((u, i) => ({
    kind: 'user',
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.roles[0] ?? null,
    roles: [...u.roles].sort(),
    sign_in_method: 'email_link',
    status: 'active',
    last_sign_in_at: new Date(Date.now() - (i + 1) * 5 * HOUR).toISOString(),
    tenantId: u.tenantId,
  }));
  people.push({
    kind: 'user', id: '00000000-0000-4000-b000-000000000008', name: 'Dana Departed', email: 'gone@usstair.test', role: 'estimator', roles: ['estimator'],
    sign_in_method: 'email_link', status: 'deactivated', last_sign_in_at: null, tenantId: '00000000-0000-4000-a000-000000000001',
  });
  const matrix: Record<string, RoleMatrix> = {};
  const settings: Record<string, TeamSettings> = {};
  for (const t of new Set(people.map((p) => p.tenantId))) {
    matrix[t] = Object.fromEntries(ROLES.map((r) => [r, [...(DEFAULT_ROLE_PERMISSIONS[r] ?? [])].sort()]));
    settings[t] = {
      sso_provider: null, email_domain: people.find((p) => p.tenantId === t)!.email.split('@')[1]!, email_link_enabled: true,
      session_office_days: 14, session_tablet_idle_min: 30, po_approval_limit: null, quotation_valid_days: 30,
    };
  }
  return { people, matrix, settings };
}

let state = initial();
/** Tests: reset the in-memory store. */
export function resetTeamMock() {
  state = initial();
}

const err = (status: number, code: string, message: string, field?: string) => ({ status, body: { code, message, field: field ?? null } });

function admin(req: MockRequest) {
  const u = findSeedUser(req.userId);
  if (!u || u.kind !== 'staff') return { error: err(401, 'unauthorized', 'Please sign in.') };
  const perms = permissionsForRoles(u.roles);
  if (!perms.includes('team.manage')) return { error: err(403, 'forbidden', "You don't have permission to do that.") };
  return { user: u };
}

const mine = (tenantId: string) => state.people.filter((p) => p.tenantId === tenantId);
const strip = (row: Row): Person => {
  const p: Partial<Row> = { ...row };
  delete p.tenantId;
  return p as Person;
};
const activeAdmins = (tenantId: string, except: string) =>
  mine(tenantId).filter((p) => p.kind === 'user' && p.status === 'active' && p.roles.includes('admin') && p.id !== except).length;

registerMock('staff', 'GET', '/team/users', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  return { body: mine(a.user.tenantId).filter((p) => p.status !== 'invited' || p.kind === 'invite').map(strip) };
});

registerMock('staff', 'POST', '/team/invites', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const b = (req.body ?? {}) as { emails?: string[]; roles?: string[] };
  const roles = (b.roles ?? []).filter((r) => ROLES.includes(r));
  if (!roles.length) return err(422, 'invalid', 'Pick at least one role.', 'roles');
  const out: Person[] = [];
  for (const [i, raw] of (b.emails ?? []).entries()) {
    const email = raw.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(422, 'invalid', `"${raw}" isn't an email address.`, `emails.${i}`);
    if (mine(a.user.tenantId).some((p) => p.email === email && p.status === 'active')) return err(409, 'already_member', `${email} is already on the team.`, 'email');
    let row = mine(a.user.tenantId).find((p) => p.kind === 'invite' && p.email === email);
    if (row) row.roles = [...roles].sort();
    else {
      row = {
        kind: 'invite', id: `inv-${Date.now()}-${i}`, name: '', email, role: roles[0]!, roles: [...roles].sort(), sign_in_method: 'email_link',
        status: 'invited', last_sign_in_at: null, invited_at: new Date().toISOString(), expires_at: new Date(Date.now() + 7 * 24 * HOUR).toISOString(),
        invited_by: a.user.name, tenantId: a.user.tenantId,
      };
      state.people.push(row);
    }
    out.push(strip(row));
  }
  return { status: 201, body: out };
});

const findInvite = (req: MockRequest, tenantId: string) => mine(tenantId).find((p) => p.kind === 'invite' && p.id === req.params.id);

registerMock('staff', 'POST', '/team/invites/:id/resend', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const inv = findInvite(req, a.user.tenantId);
  if (!inv) return err(404, 'not_found', 'Invite not found.');
  inv.invited_at = new Date().toISOString();
  inv.expires_at = new Date(Date.now() + 7 * 24 * HOUR).toISOString();
  return { status: 202 };
});

registerMock('staff', 'DELETE', '/team/invites/:id', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const inv = findInvite(req, a.user.tenantId);
  if (!inv) return err(404, 'not_found', 'Invite not found.');
  state.people = state.people.filter((p) => p !== inv);
  return { status: 204 };
});

const findUser = (req: MockRequest, tenantId: string) => mine(tenantId).find((p) => p.kind === 'user' && p.id === req.params.id);

registerMock('staff', 'PATCH', '/team/users/:id', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const u = findUser(req, a.user.tenantId);
  if (!u) return err(404, 'not_found', 'Person not found.');
  const roles = ((req.body as { roles?: string[] })?.roles ?? []).filter((r) => ROLES.includes(r));
  if (!roles.length) return err(422, 'invalid', 'Pick at least one role.', 'roles');
  if (u.roles.includes('admin') && !roles.includes('admin') && activeAdmins(a.user.tenantId, u.id) === 0) {
    return err(409, 'last_admin', 'Someone else has to be an admin first. A workspace always needs an active admin.');
  }
  u.roles = [...roles].sort();
  u.role = roles.includes('admin') ? 'admin' : roles[0]!;
  return { body: strip(u) };
});

registerMock('staff', 'POST', '/team/users/:id/deactivate', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const u = findUser(req, a.user.tenantId);
  if (!u) return err(404, 'not_found', 'Person not found.');
  if (u.id === a.user.id) return err(409, 'self', "You can't deactivate yourself. Ask another admin.");
  if (u.roles.includes('admin') && activeAdmins(a.user.tenantId, u.id) === 0) return err(409, 'last_admin', 'A workspace always needs an active admin.');
  u.status = 'deactivated';
  return { body: strip(u) };
});

registerMock('staff', 'POST', '/team/users/:id/reactivate', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const u = findUser(req, a.user.tenantId);
  if (!u) return err(404, 'not_found', 'Person not found.');
  u.status = 'active';
  return { body: strip(u) };
});

registerMock('staff', 'GET', '/team/roles', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  return { body: state.matrix[a.user.tenantId] };
});

registerMock('staff', 'PUT', '/team/roles/:role/permissions', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const role = req.params.role!;
  if (role === 'admin') return err(409, 'role_locked', "The admin role's permissions can't be changed.");
  const perms = [...new Set((req.body as string[]) ?? [])].sort();
  if (perms.includes('team.manage')) return err(422, 'admin_only', 'Only admins can invite people and change roles.', 'permissions');
  const m = state.matrix[a.user.tenantId]!;
  if (!m[role]) return err(404, 'not_found', 'Role not found.');
  m[role] = perms;
  return { body: { role, permissions: perms } };
});

registerMock('staff', 'GET', '/team/settings', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  return { body: state.settings[a.user.tenantId] };
});

registerMock('staff', 'PATCH', '/team/settings', (req) => {
  const a = admin(req);
  if (a.error) return a.error;
  const s = state.settings[a.user.tenantId]!;
  Object.assign(s, req.body as Partial<TeamSettings>);
  return { body: s };
});
