import { z } from 'zod';
import type { Queryable } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { invalid } from '../../middleware/errors.js';
import { PROJECT_FROM, PROJECT_SELECT, STAGES, isId, toProject, type Project, type ProjectRow } from './project.dto.js';

export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 100;

const listArray = (v: unknown) =>
  v == null || v === '' ? undefined : (Array.isArray(v) ? v : [v]).flatMap((s) => String(s).split(',')).filter(Boolean);

/** Query string for GET /projects and GET /projects/export. */
export const filtersSchema = z.object({
  q: z.string().trim().max(200).optional(),
  stage: z.preprocess(listArray, z.array(z.enum(STAGES, { message: 'Unknown stage.' })).optional()),
  estimator: z
    .string()
    .refine((v) => v === 'me' || v === 'unassigned' || isId(v), 'Use me, unassigned or a user id.')
    .optional(),
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(),
});
export type ProjectFilters = z.infer<typeof filtersSchema>;

type Cursor = { d: string | null; i: string };

function encodeCursor(c: Cursor) {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}
function decodeCursor(s: string): Cursor {
  try {
    const c = JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Cursor;
    if (!isId(c.i) || (c.d !== null && (typeof c.d !== 'string' || Number.isNaN(Date.parse(c.d))))) throw new Error();
    return c;
  } catch {
    throw invalid('cursor', 'This page link has expired. Start again from the first page.', 'invalid_cursor');
  }
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/**
 * WHERE clause shared by the list, counts and CSV export: tenant, visibility, q, estimator.
 * `stage` is optional so counts can ignore it.
 */
export function buildWhere(ctx: Ctx, f: ProjectFilters, opts: { includeStage: boolean }) {
  const params: unknown[] = [ctx.tenantId];
  const where = ['p.tenant_id = $1'];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  // Visibility (README §5.2): without projects.manage you only see your own projects.
  if (!ctx.permissions.includes('projects.manage')) where.push(`p.estimator_id = ${add(ctx.userId)}`);

  if (f.q) {
    const like = add(`%${escapeLike(f.q)}%`);
    where.push(`(p.number ILIKE ${like} OR p.name ILIKE ${like} OR c.name ILIKE ${like})`);
  }
  if (f.estimator === 'me') where.push(`p.estimator_id = ${add(ctx.userId)}`);
  else if (f.estimator === 'unassigned') where.push('p.estimator_id IS NULL');
  else if (f.estimator) where.push(`p.estimator_id = ${add(f.estimator)}`);

  if (opts.includeStage && f.stage?.length) where.push(`p.stage = ANY(${add(f.stage)}::text[])`);
  return { where, params, add };
}

/**
 * Keyword search behind `q`. Natural-language search will replace this one function later
 * (same inputs, same output), so keep all search logic here and nowhere else.
 */
export async function searchProjects(
  tx: Queryable,
  ctx: Ctx,
  filters: ProjectFilters,
  opts: { unlimited?: boolean } = {},
): Promise<{ items: Project[]; next_cursor: string | null }> {
  const { where, params, add } = buildWhere(ctx, filters, { includeStage: true });

  // Stable order: due_at ascending (no date last), then id.
  if (filters.cursor) {
    const c = decodeCursor(filters.cursor);
    const id = add(c.i);
    if (c.d === null) where.push(`(p.due_at IS NULL AND p.id > ${id}::uuid)`);
    else {
      const d = add(c.d);
      where.push(`(p.due_at > ${d}::timestamptz OR (p.due_at = ${d}::timestamptz AND p.id > ${id}::uuid) OR p.due_at IS NULL)`);
    }
  }
  const limit = filters.limit ?? DEFAULT_LIMIT;
  const limitSql = opts.unlimited ? '' : `LIMIT ${add(limit + 1)}`;

  const { rows } = await tx.query<ProjectRow>(
    `SELECT ${PROJECT_SELECT} ${PROJECT_FROM}
      WHERE ${where.join(' AND ')}
      ORDER BY p.due_at ASC NULLS LAST, p.id ASC ${limitSql}`,
    params,
  );
  const hasMore = !opts.unlimited && rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  return {
    items: page.map(toProject),
    next_cursor: hasMore && last ? encodeCursor({ d: last.due_at_text, i: last.id }) : null,
  };
}

/** Counts for the list header: same visibility, q and estimator filters, all stages. */
export async function countProjects(tx: Queryable, ctx: Ctx, filters: ProjectFilters) {
  const { where, params } = buildWhere(ctx, filters, { includeStage: false });
  const { rows } = await tx.query<{ stage: string; n: number; unassigned: number }>(
    `SELECT p.stage, count(*)::int AS n, count(*) FILTER (WHERE p.estimator_id IS NULL)::int AS unassigned
       FROM projects p LEFT JOIN customer_companies c ON c.id = p.customer_company_id AND c.tenant_id = p.tenant_id
      WHERE ${where.join(' AND ')} GROUP BY p.stage`,
    params,
  );
  const by_stage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<string, number>;
  let total = 0;
  let unassigned = 0;
  for (const r of rows) {
    by_stage[r.stage] = r.n;
    total += r.n;
    unassigned += r.unassigned;
  }
  return { total, unassigned, by_stage };
}
