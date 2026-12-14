import type { Queryable } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { invalid } from '../../middleware/errors.js';
import { customFieldDefs, validateCustomFields } from './options.service.js';
import {
  ASSIGNABLE_ROLES,
  PROJECT_FROM,
  PROJECT_SELECT,
  isId,
  toProject,
  type Project,
  type ProjectInput,
  type ProjectRow,
} from './project.dto.js';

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

// ---- audit and activity -------------------------------------------------------

export async function writeAudit(
  tx: Queryable,
  ctx: Ctx,
  action: string,
  entityType: string,
  entityId: string | null,
  before: unknown,
  after: unknown,
) {
  await tx.query(
    `INSERT INTO audit_log (tenant_id, actor_type, actor_id, action, entity_type, entity_id, before, after)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
    [
      ctx.tenantId,
      ctx.subjectType,
      ctx.userId,
      action,
      entityType,
      entityId,
      JSON.stringify(before ?? null),
      JSON.stringify(after ?? null),
    ],
  );
}

export async function writeActivity(tx: Queryable, ctx: Ctx, projectId: string, verb: string, detail: unknown) {
  await tx.query(`INSERT INTO activity (tenant_id, project_id, actor_id, verb, detail) VALUES ($1, $2, $3, $4, $5::jsonb)`, [
    ctx.tenantId,
    projectId,
    ctx.userId,
    verb,
    JSON.stringify(detail ?? null),
  ]);
}

// ---- validation ----------------------------------------------------------------

/** 422 unless `userId` is an active user in the caller's tenant holding an enabled estimator or pm role. */
export async function assertAssignableEstimator(tx: Queryable, ctx: Ctx, userId: string) {
  const { rows } = await tx.query(
    `SELECT 1 FROM users u
      WHERE u.id = $2 AND u.tenant_id = $1 AND u.status = 'active'
        AND EXISTS (SELECT 1 FROM user_roles ur
                      JOIN tenant_roles tr ON tr.tenant_id = ur.tenant_id AND tr.key = ur.role_key AND tr.enabled
                     WHERE ur.user_id = u.id AND ur.tenant_id = $1 AND ur.role_key = ANY($3::text[]))`,
    [ctx.tenantId, userId, ASSIGNABLE_ROLES],
  );
  if (!rows.length) {
    throw invalid('estimator_id', 'Pick an active estimator or project manager from your company.', 'invalid_estimator');
  }
}

export async function assertCustomerInTenant(tx: Queryable, ctx: Ctx, customerId: string) {
  const { rows } = await tx.query(`SELECT 1 FROM customer_companies WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, customerId]);
  if (!rows.length) throw invalid('customer_company_id', 'Pick a customer from your list.', 'invalid_customer');
}

// ---- update --------------------------------------------------------------------

const COLUMN_CASTS: Record<string, string> = {
  price_scope: '::text[]',
  custom_fields: '::jsonb',
  due_at: '::timestamptz',
  customer_company_id: '::uuid',
  estimator_id: '::uuid',
};

/** Column list + params for the given input fields (keys come from the strict zod schema, never from raw input). */
export function columnValues(input: ProjectInput) {
  return Object.entries(input)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ({ column: k, cast: COLUMN_CASTS[k] ?? '', value: k === 'custom_fields' ? JSON.stringify(v) : v }));
}

const field = (p: Project, k: string) => (p as Record<string, unknown>)[k] ?? null;

/** PATCH /projects/{id}. Caller must hold projects.manage. Returns null if the project is not in this tenant. */
export async function updateProject(tx: Queryable, ctx: Ctx, id: string, input: ProjectInput): Promise<Project | null> {
  if (!isId(id)) return null;
  // Lock the row so concurrent assignments don't interleave.
  const locked = await tx.query(`SELECT 1 FROM projects WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [ctx.tenantId, id]);
  if (!locked.rows.length) return null;
  const before = (await getProject(tx, ctx, id))!;

  if (input.estimator_id) await assertAssignableEstimator(tx, ctx, input.estimator_id);
  if (input.customer_company_id) await assertCustomerInTenant(tx, ctx, input.customer_company_id);
  if (input.custom_fields) {
    // A patch merges into the existing values; each value is checked against the tenant's definitions.
    const checked = validateCustomFields(await customFieldDefs(tx, ctx), input.custom_fields, false);
    input = { ...input, custom_fields: { ...before.custom_fields, ...checked } };
  }

  const cols = columnValues(input);
  if (!cols.length) return before;

  const params: unknown[] = [ctx.tenantId, id];
  const sets = cols.map((c) => {
    params.push(c.value);
    return `${c.column} = $${params.length}${c.cast}`;
  });
  await tx.query(`UPDATE projects SET ${sets.join(', ')}, updated_at = now() WHERE tenant_id = $1 AND id = $2`, params);
  const after = (await getProject(tx, ctx, id))!;

  const keys = cols.map((c) => c.column);
  await writeAudit(
    tx,
    ctx,
    'project.update',
    'project',
    id,
    Object.fromEntries(keys.map((k) => [k, field(before, k)])),
    Object.fromEntries(keys.map((k) => [k, field(after, k)])),
  );
  if ('estimator_id' in input && input.estimator_id !== before.estimator_id) {
    await writeActivity(tx, ctx, id, input.estimator_id ? 'assigned' : 'unassigned', { from: before.estimator, to: after.estimator });
  }
  const other = keys.filter((k) => k !== 'estimator_id');
  if (other.length) {
    await writeActivity(tx, ctx, id, 'updated', Object.fromEntries(other.map((k) => [k, { from: field(before, k), to: field(after, k) }])));
  }
  return after;
}
