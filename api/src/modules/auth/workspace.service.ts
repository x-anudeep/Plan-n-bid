// Workspace sign-up: a new fabricator tenant with the default roles (README §5.2),
// onboarding not started, and the person who signed up as its first admin.
import type { Queryable } from '../../db/index.js';
import { domainOf, nameFromDomain, nameFromEmail } from './email-rules.js';

export const PERMISSIONS = [
  'projects.manage', 'takeoff_estimate', 'quotations.send', 'bids_pos', 'detailing_receiving', 'prices.view', 'team.manage',
] as const;

export const DEFAULT_ROLES: { key: string; label: string; is_system: boolean; permissions: readonly string[] }[] = [
  { key: 'admin', label: 'Admin', is_system: true, permissions: PERMISSIONS },
  { key: 'pm', label: 'Project manager', is_system: false, permissions: ['projects.manage', 'takeoff_estimate', 'quotations.send', 'prices.view'] },
  { key: 'estimator', label: 'Estimator', is_system: false, permissions: ['takeoff_estimate', 'prices.view'] },
  { key: 'purchasing', label: 'Purchasing', is_system: false, permissions: ['bids_pos', 'prices.view'] },
  { key: 'detailer', label: 'Detailer', is_system: false, permissions: ['detailing_receiving'] },
  { key: 'sales', label: 'Sales', is_system: false, permissions: ['quotations.send'] },
  // Reserved for bids (suppliers); no screens or logins yet.
  { key: 'supplier', label: 'Raw materials (supplier)', is_system: true, permissions: [] },
];

async function uniqueSlug(db: Queryable, base: string): Promise<string> {
  const root = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workspace';
  const { rows } = await db.query<{ slug: string }>(`SELECT slug FROM tenants WHERE slug = $1 OR slug LIKE $1 || '-%'`, [root]);
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) if (!taken.has(`${root}-${i}`)) return `${root}-${i}`;
}

/** Inside a transaction. Returns the new tenant and admin user ids. */
export async function createWorkspace(tx: Queryable, email: string): Promise<{ tenantId: string; userId: string }> {
  const domain = domainOf(email);
  const name = nameFromDomain(domain);
  const slug = await uniqueSlug(tx, domain.split('.')[0] ?? domain);
  const t = await tx.query<{ id: string }>(
    `INSERT INTO tenants (name, slug, email_domain, onboarding_status) VALUES ($1, $2, $3, 'not_started') RETURNING id`,
    [name, slug, domain],
  );
  const tenantId = t.rows[0]!.id;
  for (const r of DEFAULT_ROLES) {
    await tx.query(`INSERT INTO tenant_roles (tenant_id, key, label, is_system) VALUES ($1, $2, $3, $4)`, [tenantId, r.key, r.label, r.is_system]);
    for (const p of PERMISSIONS) {
      await tx.query(`INSERT INTO role_permissions (tenant_id, role_key, permission, allowed) VALUES ($1, $2, $3, $4)`, [
        tenantId, r.key, p, r.permissions.includes(p),
      ]);
    }
  }
  const u = await tx.query<{ id: string }>(
    `INSERT INTO users (tenant_id, email, name, sign_in_method, status, last_sign_in_at)
     VALUES ($1, $2, $3, 'email_link', 'active', now()) RETURNING id`,
    [tenantId, email, nameFromEmail(email)],
  );
  const userId = u.rows[0]!.id;
  await tx.query(`INSERT INTO user_roles (tenant_id, user_id, role_key) VALUES ($1, $2, 'admin')`, [tenantId, userId]);
  await tx.query(
    `INSERT INTO audit_log (tenant_id, actor_type, actor_id, action, entity_type, entity_id, after)
     VALUES ($1, 'staff', $2, 'workspace.create', 'tenant', $1, $3::jsonb)`,
    [tenantId, userId, JSON.stringify({ name, slug, email_domain: domain, admin_email: email })],
  );
  return { tenantId, userId };
}
