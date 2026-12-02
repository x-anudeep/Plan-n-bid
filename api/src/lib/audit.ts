// audit_log writer: who did what, with before/after.
import type { Queryable } from '../db/index.js';
import type { Ctx } from '../middleware/auth.js';

export async function audit(
  db: Queryable,
  e: {
    tenantId: string;
    actorType: 'staff' | 'customer' | 'system';
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    before?: unknown;
    after?: unknown;
  },
) {
  await db.query(
    `INSERT INTO audit_log (tenant_id, actor_type, actor_id, action, entity_type, entity_id, before, after)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
    [
      e.tenantId, e.actorType, e.actorId, e.action, e.entityType, e.entityId,
      e.before === undefined ? null : JSON.stringify(e.before),
      e.after === undefined ? null : JSON.stringify(e.after),
    ],
  );
}

/** audit() for a request's signed-in user. */
export const auditAs = (db: Queryable, ctx: Ctx, action: string, entityType: string, entityId: string | null, before?: unknown, after?: unknown) =>
  audit(db, { tenantId: ctx.tenantId, actorType: ctx.subjectType, actorId: ctx.userId, action, entityType, entityId, before, after });
