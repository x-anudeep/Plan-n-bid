// createInvite (README §5.4) — used by the Team page and by Person B's onboarding apply.
//
//   createInvite({ tenantId, email, roleKeys, invitedBy }) → { inviteId }
//
// Rules:
//   * every role must exist and be enabled in the tenant; never the reserved `supplier`
//   * emails outside tenants.email_domain (when set) are only allowed while the tenant
//     lets non-company accounts sign in by email link (email_link_enabled); otherwise 422
//   * someone already active in the tenant can't be invited (409)
//   * one open invite per email: inviting again refreshes it (new link, new expiry, the
//     new roles) and returns the same inviteId
//   * the email holds the only copy of the token; we store its hash
//   * every invite is written to audit_log
import type { Db, Queryable } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { sendEmail } from '../../lib/email.js';
import { AppError, conflict, invalid } from '../../middleware/errors.js';
import { domainOf, emailSchema } from '../auth/email-rules.js';
import { INVITE_TTL_DAYS, hashToken, newToken } from '../auth/tokens.js';

export type CreateInviteInput = { tenantId: string; email: string; roleKeys: string[]; invitedBy: string };
export type CreateInvite = (input: CreateInviteInput) => Promise<{ inviteId: string }>;

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin', pm: 'Project manager', estimator: 'Estimator', purchasing: 'Purchasing', detailer: 'Detailer', sales: 'Sales',
};

/** Roles that may be given to staff in this tenant: exist, enabled, not supplier. Throws 422 otherwise. */
export async function checkRoleKeys(db: Queryable, tenantId: string, roleKeys: string[], field = 'roles'): Promise<string[]> {
  // Keep the caller's order (onboarding lists the main role first); drop duplicates.
  const keys = [...new Set(roleKeys.map((r) => r.trim()).filter(Boolean))];
  if (!keys.length) throw invalid(field, 'Pick at least one role.');
  const { rows } = await db.query<{ key: string }>(
    `SELECT key FROM tenant_roles WHERE tenant_id = $1 AND enabled AND key <> 'supplier' AND key = ANY($2::text[])`,
    [tenantId, keys],
  );
  const ok = new Set(rows.map((r) => r.key));
  const bad = keys.find((k) => !ok.has(k));
  if (bad) throw invalid(field, `"${bad}" isn't a role people can have here.`, 'invalid_role');
  return keys;
}

async function sendInviteEmail(
  db: Queryable,
  appUrl: string,
  i: { tenantId: string; email: string; roleKeys: string[]; invitedBy: string | null; token: string },
) {
  const { rows } = await db.query<{ tenant: string; inviter: string | null }>(
    `SELECT t.name AS tenant, u.name AS inviter FROM tenants t LEFT JOIN users u ON u.tenant_id = t.id AND u.id = $2 WHERE t.id = $1`,
    [i.tenantId, i.invitedBy],
  );
  const r = rows[0]!;
  const roles = i.roleKeys.map((k) => ROLE_LABELS[k] ?? k).join(' / ');
  await sendEmail({
    to: i.email,
    subject: `${r.inviter ?? 'Your admin'} invited you to ${r.tenant} on PLAN N BID`,
    text:
      `${r.inviter ?? 'Your admin'} invited you to join ${r.tenant} on PLAN N BID as ${roles}.\n\n` +
      `Accept the invite:\n${appUrl}/accept-invite?token=${encodeURIComponent(i.token)}\n\n` +
      `The link works once and expires in ${INVITE_TTL_DAYS} days.`,
  });
}

