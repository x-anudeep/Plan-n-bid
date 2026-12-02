// Staff sign-in and workspace sign-up (no passwords). Mounted under /api/staff/v1.
//
//   POST /auth/email-link           send a sign-in link (or, with create_workspace, a sign-up link)
//   POST /auth/email-link/consume   open the link → session (and, for sign-up, the new workspace)
//   POST /auth/invite/lookup        who invited me, to what, as what (Accept invite screen)
//   POST /auth/accept-invite        create or activate the invited user → session
//   POST /auth/logout               revoke the session
//
// /auth/email-link answers 202 whether or not the email belongs to anyone (README §5.3).
// Tokens travel in request bodies, never in URLs the API logs.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Queryable } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { sendEmail } from '../../lib/email.js';
import { loadStaffCtx } from '../../middleware/auth.js';
import { AppError, invalid } from '../../middleware/errors.js';
import { SEND_LIMITS, VERIFY_LIMITS } from '../../middleware/rateLimit.js';
import { domainOf, emailSchema, isPersonalEmail, nameFromEmail } from './email-rules.js';
import { primaryRole, staffMe } from './me.routes.js';
import { clearSessionCookie, revokeSessionByToken, sessionToken, startSession } from './sessions.js';
import { LINK_TTL_MIN, hashToken, newToken } from './tokens.js';
import { createWorkspace } from './workspace.service.js';

const linkInvalid = () => new AppError(401, 'link_invalid', 'This sign-in link has expired or was already used. Request a new one.');
const inviteInvalid = () =>
  new AppError(422, 'invite_invalid', 'This invite has expired, was cancelled, or was already used. Ask your admin to send a new one.', 'token');

const tokenBody = z.object({ token: z.string().trim().min(20).max(200) }).strict();

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin', pm: 'Project manager', estimator: 'Estimator', purchasing: 'Purchasing', detailer: 'Detailer', sales: 'Sales',
};

