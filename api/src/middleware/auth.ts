// STAND-IN for Person A's PR #1 stub auth (README §5.4). Replace when a/foundation / a/auth merge.
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { Db } from '../db/index.js';
import { AppError } from './errors.js';

export type Ctx = {
  tenantId: string;
  subjectType: 'staff' | 'customer';
  userId: string;
  roles: string[];
  permissions: string[];
};

declare module 'fastify' {
  interface FastifyRequest {
    ctx: Ctx;
  }
  interface FastifyInstance {
    db: Db;
  }
}

/** Loads a staff user's tenant, roles (enabled only) and permissions (union of allowed). */
export async function loadStaffCtx(db: Db, userId: string): Promise<Ctx | null> {
  const { rows } = await db.query<{ tenant_id: string; status: string }>(
    `SELECT tenant_id, status FROM users WHERE id = $1`,
    [userId],
  );
  const u = rows[0];
  if (!u || u.status !== 'active') return null;
  const roles = await db.query<{ role_key: string }>(
    `SELECT ur.role_key FROM user_roles ur
       JOIN tenant_roles tr ON tr.tenant_id = ur.tenant_id AND tr.key = ur.role_key AND tr.enabled
      WHERE ur.user_id = $1 AND ur.tenant_id = $2 ORDER BY ur.role_key`,
    [userId, u.tenant_id],
  );
  const roleKeys = roles.rows.map((r) => r.role_key);
  const perms = await db.query<{ permission: string }>(
    `SELECT DISTINCT permission FROM role_permissions
      WHERE tenant_id = $1 AND allowed AND role_key = ANY($2::text[]) ORDER BY permission`,
    [u.tenant_id, roleKeys],
  );
  return { tenantId: u.tenant_id, subjectType: 'staff', userId, roles: roleKeys, permissions: perms.rows.map((p) => p.permission) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 401 if no staff session. Dev stub: the `X-Dev-User-Id` header names a seeded user. */
export function requireStaff(): preHandlerHookHandler {
  return async function (req: FastifyRequest) {
    const id = process.env.NODE_ENV === 'production' ? undefined : req.headers['x-dev-user-id'];
    const ctx = typeof id === 'string' && UUID.test(id) ? await loadStaffCtx(req.server.db, id) : null;
    if (!ctx) throw new AppError(401, 'unauthorized', 'Please sign in.');
    req.ctx = ctx;
  } as preHandlerHookHandler;
}

/** 403 if the staff user lacks `key`. Use after requireStaff(). */
export function requirePermission(key: string): preHandlerHookHandler {
  return async function (req: FastifyRequest) {
    if (!req.ctx?.permissions.includes(key)) throw new AppError(403, 'forbidden', "You don't have permission to do that.");
  } as preHandlerHookHandler;
}