export function makeCreateInvite(db: Db, appUrl = process.env.APP_URL ?? 'http://localhost:5173'): CreateInvite {
  return async function createInvite({ tenantId, email: rawEmail, roleKeys, invitedBy }) {
    const parsed = emailSchema.safeParse(rawEmail);
    if (!parsed.success) throw invalid('email', 'Enter an email like you@company.com.');
    const email = parsed.data;
    const token = newToken();

    const { inviteId, keys } = await db.transaction(async (tx) => {
      // One invite change per tenant at a time (keeps "one open invite per email" simple).
      const t = await tx.query<{ email_domain: string | null; email_link_enabled: boolean }>(
        `SELECT email_domain, email_link_enabled FROM tenants WHERE id = $1 FOR UPDATE`,
        [tenantId],
      );
      const tenant = t.rows[0];
      if (!tenant) throw new AppError(404, 'not_found', 'Not found.');
      const keys = await checkRoleKeys(tx, tenantId, roleKeys);

      if (tenant.email_domain && domainOf(email) !== tenant.email_domain && !tenant.email_link_enabled) {
        throw invalid('email', `Only ${tenant.email_domain} addresses can be invited while email links are off.`, 'outside_domain');
      }
      const member = await tx.query(`SELECT 1 FROM users WHERE tenant_id = $1 AND email = $2 AND status = 'active'`, [tenantId, email]);
      if (member.rows.length) throw conflict(`${email} is already on the team.`, 'already_member', 'email');

      const open = await tx.query<{ id: string; role_keys: string[] }>(
        `SELECT id, role_keys FROM invites WHERE tenant_id = $1 AND email = $2 AND accepted_at IS NULL AND cancelled_at IS NULL`,
        [tenantId, email],
      );
      let id: string;
      if (open.rows[0]) {
        id = open.rows[0].id;
        await tx.query(
          `UPDATE invites SET role_keys = $3::text[], invited_by = $4, token_hash = $5,
                  expires_at = now() + make_interval(days => $6), updated_at = now()
            WHERE id = $1 AND tenant_id = $2`,
          [id, tenantId, keys, invitedBy, hashToken(token), INVITE_TTL_DAYS],
        );
        await audit(tx, {
          tenantId, actorType: 'staff', actorId: invitedBy, action: 'invite.refresh', entityType: 'invite', entityId: id,
          before: { role_keys: open.rows[0].role_keys }, after: { email, role_keys: keys },
        });
      } else {
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO invites (tenant_id, email, role_keys, invited_by, token_hash, expires_at)
           VALUES ($1, $2, $3::text[], $4, $5, now() + make_interval(days => $6)) RETURNING id`,
          [tenantId, email, keys, invitedBy, hashToken(token), INVITE_TTL_DAYS],
        );
        id = ins.rows[0]!.id;
        await audit(tx, {
          tenantId, actorType: 'staff', actorId: invitedBy, action: 'invite.create', entityType: 'invite', entityId: id,
          after: { email, role_keys: keys },
        });
      }
      return { inviteId: id, keys };
    });

    // After commit: a failed email never leaves a half-written invite.
    await sendInviteEmail(db, appUrl, { tenantId, email, roleKeys: keys, invitedBy, token });
    return { inviteId };
  };
}

/** New link for an open invite (resend). Returns false if there is no open invite with that id in the tenant. */
export async function resendInvite(db: Db, appUrl: string, tenantId: string, inviteId: string, actorId: string): Promise<boolean> {
  const token = newToken();
  const row = await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ email: string; role_keys: string[]; invited_by: string | null }>(
      `UPDATE invites SET token_hash = $3, expires_at = now() + make_interval(days => $4), updated_at = now()
        WHERE id = $1 AND tenant_id = $2 AND accepted_at IS NULL AND cancelled_at IS NULL
        RETURNING email, role_keys, invited_by`,
      [inviteId, tenantId, hashToken(token), INVITE_TTL_DAYS],
    );
    if (rows[0]) {
      await audit(tx, { tenantId, actorType: 'staff', actorId, action: 'invite.resend', entityType: 'invite', entityId: inviteId, after: { email: rows[0].email } });
    }
    return rows[0];
  });
  if (!row) return false;
  await sendInviteEmail(db, appUrl, { tenantId, email: row.email, roleKeys: row.role_keys, invitedBy: actorId, token });
  return true;
}
