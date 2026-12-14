import type { Db } from '../../db/index.js';
import { withTenant } from '../../db/index.js';
import type { Ctx } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errors.js';
import type { CreateInvite } from '../team/invites.service.js';
import { writeAudit } from '../projects/projects.service.js';
import { PERMISSIONS } from './config.js';
import { buildPreview, pendingInviteFor, seatsToInvite } from './onboarding.service.js';

export type ApplyResult = {
  applied: true;
  diff: Awaited<ReturnType<typeof buildPreview>>['diff'];
  invites: { sent: string[]; linked: string[]; failed: { email: string; message: string }[] };
};

/**
 * POST /onboarding/apply. One transaction writes config rows (roles, permissions,
 * trades, custom fields, settings, planned seats) and records the apply. Invites go out
 * after commit, so a failed email never rolls back the config.
 *
 * Safe to re-run: upserts only touch rows whose values change; never deletes or
 * deactivates users or touches user_roles (so the last admin is never removed);
 * seats that already have an invite are never invited again.
 */
export async function applyOnboarding(db: Db, ctx: Ctx, createInvite: CreateInvite): Promise<ApplyResult> {
  const { diff, toInvite } = await withTenant(db, ctx.tenantId, async (tx) => {
    // Serialise applies for this tenant.
    await tx.query(`SELECT 1 FROM tenants WHERE id = $1 FOR UPDATE`, [ctx.tenantId]);
    const preview = await buildPreview(tx, ctx.tenantId);
    if (preview.missing.length) {
      throw new AppError(422, 'incomplete', 'Answer every required question before applying.', preview.missing[0]);
    }
    const { config, diff, current } = preview;
    const t = ctx.tenantId;

    // Tenant fields and settings (settings are merged, never wiped).
    const settings = Object.fromEntries(Object.entries(config.settings).filter(([, v]) => v !== null));
    await tx.query(
      `UPDATE tenants SET
          name = coalesce($2, name),
          email_domain = coalesce($3, email_domain),
          sso_provider = $4,
          email_link_enabled = $5,
          settings = settings || $6::jsonb,
          onboarding_status = 'applied',
          updated_at = now()
        WHERE id = $1`,
      [t, config.tenant.name, config.tenant.email_domain, config.tenant.sso_provider, config.tenant.email_link_enabled, JSON.stringify(settings)],
    );

    // Roles
    for (const r of config.roles) {
      await tx.query(
        `INSERT INTO tenant_roles (tenant_id, key, label, is_system, enabled) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tenant_id, key) DO UPDATE SET label = EXCLUDED.label, is_system = EXCLUDED.is_system, enabled = EXCLUDED.enabled, updated_at = now()
         WHERE (tenant_roles.label, tenant_roles.is_system, tenant_roles.enabled) IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.is_system, EXCLUDED.enabled)`,
        [t, r.key, r.label, r.is_system, r.enabled],
      );
    }

    // Permissions: one row per (role, permission) with allowed true/false.
    for (const [role, perms] of Object.entries(config.permissions)) {
      for (const p of PERMISSIONS) {
        await tx.query(
          `INSERT INTO role_permissions (tenant_id, role_key, permission, allowed) VALUES ($1, $2, $3, $4)
           ON CONFLICT (tenant_id, role_key, permission) DO UPDATE SET allowed = EXCLUDED.allowed, updated_at = now()
           WHERE role_permissions.allowed IS DISTINCT FROM EXCLUDED.allowed`,
          [t, role, p, perms.includes(p)],
        );
      }
    }

    // Trades (unknown ones are switched off, not deleted)
    for (const tr of config.trades) {
      await tx.query(
        `INSERT INTO tenant_trades (tenant_id, key, label, enabled) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, key) DO UPDATE SET label = EXCLUDED.label, enabled = EXCLUDED.enabled, updated_at = now()
         WHERE (tenant_trades.label, tenant_trades.enabled) IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.enabled)`,
        [t, tr.key, tr.label, tr.enabled],
      );
    }
    await tx.query(`UPDATE tenant_trades SET enabled = false, updated_at = now() WHERE tenant_id = $1 AND enabled AND NOT (key = ANY($2::text[]))`, [
      t,
      config.trades.map((x) => x.key),
    ]);

    // Custom fields (never deleted: projects may hold values)
    for (const f of config.custom_fields) {
      await tx.query(
        `INSERT INTO custom_field_definitions (tenant_id, entity, key, label, type, options, required)
         VALUES ($1, 'project', $2, $3, $4, $5::jsonb, $6)
         ON CONFLICT (tenant_id, entity, key) DO UPDATE SET label = EXCLUDED.label, type = EXCLUDED.type, options = EXCLUDED.options,
           required = EXCLUDED.required, updated_at = now()
         WHERE (custom_field_definitions.label, custom_field_definitions.type, custom_field_definitions.options, custom_field_definitions.required)
               IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.type, EXCLUDED.options, EXCLUDED.required)`,
        [t, f.key, f.label, f.type, f.options ? JSON.stringify(f.options) : null, f.required],
      );
    }

    // Seats: add new, skip planned seats no longer wanted.
    for (const [i, s] of diff.seats.new.entries()) {
      // Keep the answer order: clock_timestamp() alone can tie (ms clock), so add the position.
      await tx.query(
        `INSERT INTO planned_seats (tenant_id, name, email, role_keys, status, created_at)
         VALUES ($1, $2, $3, $4::text[], 'planned', clock_timestamp() + make_interval(secs => $5::int / 1000.0))`,
        [t, s.name, s.email, s.role_keys, i],
      );
    }
    for (const s of diff.seats.removed) {
      await tx.query(`UPDATE planned_seats SET status = 'skipped', updated_at = now() WHERE tenant_id = $1 AND id = $2 AND status = 'planned'`, [t, s.id]);
    }

    await tx.query(`INSERT INTO onboarding_applies (tenant_id, config, applied_by) VALUES ($1, $2::jsonb, $3)`, [t, JSON.stringify(config), ctx.userId]);
    await writeAudit(tx, ctx, 'onboarding.apply', 'tenant', t, { roles: current.roles, permissions: current.permissions }, { diff });

    // Invite in the order people were entered (timestamps can tie within one transaction).
    const order = new Map(config.seats.map((s, i) => [s.email?.toLowerCase(), i]));
    const pending = await seatsToInvite(tx, ctx);
    pending.sort((a, b) => (order.get(a.email) ?? Infinity) - (order.get(b.email) ?? Infinity));
    return { diff, toInvite: pending };
  });

  // After commit: invites. Link an existing pending invite instead of sending a second one.
  const invites: ApplyResult['invites'] = { sent: [], linked: [], failed: [] };
  for (const seat of toInvite) {
    try {
      const pending = await withTenant(db, ctx.tenantId, (tx) => pendingInviteFor(tx, ctx.tenantId, seat.email));
      const inviteId = pending ?? (await createInvite({ tenantId: ctx.tenantId, email: seat.email, roleKeys: seat.role_keys, invitedBy: ctx.userId })).inviteId;
      await withTenant(db, ctx.tenantId, (tx) =>
        tx.query(
          `UPDATE planned_seats SET status = 'invited', invite_id = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2 AND invite_id IS NULL`,
          [ctx.tenantId, seat.id, inviteId],
        ),
      );
      (pending ? invites.linked : invites.sent).push(seat.email);
    } catch (e) {
      invites.failed.push({ email: seat.email, message: e instanceof Error ? e.message : 'Invite failed' });
    }
  }
  return { applied: true, diff, invites };
}
