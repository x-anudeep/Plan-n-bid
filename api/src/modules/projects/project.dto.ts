import { z } from 'zod';

export const STAGES = ['new', 'takeoff', 'estimate', 'quotation_sent', 'revision_requested', 'awarded', 'lost'] as const;
export type Stage = (typeof STAGES)[number];
/** Stages that still need work (used for "open" counts). */
export const OPEN_STAGES: Stage[] = ['new', 'takeoff', 'estimate', 'quotation_sent', 'revision_requested'];

/** Roles that may be assigned as a project's estimator. */
export const ASSIGNABLE_ROLES = ['estimator', 'pm'];

/** Accepts any 8-4-4-4-12 hex id (seed ids are not all RFC-4122 variants). */
export const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Not a valid id.');
export const isId = (v: unknown): v is string => idSchema.safeParse(v).success;

/** `ProjectInput`: the editable fields of a project. */
export const projectInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Project name is required.').max(200),
    customer_company_id: idSchema.nullable(),
    contact_name: z.string().trim().max(200).nullable(),
    contact_email: z.email('Enter a valid email.').nullable().or(z.literal('').transform(() => null)),
    job_site: z.string().trim().max(300).nullable(),
    due_at: z.iso.datetime({ offset: true }).or(z.iso.date()).nullable(),
    trade: z.string().trim().max(60).nullable(),
    price_scope: z.array(z.string().trim().min(1).max(60)).max(30),
    delegated_design: z.boolean(),
    restricted: z.enum(['yes', 'no', 'not_sure']),
    stage: z.enum(STAGES),
    estimator_id: idSchema.nullable(),
    next_step: z.string().trim().max(200).nullable(),
    custom_fields: z.record(z.string(), z.unknown()),
  })
  .partial()
  .strict();
export type ProjectInput = z.infer<typeof projectInputSchema>;

export const createProjectSchema = projectInputSchema.extend({
  name: z.string().trim().min(1, 'Project name is required.').max(200),
  source: z.enum(['portal', 'email', 'staff']).optional(),
});

/** Columns selected for a Project response. `p` = projects, `c` = customer_companies, `e` = users (estimator). */
export const PROJECT_SELECT = `
  p.id, p.number, p.name, p.customer_company_id, c.name AS customer_name,
  p.contact_name, p.contact_email, p.job_site, p.due_at, p.due_at::text AS due_at_text, p.trade, p.price_scope,
  p.delegated_design, p.restricted, p.source, p.stage, p.estimator_id, e.name AS estimator_name,
  p.received_at, p.quoted_value::float8 AS quoted_value, p.value_is_estimate, p.open_items, p.next_step,
  p.custom_fields, p.created_at, p.updated_at`;

export const PROJECT_FROM = `
  FROM projects p
  LEFT JOIN customer_companies c ON c.id = p.customer_company_id AND c.tenant_id = p.tenant_id
  LEFT JOIN users e ON e.id = p.estimator_id AND e.tenant_id = p.tenant_id`;

export type ProjectRow = {
  id: string;
  number: string;
  name: string;
  customer_company_id: string | null;
  customer_name: string | null;
  contact_name: string | null;
  contact_email: string | null;
  job_site: string | null;
  due_at: Date | string | null;
  due_at_text: string | null;
  trade: string | null;
  price_scope: string[];
  delegated_design: boolean;
  restricted: string;
  source: string;
  stage: Stage;
  estimator_id: string | null;
  estimator_name: string | null;
  received_at: Date | string;
  quoted_value: number | null;
  value_is_estimate: boolean;
  open_items: number;
  next_step: string | null;
  custom_fields: Record<string, unknown>;
  created_at: Date | string;
  updated_at: Date | string;
};

const iso = (v: Date | string | null) => (v == null ? null : new Date(v).toISOString());

/** The `Project` response shape. */
export function toProject(r: ProjectRow) {
  return {
    id: r.id,
    number: r.number,
    name: r.name,
    customer: r.customer_company_id ? { id: r.customer_company_id, name: r.customer_name ?? '' } : null,
    customer_company_id: r.customer_company_id,
    contact_name: r.contact_name,
    contact_email: r.contact_email,
    job_site: r.job_site,
    due_at: iso(r.due_at),
    trade: r.trade,
    price_scope: r.price_scope ?? [],
    delegated_design: r.delegated_design,
    restricted: r.restricted,
    source: r.source,
    stage: r.stage,
    estimator_id: r.estimator_id,
    estimator: r.estimator_id ? { id: r.estimator_id, name: r.estimator_name ?? '' } : null,
    received_at: iso(r.received_at),
    value: r.quoted_value == null ? null : Number(r.quoted_value),
    value_is_estimate: r.value_is_estimate,
    open_items: r.open_items,
    next_step: r.next_step,
    custom_fields: r.custom_fields ?? {},
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}
export type Project = ReturnType<typeof toProject>;
