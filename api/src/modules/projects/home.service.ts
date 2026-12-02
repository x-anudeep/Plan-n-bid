import type { Queryable } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { ASSIGNABLE_ROLES, OPEN_STAGES, PROJECT_FROM, PROJECT_SELECT, toProject, type ProjectRow } from './project.dto.js';
import { canManage } from './projects.service.js';

export type EstimatorLoad = { id: string; name: string; email: string; roles: string[]; open_count: number };

/** Active users in the tenant who can be assigned (estimator or pm), with their open-project count. */
export async function listEstimators(tx: Queryable, ctx: Ctx): Promise<EstimatorLoad[]> {
  const { rows } = await tx.query<EstimatorLoad>(
    `SELECT u.id, u.name, u.email,
            array_agg(DISTINCT ur.role_key ORDER BY ur.role_key) AS roles,
            (SELECT count(*)::int FROM projects p
              WHERE p.tenant_id = $1 AND p.estimator_id = u.id AND p.stage = ANY($3::text[])) AS open_count
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id AND ur.tenant_id = u.tenant_id
       JOIN tenant_roles tr ON tr.tenant_id = ur.tenant_id AND tr.key = ur.role_key AND tr.enabled
      WHERE u.tenant_id = $1 AND u.status = 'active' AND ur.role_key = ANY($2::text[])
      GROUP BY u.id, u.name, u.email
      ORDER BY u.name, u.id`,
    [ctx.tenantId, ASSIGNABLE_ROLES, OPEN_STAGES],
  );
  return rows;
}

/**
 * GET /home: the manager's dashboard. Users without projects.manage get the same counts
 * limited to their own projects, and no assign list or estimator load.
 */
export async function getHome(tx: Queryable, ctx: Ctx) {
  const manage = canManage(ctx);
  const params: unknown[] = [ctx.tenantId];
  const scope = manage ? '' : `AND p.estimator_id = $${params.push(ctx.userId)}`;

  const { rows } = await tx.query<Record<string, number>>(
    `SELECT
        count(*) FILTER (WHERE p.stage = 'new' AND p.estimator_id IS NULL)::int AS new_unassigned,
        count(*) FILTER (WHERE p.due_at >= date_trunc('day', now()) AND p.due_at < date_trunc('day', now()) + interval '7 days'
                           AND p.stage NOT IN ('awarded', 'lost'))::int AS due_this_week,
        count(*) FILTER (WHERE p.stage = 'quotation_sent')::int AS waiting_on_customer,
        coalesce(sum(p.quoted_value) FILTER (WHERE p.stage = 'quotation_sent'), 0)::float8 AS quoted_awaiting_value,
        count(*) FILTER (WHERE p.stage = 'awarded' AND p.updated_at >= now() - interval '30 days')::int AS accepted_30d_count,
        coalesce(sum(p.quoted_value) FILTER (WHERE p.stage = 'awarded' AND p.updated_at >= now() - interval '30 days'), 0)::float8
          AS accepted_30d_value
       FROM projects p WHERE p.tenant_id = $1 ${scope}`,
    params,
  );
  const c = rows[0]!;

  const assign = manage
    ? (
        await tx.query<ProjectRow>(
          `SELECT ${PROJECT_SELECT} ${PROJECT_FROM}
            WHERE p.tenant_id = $1 AND p.stage = 'new' AND p.estimator_id IS NULL
            ORDER BY p.due_at ASC NULLS LAST, p.received_at DESC, p.id LIMIT 50`,
          [ctx.tenantId],
        )
      ).rows.map(toProject)
    : [];

  return {
    counts: {
      new_unassigned: c.new_unassigned,
      due_this_week: c.due_this_week,
      waiting_on_customer: c.waiting_on_customer,
      quoted_awaiting_value: Number(c.quoted_awaiting_value),
      accepted_30d_count: c.accepted_30d_count,
      accepted_30d_value: Number(c.accepted_30d_value),
    },
    assign,
    estimators: manage ? await listEstimators(tx, ctx) : [],
  };
}
