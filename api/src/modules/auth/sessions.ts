// Sessions (README §5.3): a random token in an httpOnly, Secure, SameSite=Lax cookie;
// only its SHA-256 is stored in `sessions`. Staff and customer cookies have different
// names and paths, so a customer cookie is never even sent to staff routes.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Queryable } from '../../db/index.js';
import { hashToken, newToken } from './tokens.js';

export type SubjectType = 'staff' | 'customer';

export const COOKIE: Record<SubjectType, { name: string; path: string; days: number }> = {
  staff: { name: 'pnb_staff_session', path: '/api/staff/v1', days: 14 },
  customer: { name: 'pnb_session', path: '/api/customer/v1', days: 30 },
};

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k || k in out) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function serializeCookie(name: string, value: string, opts: { path: string; maxAgeSec: number; secure: boolean }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${opts.path}`, `Max-Age=${opts.maxAgeSec}`, 'HttpOnly', 'SameSite=Lax'];
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

function appendSetCookie(reply: FastifyReply, cookie: string) {
  const prev = reply.getHeader('set-cookie');
  const list = prev === undefined ? [] : Array.isArray(prev) ? prev.map(String) : [String(prev)];
  reply.header('set-cookie', [...list, cookie]);
}

/** Creates a session and sets its cookie. */
export async function startSession(
  db: Queryable,
  reply: FastifyReply,
  s: { tenantId: string; subjectType: SubjectType; subjectId: string; days?: number },
) {
  const token = newToken();
  const c = COOKIE[s.subjectType];
  const days = s.days ?? c.days;
  await db.query(
    `INSERT INTO sessions (tenant_id, subject_type, subject_id, token_hash, expires_at, last_seen_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(days => $5), now())`,
    [s.tenantId, s.subjectType, s.subjectId, hashToken(token), days],
  );
  appendSetCookie(reply, serializeCookie(c.name, token, { path: c.path, maxAgeSec: days * 86400, secure: reply.server.config.cookieSecure }));
}

export function clearSessionCookie(reply: FastifyReply, subjectType: SubjectType) {
  const c = COOKIE[subjectType];
  appendSetCookie(reply, serializeCookie(c.name, '', { path: c.path, maxAgeSec: 0, secure: reply.server.config.cookieSecure }));
}

export function sessionToken(req: FastifyRequest, subjectType: SubjectType): string | null {
  const v = parseCookies(req.headers.cookie)[COOKIE[subjectType].name];
  return v && v.length >= 20 && v.length <= 200 ? v : null;
}

/** The live session for the cookie, or null. Touches last_seen_at at most once a minute. */
export async function findSession(db: Queryable, token: string, subjectType: SubjectType) {
  const { rows } = await db.query<{ id: string; tenant_id: string; subject_id: string }>(
    `UPDATE sessions SET last_seen_at = now()
      WHERE token_hash = $1 AND subject_type = $2 AND revoked_at IS NULL AND expires_at > now()
        AND (last_seen_at IS NULL OR last_seen_at < now() - interval '1 minute')
      RETURNING id, tenant_id, subject_id`,
    [hashToken(token), subjectType],
  );
  if (rows[0]) return rows[0];
  const again = await db.query<{ id: string; tenant_id: string; subject_id: string }>(
    `SELECT id, tenant_id, subject_id FROM sessions
      WHERE token_hash = $1 AND subject_type = $2 AND revoked_at IS NULL AND expires_at > now()`,
    [hashToken(token), subjectType],
  );
  return again.rows[0] ?? null;
}

export async function revokeSessionByToken(db: Queryable, token: string, subjectType: SubjectType) {
  await db.query(`UPDATE sessions SET revoked_at = now(), updated_at = now() WHERE token_hash = $1 AND subject_type = $2 AND revoked_at IS NULL`, [
    hashToken(token),
    subjectType,
  ]);
}

/** Signs a person out everywhere (deactivation, disabled customer). */
export async function revokeAllSessions(db: Queryable, tenantId: string, subjectType: SubjectType, subjectId: string) {
  await db.query(
    `UPDATE sessions SET revoked_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND subject_type = $2 AND subject_id = $3 AND revoked_at IS NULL`,
    [tenantId, subjectType, subjectId],
  );
}
