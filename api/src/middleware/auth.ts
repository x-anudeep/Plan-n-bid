// Auth and permission middleware (README §5.4).
//
//   requireStaff()          401 unless a staff user is signed in
//   requireCustomer()       401 unless a customer user is signed in
//   requirePermission(key)  403 unless the staff user holds `key`
//
// Each sets `request.ctx`. The session comes from the portal's httpOnly cookie
// (see modules/auth/sessions.ts). A session stops working as soon as it is revoked,
// expires, or its user is deactivated (checked on every request).
//
// Development only: with NODE_ENV=development and DEV_AUTH=1 (config.devAuth), the
// `X-Dev-User-Id` header names a seeded user when there is no session cookie. It is
// never on in production: loadConfig forces it off and buildApp refuses to start.
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { Config } from '../config.js';
import type { Db, Queryable } from '../db/index.js';
import { forbidden, unauthorized } from './errors.js';
import { findSession, sessionToken } from '../modules/auth/sessions.js';

export type Ctx = {
  tenantId: string;
  subjectType: 'staff' | 'customer';
  userId: string;
  roles: string[];
  permissions: string[];
  /** Customer sessions only. */
  customerCompanyId?: string;
};

declare module 'fastify' {
  interface FastifyRequest {
    ctx: Ctx;
  }
  interface FastifyInstance {
    db: Db;
    config: Config;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Roles (enabled ones only) and permissions (union of allowed, within the tenant) for a staff user. */
export async function rolesAndPermissions(db: Queryable, tenantId: string, userId: string) {
  const roles = await db.query<{ role_key: string }>(
    `SELECT ur.role_key FROM user_roles ur
       JOIN tenant_roles tr ON tr.tenant_id = ur.tenant_id AND tr.key = ur.role_key AND tr.enabled
      WHERE ur.user_id = $1 AND ur.tenant_id = $2 ORDER BY ur.role_key`,
    [userId, tenantId],
  );
  const roleKeys = roles.rows.map((r) => r.role_key);
  const perms = await db.query<{ permission: string }>(
    `SELECT DISTINCT permission FROM role_permissions
      WHERE tenant_id = $1 AND allowed AND role_key = ANY($2::text[]) ORDER BY permission`,
    [tenantId, roleKeys],
  );
  return { roles: roleKeys, permissions: perms.rows.map((p) => p.permission) };
}

/** Context for an active staff user, or null (unknown, deactivated, or not in `tenantId` when given). */
export async function loadStaffCtx(db: Queryable, userId: string, tenantId?: string): Promise<Ctx | null> {
  const { rows } = await db.query<{ tenant_id: string; status: string }>(`SELECT tenant_id, status FROM users WHERE id = $1`, [userId]);
  const u = rows[0];
  if (!u || u.status !== 'active' || (tenantId && u.tenant_id !== tenantId)) return null;
  const rp = await rolesAndPermissions(db, u.tenant_id, userId);
  return { tenantId: u.tenant_id, subjectType: 'staff', userId, ...rp };
}

/** Context for an active customer user, or null. Customers never get roles or permissions. */
export async function loadCustomerCtx(db: Queryable, customerUserId: string, tenantId?: string): Promise<Ctx | null> {
  const { rows } = await db.query<{ tenant_id: string; status: string; customer_company_id: string }>(
    `SELECT tenant_id, status, customer_company_id FROM customer_users WHERE id = $1`,
    [customerUserId],
  );
  const u = rows[0];
  if (!u || u.status !== 'active' || (tenantId && u.tenant_id !== tenantId)) return null;
  return { tenantId: u.tenant_id, subjectType: 'customer', userId: customerUserId, roles: [], permissions: [], customerCompanyId: u.customer_company_id };
}

/** The dev header, only when dev auth is on. */
function devUserId(req: FastifyRequest): string | null {
  if (!req.server.config.devAuth) return null;
  const id = req.headers['x-dev-user-id'];
  return isUuid(id) ? id : null;
}

async function resolve(req: FastifyRequest, subjectType: 'staff' | 'customer'): Promise<Ctx | null> {
  const db = req.server.db;
  const load = subjectType === 'staff' ? loadStaffCtx : loadCustomerCtx;
  const token = sessionToken(req, subjectType);
  if (token) {
    const s = await findSession(db, token, subjectType);
    // A cookie that no longer works never falls back to the dev header.
    return s ? load(db, s.subject_id, s.tenant_id) : null;
  }
  const dev = devUserId(req);
  return dev ? load(db, dev) : null;
}

/** 401 if no staff user. */
export function requireStaff(): preHandlerHookHandler {
  return async function (req: FastifyRequest) {
    const ctx = await resolve(req, 'staff');
    if (!ctx) throw unauthorized();
    req.ctx = ctx;
  } as preHandlerHookHandler;
}

/** 401 if no customer user. */
export function requireCustomer(): preHandlerHookHandler {
  return async function (req: FastifyRequest) {
    const ctx = await resolve(req, 'customer');
    if (!ctx) throw unauthorized();
    req.ctx = ctx;
  } as preHandlerHookHandler;
}

/** 403 if the staff user lacks `key`. Use after requireStaff(). */
export function requirePermission(key: string): preHandlerHookHandler {
  return async function (req: FastifyRequest) {
    if (req.ctx?.subjectType !== 'staff') throw unauthorized();
    if (!req.ctx.permissions.includes(key)) throw forbidden();
  } as preHandlerHookHandler;
}
