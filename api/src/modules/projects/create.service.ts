import { randomUUID } from 'node:crypto';
import type { Queryable } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { notFound } from '../../middleware/errors.js';
import type { createProjectSchema } from './project.dto.js';
import {
  assertAssignableEstimator,
  assertCustomerInTenant,
  columnValues,
  getProject,
  writeActivity,
  writeAudit,
} from './projects.service.js';
import type { z } from 'zod';
import { customFieldDefs, validateCustomFields } from './options.service.js';

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

const DEFAULT_PREFIX = 'B-';
const FIRST_NUMBER = 1001;
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

/**
 * Next project number for the tenant, e.g. B-2613. Locks the tenant row, so two
 * concurrent creates in one tenant run one after the other and never get the same number
 * (the unique (tenant_id, number) index is the backstop).
 */
export async function nextProjectNumber(tx: Queryable, tenantId: string): Promise<string> {
  const t = await tx.query<{ prefix: string | null }>(
    `SELECT settings->>'project_number_prefix' AS prefix FROM tenants WHERE id = $1 FOR UPDATE`,
    [tenantId],
  );
  if (!t.rows.length) throw notFound('Workspace not found.');
  const prefix = t.rows[0]!.prefix || DEFAULT_PREFIX;
  const pattern = `^${escapeRegex(prefix)}([0-9]+)$`;
  const { rows } = await tx.query<{ n: number | null }>(
    `SELECT max((substring(number from $2))::int) AS n FROM projects WHERE tenant_id = $1 AND number ~ $2`,
    [tenantId, pattern],
  );
  const next = Math.max((rows[0]?.n ?? 0) + 1, FIRST_NUMBER);
  return `${prefix}${String(next).padStart(4, '0')}`;
}

/** POST /projects (caller holds projects.manage). */
export async function createProject(tx: Queryable, ctx: Ctx, input: CreateProjectInput) {
  const { source, ...fields } = input;
  if (fields.estimator_id) await assertAssignableEstimator(tx, ctx, fields.estimator_id);
  if (fields.customer_company_id) await assertCustomerInTenant(tx, ctx, fields.customer_company_id);
  fields.custom_fields = validateCustomFields(await customFieldDefs(tx, ctx), fields.custom_fields ?? {}, true);

  const number = await nextProjectNumber(tx, ctx.tenantId);
  const id = randomUUID();
  const cols = columnValues(fields);
  const params: unknown[] = [id, ctx.tenantId, number, source ?? 'staff', ctx.userId];
  const names = ['id', 'tenant_id', 'number', 'source', 'created_by'];
  const values = ['$1', '$2', '$3', '$4', '$5'];
  for (const c of cols) {
    params.push(c.value);
    names.push(c.column);
    values.push(`$${params.length}${c.cast}`);
  }
  if (!fields.next_step) {
    names.push('next_step');
    params.push(fields.estimator_id ? 'Start takeoff' : 'Assign an estimator');
    values.push(`$${params.length}`);
  }
  await tx.query(`INSERT INTO projects (${names.join(', ')}) VALUES (${values.join(', ')})`, params);
  const project = (await getProject(tx, ctx, id))!;
  await writeAudit(tx, ctx, 'project.create', 'project', id, null, project);
  await writeActivity(tx, ctx, id, 'created', { number });
  if (project.estimator) await writeActivity(tx, ctx, id, 'assigned', { from: null, to: project.estimator });
  return project;
}
