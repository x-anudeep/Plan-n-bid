// Customer sign-up and sign-in with a 6-digit email code. Mounted under /api/customer/v1.
//
//   POST /auth/signup        email + persona → code (account is created on first verify)
//   POST /auth/login         email → code, only if the account exists (same 202 either way)
//   POST /auth/verify        email + code → session (+ customer_users / customer_companies on first verify)
//   POST /auth/resend-code   new code for an open sign-up/sign-in (rate limited)
//   POST /auth/logout
//   GET  /auth/tenant        public name of the fabricator, for the sign-up page
//
// Codes: salted hash only, 10 minutes, 5 wrong tries lock the code, single use.
// Public sign-up never creates staff users or roles: customers live in their own tables.
// The fabricator (tenant) is the optional `tenant` slug, else DEFAULT_TENANT_SLUG.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db, Queryable } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { sendEmail } from '../../lib/email.js';
import { loadCustomerCtx } from '../../middleware/auth.js';
import { AppError, invalid, notFound } from '../../middleware/errors.js';
import { SEND_LIMITS, VERIFY_LIMITS } from '../../middleware/rateLimit.js';
import { domainOf, emailSchema, isPersonalEmail, nameFromDomain, nameFromEmail } from '../auth/email-rules.js';
import { customerMe } from '../auth/me.routes.js';
import { clearSessionCookie, revokeSessionByToken, sessionToken, startSession } from '../auth/sessions.js';
import { CODE_MAX_ATTEMPTS, CODE_TTL_MIN, hashCode, newCode, newSalt, safeEqualHex } from '../auth/tokens.js';

export const PERSONAS = ['general_contractor', 'erector_fabricator', 'owner_developer', 'architect_engineer', 'subcontractor_other', 'other'] as const;

const tenantField = z.string().trim().toLowerCase().max(60).optional();

const codeInvalid = () => new AppError(401, 'code_invalid', "That code didn't work. Check the email or send a new code.", 'code');
const codeLocked = () => new AppError(401, 'code_locked', 'Too many wrong tries. Send a new code.', 'code');

async function tenantFor(db: Queryable, slug: string, opts: { allowClosed?: boolean } = {}) {
  const { rows } = await db.query<{ id: string; name: string; email_domain: string | null; customer_portal: boolean }>(
    `SELECT id, name, email_domain, coalesce((settings #>> '{portals,customer}')::boolean, true) AS customer_portal
       FROM tenants WHERE slug = $1`,
    [slug],
  );
  if (!rows[0]) throw notFound('We couldn’t find that fabricator.');
  // Onboarding can turn the customer portal off (settings.portals.customer = false).
  if (!rows[0].customer_portal && !opts.allowClosed) {
    throw new AppError(403, 'portal_off', `${rows[0].name} doesn’t use the customer portal. Contact them directly for a quotation.`);
  }
  return rows[0];
}

function limitSend(req: FastifyRequest, tenantId: string, email: string) {
  const rl = req.server.rateLimiter;
  rl.hit(`send:ip:${req.ip}`, SEND_LIMITS.perIp.max, SEND_LIMITS.perIp.windowMs);
  rl.hit(`code:${tenantId}:${email}`, SEND_LIMITS.perEmail.max, SEND_LIMITS.perEmail.windowMs);
}

