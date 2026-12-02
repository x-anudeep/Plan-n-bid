import type { Queryable } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { PROJECT_FROM, PROJECT_SELECT, isId, toProject, type Project, type ProjectRow } from './project.dto.js';

export const canManage = (ctx: Ctx) => ctx.permissions.includes('projects.manage');

/** A project in the caller's tenant, ignoring visibility. Null if missing or in another tenant. */
export async function getProject(tx: Queryable, ctx: Ctx, id: string): Promise<Project | null> {
  if (!isId(id)) return null;
  const { rows } = await tx.query<ProjectRow>(
    `SELECT ${PROJECT_SELECT} ${PROJECT_FROM} WHERE p.tenant_id = $1 AND p.id = $2`,
    [ctx.tenantId, id],
  );
  return rows[0] ? toProject(rows[0]) : null;
}

/** Like getProject, but people without projects.manage only see projects assigned to them. */
export async function getVisibleProject(tx: Queryable, ctx: Ctx, id: string): Promise<Project | null> {
  const p = await getProject(tx, ctx, id);
  if (!p) return null;
  if (!canManage(ctx) && p.estimator_id !== ctx.userId) return null;
  return p;
}
