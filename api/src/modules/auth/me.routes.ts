// GET /api/staff/v1/me and GET /api/customer/v1/me (README §5.4).
import type { FastifyPluginAsync } from 'fastify';
import type { Queryable } from '../../db/index.js';
import { requireCustomer, requireStaff, type Ctx } from '../../middleware/auth.js';
import { notFound } from '../../middleware/errors.js';

/** The handoff's single `role` field: the most powerful role the person holds. */
const ROLE_ORDER = ['admin', 'pm', 'estimator', 'purchasing', 'detailer', 'sales'];
export function primaryRole(roles: string[]): string | null {
  return ROLE_ORDER.find((r) => roles.includes(r)) ?? roles[0] ?? null;
}

type StaffRow = {
  id: string;
  name: string;
  email: string;
  sign_in_method: string;
  status: string;
  last_sign_in_at: Date | null;
  tenant_id: string;
  tenant_name: string;
  slug: string;
  email_domain: string | null;
  sso_provider: string | null;
  email_link_enabled: boolean;
  onboarding_status: string;
  settings: Record<string, unknown>;
};

export async function staffMe(db: Queryable, ctx: Ctx) {
  const { rows } = await db.query<StaffRow>(
    `SELECT u.id, u.name, u.email, u.sign_in_method, u.status, u.last_sign_in_at,
            t.id AS tenant_id, t.name AS tenant_name, t.slug, t.email_domain, t.sso_provider, t.email_link_enabled,
            t.onboarding_status, t.settings
       FROM users u JOIN tenants t ON t.id = u.tenant_id
      WHERE u.id = $1 AND u.tenant_id = $2`,
    [ctx.userId, ctx.tenantId],
  );
  const r = rows[0];
  if (!r) throw notFound();
  const isAdmin = ctx.roles.includes('admin');
  return {
    user: {
      id: r.id,
      name: r.name,
      email: r.email,
      role: primaryRole(ctx.roles),
      roles: ctx.roles,
      sign_in_method: r.sign_in_method,
      status: r.status,
      last_sign_in_at: r.last_sign_in_at,
    },
    permissions: ctx.permissions,
    tenant: {
      id: r.tenant_id,
      name: r.tenant_name,
      slug: r.slug,
      email_domain: r.email_domain,
      sso_provider: r.sso_provider,
      email_link_enabled: r.email_link_enabled,
      onboarding_status: r.onboarding_status,
      ...r.settings,
    },
    roles: ctx.roles,
    portal: isAdmin ? ('admin' as const) : ('staff' as const),
    onboarding_required: isAdmin && r.onboarding_status !== 'applied',
  };
}

export async function customerMe(db: Queryable, ctx: Ctx) {
  const { rows } = await db.query<{
    id: string;
    email: string;
    name: string;
    persona: string | null;
    company_id: string;
    company_name: string;
    company_domain: string | null;
    tenant_id: string;
    tenant_name: string;
    slug: string;
  }>(
    `SELECT cu.id, cu.email, cu.name, cu.persona,
            cc.id AS company_id, cc.name AS company_name, cc.email_domain AS company_domain,
            t.id AS tenant_id, t.name AS tenant_name, t.slug
       FROM customer_users cu
       JOIN customer_companies cc ON cc.tenant_id = cu.tenant_id AND cc.id = cu.customer_company_id
       JOIN tenants t ON t.id = cu.tenant_id
      WHERE cu.id = $1 AND cu.tenant_id = $2`,
    [ctx.userId, ctx.tenantId],
  );
  const r = rows[0];
  if (!r) throw notFound();
  return {
    user: { id: r.id, email: r.email, name: r.name, persona: r.persona },
    company: { id: r.company_id, name: r.company_name, email_domain: r.company_domain },
    tenant: { id: r.tenant_id, name: r.tenant_name, slug: r.slug },
    portal: 'customer' as const,
  };
}

export const staffMeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/me', { preHandler: requireStaff() }, async (req) => staffMe(app.db, req.ctx));
};

export const customerMeRoutes: FastifyPluginAsync = async (app) => {
  app.get('/me', { preHandler: requireCustomer() }, async (req) => customerMe(app.db, req.ctx));
};
