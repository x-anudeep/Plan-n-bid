import type { Queryable } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { buildTenantConfig, type CustomFieldConfig, type TenantConfig, type TradeConfig } from './config.js';
import { diffConfig, keepRolesInUse, type CurrentConfig, type CurrentSeat } from './diff.js';
import { loadAnswers } from './onboarding.store.js';
import { QUESTIONS } from './questions.v1.js';

/** The tenant's current setup, in TenantConfig shape. */
export async function loadCurrentConfig(tx: Queryable, tenantId: string): Promise<CurrentConfig> {
  const t = (
    await tx.query<{ name: string; email_domain: string | null; sso_provider: 'microsoft' | 'google' | null; email_link_enabled: boolean; settings: Record<string, unknown> }>(
      `SELECT name, email_domain, sso_provider, email_link_enabled, settings FROM tenants WHERE id = $1`,
      [tenantId],
    )
  ).rows[0]!;
  const roles = (
    await tx.query<CurrentConfig['roles'][number]>(`SELECT key, label, is_system, enabled FROM tenant_roles WHERE tenant_id = $1 ORDER BY key`, [tenantId])
  ).rows;
  const perms = (
    await tx.query<{ role_key: string; permission: string }>(
      `SELECT role_key, permission FROM role_permissions WHERE tenant_id = $1 AND allowed ORDER BY role_key, permission`,
      [tenantId],
    )
  ).rows;
  const permissions: Record<string, string[]> = {};
  for (const p of perms) (permissions[p.role_key] ??= []).push(p.permission);
  const trades = (await tx.query<TradeConfig>(`SELECT key, label, enabled FROM tenant_trades WHERE tenant_id = $1 ORDER BY key`, [tenantId])).rows;
  const seats = (
    await tx.query<CurrentSeat>(
      `SELECT id, name, email, role_keys, status, invite_id FROM planned_seats WHERE tenant_id = $1 ORDER BY created_at, id`,
      [tenantId],
    )
  ).rows;
  const custom_fields = (
    await tx.query<CustomFieldConfig>(
      `SELECT key, label, type, options, required FROM custom_field_definitions WHERE tenant_id = $1 AND entity = 'project' ORDER BY key`,
      [tenantId],
    )
  ).rows;
  const applied = await tx.query(`SELECT 1 FROM onboarding_applies WHERE tenant_id = $1 LIMIT 1`, [tenantId]);
  return {
    tenant: { name: t.name, email_domain: t.email_domain, sso_provider: t.sso_provider, email_link_enabled: t.email_link_enabled },
    roles,
    permissions,
    trades,
    seats,
    settings: t.settings ?? {},
    custom_fields,
    applied_before: applied.rows.length > 0,
  };
}

/** Number of active or invited users holding each role. */
async function rolesInUse(tx: Queryable, tenantId: string): Promise<Record<string, number>> {
  const { rows } = await tx.query<{ role_key: string; n: number }>(
    `SELECT ur.role_key, count(*)::int AS n FROM user_roles ur JOIN users u ON u.id = ur.user_id AND u.tenant_id = ur.tenant_id
      WHERE ur.tenant_id = $1 AND u.status <> 'deactivated' GROUP BY ur.role_key`,
    [tenantId],
  );
  return Object.fromEntries(rows.map((r) => [r.role_key, r.n]));
}

async function existingUserEmails(tx: Queryable, tenantId: string): Promise<Set<string>> {
  const { rows } = await tx.query<{ email: string }>(`SELECT lower(email) AS email FROM users WHERE tenant_id = $1`, [tenantId]);
  return new Set(rows.map((r) => r.email));
}

/** Generated config (with in-use roles kept) and its diff against the current setup. */
export async function buildPreview(tx: Queryable, tenantId: string) {
  const answers = await loadAnswers(tx, tenantId);
  const generated: TenantConfig = buildTenantConfig(answers);
  const { config, kept } = keepRolesInUse(generated, await rolesInUse(tx, tenantId));
  const current = await loadCurrentConfig(tx, tenantId);
  const diff = diffConfig(current, config, kept, await existingUserEmails(tx, tenantId));
  const missing = QUESTIONS.filter((q) => !q.optional && !(q.key in answers)).map((q) => q.key);
  return { answers, config, current, diff, missing };
}

export type Preview = Awaited<ReturnType<typeof buildPreview>>;

/** Planned seats with an email that still need an invite (no user, no pending invite). */
export async function seatsToInvite(tx: Queryable, ctx: Ctx) {
  const { rows } = await tx.query<{ id: string; email: string; role_keys: string[] }>(
    `SELECT s.id, lower(s.email) AS email, s.role_keys FROM planned_seats s
      WHERE s.tenant_id = $1 AND s.status = 'planned' AND s.invite_id IS NULL AND s.email IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = s.tenant_id AND lower(u.email) = lower(s.email))
      ORDER BY s.created_at, s.id`,
    [ctx.tenantId],
  );
  return rows;
}

export async function pendingInviteFor(tx: Queryable, tenantId: string, email: string): Promise<string | null> {
  const { rows } = await tx.query<{ id: string }>(
    `SELECT id FROM invites WHERE tenant_id = $1 AND lower(email) = lower($2)
        AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`,
    [tenantId, email],
  );
  return rows[0]?.id ?? null;
}