/** Issues a fresh code (older open codes for this email stop working) and emails it. */
async function issueCode(
  db: Db,
  t: { id: string; name: string },
  email: string,
  purpose: 'signup' | 'login',
  persona: string | null,
) {
  const code = newCode();
  const salt = newSalt();
  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE auth_codes SET used_at = now(), updated_at = now() WHERE tenant_id = $1 AND email = $2 AND used_at IS NULL`,
      [t.id, email],
    );
    await tx.query(
      `INSERT INTO auth_codes (tenant_id, email, purpose, persona, code_salt, code_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7))`,
      [t.id, email, purpose, persona, salt, hashCode(code, salt), CODE_TTL_MIN],
    );
  });
  await sendEmail({
    to: email,
    subject: `${code} is your ${t.name} code`,
    text: `Your code is ${code}. It's good for ${CODE_TTL_MIN} minutes.\n\nIf you didn't ask for it, ignore this email.`,
  });
}

export const customerAuthRoutes: FastifyPluginAsync = async (app) => {
  const { db, config } = app;

  app.get('/auth/tenant', async (req) => {
    const q = z.object({ tenant: tenantField }).parse(req.query);
    const t = await tenantFor(db, q.tenant ?? config.defaultTenantSlug, { allowClosed: true });
    return { name: t.name, slug: q.tenant ?? config.defaultTenantSlug, customer_portal: t.customer_portal };
  });

  app.post('/auth/signup', async (req, reply) => {
    const body = z.object({ email: emailSchema, persona: z.enum(PERSONAS), tenant: tenantField }).strict().parse(req.body);
    const t = await tenantFor(db, body.tenant ?? config.defaultTenantSlug);
    if (isPersonalEmail(body.email)) throw invalid('email', 'Use your company email, so your team can share quotations.', 'personal_email');
    if (t.email_domain && domainOf(body.email) === t.email_domain) {
      throw invalid('email', `${t.name} staff sign in on the staff sign-in page.`, 'staff_email');
    }
    limitSend(req, t.id, body.email);
    const existing = await db.query<{ status: string }>(`SELECT status FROM customer_users WHERE tenant_id = $1 AND email = $2`, [t.id, body.email]);
    const status = existing.rows[0]?.status;
    // Already signed up → a sign-in code instead. Disabled → nothing. Same 202 for all.
    if (status === 'active') await issueCode(db, t, body.email, 'login', null);
    else if (!status) await issueCode(db, t, body.email, 'signup', body.persona);
    return reply.status(202).send();
  });

  app.post('/auth/login', async (req, reply) => {
    const body = z.object({ email: emailSchema, tenant: tenantField }).strict().parse(req.body);
    const t = await tenantFor(db, body.tenant ?? config.defaultTenantSlug);
    limitSend(req, t.id, body.email);
    const u = await db.query(`SELECT 1 FROM customer_users WHERE tenant_id = $1 AND email = $2 AND status = 'active'`, [t.id, body.email]);
    if (u.rows.length) await issueCode(db, t, body.email, 'login', null);
    // Same answer whether or not the email exists.
    return reply.status(202).send();
  });

  app.post('/auth/resend-code', async (req, reply) => {
    const body = z.object({ email: emailSchema, tenant: tenantField }).strict().parse(req.body);
    const t = await tenantFor(db, body.tenant ?? config.defaultTenantSlug);
    limitSend(req, t.id, body.email);
    // Re-issue only for a sign-up or sign-in started in the last hour.
    const open = await db.query<{ purpose: 'signup' | 'login'; persona: string | null }>(
      `SELECT purpose, persona FROM auth_codes WHERE tenant_id = $1 AND email = $2 AND created_at > now() - interval '1 hour'
        ORDER BY created_at DESC LIMIT 1`,
      [t.id, body.email],
    );
    if (open.rows[0]) await issueCode(db, t, body.email, open.rows[0].purpose, open.rows[0].persona);
    return reply.status(202).send();
  });

  app.post('/auth/verify', async (req, reply) => {
    req.server.rateLimiter.hit(`verify:ip:${req.ip}`, VERIFY_LIMITS.perIp.max, VERIFY_LIMITS.perIp.windowMs);
    const body = z
      .object({ email: emailSchema, code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.'), tenant: tenantField })
      .strict()
      .parse(req.body);
    const t = await tenantFor(db, body.tenant ?? config.defaultTenantSlug);

    const result = await db.transaction(async (tx) => {
      const c = await tx.query<{ id: string; purpose: 'signup' | 'login'; persona: string | null; code_salt: string; code_hash: string; attempts: number }>(
        `SELECT id, purpose, persona, code_salt, code_hash, attempts FROM auth_codes
          WHERE tenant_id = $1 AND email = $2 AND used_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [t.id, body.email],
      );
      const row = c.rows[0];
      if (!row) return { error: codeInvalid() };
      if (row.attempts >= CODE_MAX_ATTEMPTS) return { error: codeLocked() };
      if (!safeEqualHex(hashCode(body.code, row.code_salt), row.code_hash)) {
        await tx.query(`UPDATE auth_codes SET attempts = attempts + 1, updated_at = now() WHERE id = $1`, [row.id]);
        return { error: row.attempts + 1 >= CODE_MAX_ATTEMPTS ? codeLocked() : codeInvalid() };
      }
      await tx.query(`UPDATE auth_codes SET used_at = now(), updated_at = now() WHERE id = $1`, [row.id]);

      const existing = await tx.query<{ id: string; status: string }>(`SELECT id, status FROM customer_users WHERE tenant_id = $1 AND email = $2`, [
        t.id,
        body.email,
      ]);
      if (existing.rows[0]) {
        if (existing.rows[0].status !== 'active') return { error: codeInvalid() };
        await tx.query(`UPDATE customer_users SET last_login_at = now(), updated_at = now() WHERE id = $1`, [existing.rows[0].id]);
        return { userId: existing.rows[0].id, isNew: false };
      }
      if (row.purpose !== 'signup') return { error: codeInvalid() };

      // First verify: company matched by email domain within this tenant, else a new one.
      const domain = domainOf(body.email);
      const co = await tx.query<{ id: string }>(
        `INSERT INTO customer_companies (tenant_id, name, email_domain, persona) VALUES ($1, $2, $3, $4)
         ON CONFLICT (tenant_id, email_domain) WHERE email_domain IS NOT NULL DO UPDATE SET updated_at = customer_companies.updated_at
         RETURNING id`,
        [t.id, nameFromDomain(domain), domain, row.persona],
      );
      const u = await tx.query<{ id: string }>(
        `INSERT INTO customer_users (tenant_id, customer_company_id, email, name, persona, status, last_login_at)
         VALUES ($1, $2, $3, $4, $5, 'active', now()) RETURNING id`,
        [t.id, co.rows[0]!.id, body.email, nameFromEmail(body.email), row.persona],
      );
      const userId = u.rows[0]!.id;
      await audit(tx, {
        tenantId: t.id, actorType: 'customer', actorId: userId, action: 'customer.signup', entityType: 'customer_user', entityId: userId,
        after: { email: body.email, persona: row.persona, customer_company_id: co.rows[0]!.id },
      });
      return { userId, isNew: true };
    });

    // Wrong-code attempts are committed above, then the error is raised.
    if ('error' in result) throw result.error;
    await startSession(db, reply, { tenantId: t.id, subjectType: 'customer', subjectId: result.userId });
    const ctx = await loadCustomerCtx(db, result.userId, t.id);
    if (!ctx) throw codeInvalid();
    return { ...(await customerMe(db, ctx)), is_new: result.isNew };
  });

  app.post('/auth/logout', async (req, reply) => {
    const token = sessionToken(req, 'customer');
    if (token) await revokeSessionByToken(db, token, 'customer');
    clearSessionCookie(reply, 'customer');
    return reply.status(204).send();
  });
};