async function issueLink(db: Queryable, appUrl: string, l: { tenantId: string | null; email: string; purpose: 'sign_in' | 'create_workspace' }) {
  const token = newToken();
  await db.query(
    `INSERT INTO login_links (tenant_id, email, purpose, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
    [l.tenantId, l.email, l.purpose, hashToken(token), LINK_TTL_MIN],
  );
  return `${appUrl}/signin?link=${encodeURIComponent(token)}`;
}

function limitSend(req: FastifyRequest, email: string) {
  const rl = req.server.rateLimiter;
  rl.hit(`send:ip:${req.ip}`, SEND_LIMITS.perIp.max, SEND_LIMITS.perIp.windowMs);
  rl.hit(`send:email:${email}`, SEND_LIMITS.perEmail.max, SEND_LIMITS.perEmail.windowMs);
}

function limitVerify(req: FastifyRequest) {
  req.server.rateLimiter.hit(`verify:ip:${req.ip}`, VERIFY_LIMITS.perIp.max, VERIFY_LIMITS.perIp.windowMs);
}

export const staffAuthRoutes: FastifyPluginAsync = async (app) => {
  const { db, config } = app;

  app.post('/auth/email-link', async (req, reply) => {
    const body = z.object({ email: emailSchema, create_workspace: z.boolean().optional() }).strict().parse(req.body);
    const email = body.email;

    if (body.create_workspace) {
      if (isPersonalEmail(email)) throw invalid('email', 'Use your company email, not a personal one.', 'personal_email');
      limitSend(req, email);
      const url = await issueLink(db, config.appUrl, { tenantId: null, email, purpose: 'create_workspace' });
      await sendEmail({
        to: email,
        subject: 'Create your PLAN N BID workspace',
        text: `Open this link on the same device to create your workspace:\n${url}\n\nIt works once and expires in ${LINK_TTL_MIN} minutes. If you didn't ask for this, ignore this email.`,
      });
      return reply.status(202).send();
    }

    limitSend(req, email);
    // Invited (active) people only. SSO isn't wired yet, so SSO users get a link too;
    // `email_link_enabled = false` turns links off for non-SSO accounts.
    const { rows } = await db.query<{ tenant_id: string; tenant_name: string }>(
      `SELECT u.tenant_id, t.name AS tenant_name
         FROM users u JOIN tenants t ON t.id = u.tenant_id
        WHERE u.email = $1 AND u.status = 'active' AND (t.email_link_enabled OR u.sign_in_method = 'sso')
        ORDER BY u.last_sign_in_at DESC NULLS LAST`,
      [email],
    );
    if (rows.length) {
      const links: string[] = [];
      for (const r of rows) links.push(`${r.tenant_name}: ${await issueLink(db, config.appUrl, { tenantId: r.tenant_id, email, purpose: 'sign_in' })}`);
      await sendEmail({
        to: email,
        subject: 'Sign in to PLAN N BID',
        text: `Open the link on this device to sign in:\n${links.join('\n')}\n\nIt works once and expires in ${LINK_TTL_MIN} minutes.`,
      });
    }
    // Same answer whether or not the email exists.
    return reply.status(202).send();
  });

  app.post('/auth/email-link/consume', async (req, reply) => {
    limitVerify(req);
    const { token } = tokenBody.parse(req.body);
    const used = await db.query<{ tenant_id: string | null; email: string; purpose: 'sign_in' | 'create_workspace' }>(
      `UPDATE login_links SET used_at = now(), updated_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING tenant_id, email, purpose`,
      [hashToken(token)],
    );
    const link = used.rows[0];
    if (!link) throw linkInvalid();

    let tenantId: string;
    let userId: string;
    if (link.purpose === 'create_workspace') {
      // Already on a team? Sign them in there instead of creating a duplicate workspace.
      const existing = await db.query<{ id: string; tenant_id: string }>(
        `SELECT id, tenant_id FROM users WHERE email = $1 AND status = 'active' ORDER BY last_sign_in_at DESC NULLS LAST LIMIT 1`,
        [link.email],
      );
      if (existing.rows[0]) ({ id: userId, tenant_id: tenantId } = existing.rows[0]);
      else ({ tenantId, userId } = await db.transaction((tx) => createWorkspace(tx, link.email)));
    } else {
      const u = await db.query<{ id: string }>(`SELECT id FROM users WHERE tenant_id = $1 AND email = $2 AND status = 'active'`, [
        link.tenant_id,
        link.email,
      ]);
      if (!u.rows[0]) throw linkInvalid();
      tenantId = link.tenant_id!;
      userId = u.rows[0].id;
    }

    await db.query(`UPDATE users SET last_sign_in_at = now(), updated_at = now() WHERE id = $1 AND tenant_id = $2`, [userId, tenantId]);
    await startSession(db, reply, { tenantId, subjectType: 'staff', subjectId: userId });
    const ctx = await loadStaffCtx(db, userId, tenantId);
    if (!ctx) throw linkInvalid();
    return staffMe(db, ctx);
  });

  app.post('/auth/invite/lookup', async (req) => {
    limitVerify(req);
    const { token } = tokenBody.parse(req.body);
    const { rows } = await db.query<{ email: string; role_keys: string[]; expires_at: Date; created_at: Date; tenant_name: string; invited_by: string | null }>(
      `SELECT i.email, i.role_keys, i.expires_at, i.created_at, t.name AS tenant_name, inv.name AS invited_by
         FROM invites i
         JOIN tenants t ON t.id = i.tenant_id
         LEFT JOIN users inv ON inv.tenant_id = i.tenant_id AND inv.id = i.invited_by
        WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now()`,
      [hashToken(token)],
    );
    const r = rows[0];
    if (!r) throw inviteInvalid();
    return {
      email: r.email,
      tenant: { name: r.tenant_name },
      roles: r.role_keys,
      role_labels: r.role_keys.map((k) => ROLE_LABELS[k] ?? k),
      invited_by: r.invited_by,
      invited_at: r.created_at,
      expires_at: r.expires_at,
    };
  });

  app.post('/auth/accept-invite', async (req, reply) => {
    limitVerify(req);
    const body = z
      .object({ token: z.string().trim().min(20).max(200), name: z.string().trim().min(1).max(120).optional() })
      .strict()
      .parse(req.body);

    const { tenantId, userId } = await db.transaction(async (tx) => {
      const inv = await tx.query<{ id: string; tenant_id: string; email: string; role_keys: string[]; email_domain: string | null; sso_provider: string | null }>(
        `SELECT i.id, i.tenant_id, i.email, i.role_keys, t.email_domain, t.sso_provider
           FROM invites i JOIN tenants t ON t.id = i.tenant_id
          WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > now()
          FOR UPDATE OF i`,
        [hashToken(body.token)],
      );
      const i = inv.rows[0];
      if (!i) throw inviteInvalid();

      // Only roles that still exist and are enabled in this tenant; never the reserved supplier role.
      const roles = await tx.query<{ key: string }>(
        `SELECT key FROM tenant_roles WHERE tenant_id = $1 AND enabled AND key <> 'supplier' AND key = ANY($2::text[]) ORDER BY key`,
        [i.tenant_id, i.role_keys],
      );
      const roleKeys = roles.rows.map((r) => r.key);
      if (!roleKeys.length) throw invalid('token', "This invite's role is no longer used. Ask your admin for a new invite.", 'invite_invalid');

      const method = i.sso_provider && i.email_domain && domainOf(i.email) === i.email_domain ? 'sso' : 'email_link';
      const existing = await tx.query<{ id: string; status: string }>(`SELECT id, status FROM users WHERE tenant_id = $1 AND email = $2`, [
        i.tenant_id,
        i.email,
      ]);
      let uid: string;
      if (existing.rows[0]) {
        uid = existing.rows[0].id;
        await tx.query(
          `UPDATE users SET status = 'active', name = coalesce($3, nullif(name, ''), $4), last_sign_in_at = now(), updated_at = now()
            WHERE id = $1 AND tenant_id = $2`,
          [uid, i.tenant_id, body.name ?? null, nameFromEmail(i.email)],
        );
      } else {
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO users (tenant_id, email, name, sign_in_method, status, last_sign_in_at)
           VALUES ($1, $2, $3, $4, 'active', now()) RETURNING id`,
          [i.tenant_id, i.email, body.name ?? nameFromEmail(i.email), method],
        );
        uid = ins.rows[0]!.id;
      }
      for (const k of roleKeys) {
        await tx.query(`INSERT INTO user_roles (tenant_id, user_id, role_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [i.tenant_id, uid, k]);
      }
      await tx.query(`UPDATE invites SET accepted_at = now(), updated_at = now() WHERE id = $1 AND tenant_id = $2`, [i.id, i.tenant_id]);
      await audit(tx, {
        tenantId: i.tenant_id, actorType: 'staff', actorId: uid, action: 'invite.accept', entityType: 'user', entityId: uid,
        before: existing.rows[0] ? { status: existing.rows[0].status } : null, after: { status: 'active', roles: roleKeys, invite_id: i.id },
      });
      return { tenantId: i.tenant_id, userId: uid };
    });

    await startSession(db, reply, { tenantId, subjectType: 'staff', subjectId: userId });
    const ctx = await loadStaffCtx(db, userId, tenantId);
    if (!ctx) throw inviteInvalid();
    const me = await staffMe(db, ctx);
    return { ...me.user, role: primaryRole(ctx.roles) };
  });

  app.post('/auth/logout', async (req, reply) => {
    const token = sessionToken(req, 'staff');
    if (token) await revokeSessionByToken(db, token, 'staff');
    clearSessionCookie(reply, 'staff');
    return reply.status(204).send();
  });
};
