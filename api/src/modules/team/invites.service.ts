// createInvite (README §5.4). Minimal version for PR #1 so onboarding can be built;
// a/team (PR #5) adds role checks, domain rule, de-duplication and audit.
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../../db/index.js';
import { sendEmail } from '../../lib/email.js';

export type CreateInviteInput = { tenantId: string; email: string; roleKeys: string[]; invitedBy: string };

export function makeCreateInvite(db: Db) {
  return async function createInvite({ tenantId, email, roleKeys, invitedBy }: CreateInviteInput): Promise<{ inviteId: string }> {
    const token = randomBytes(32).toString('base64url');
    const hash = createHash('sha256').update(token).digest('hex');
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO invites (tenant_id, email, role_keys, invited_by, token_hash, expires_at)
       VALUES ($1, lower($2), $3::text[], $4, $5, now() + interval '7 days') RETURNING id`,
      [tenantId, email, roleKeys, invitedBy, hash],
    );
    await sendEmail({ to: email, subject: 'You are invited to PLAN-N-BID', text: `Accept: /accept-invite?token=${token}` });
    return { inviteId: rows[0]!.id };
  };
}

export type CreateInvite = ReturnType<typeof makeCreateInvite>;
