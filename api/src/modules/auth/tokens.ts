// Tokens and codes (README §5.3). Only hashes are stored:
//   links, invites, sessions  32 random bytes → SHA-256
//   customer codes            6 digits → SHA-256 with a per-row salt
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** 32-byte random token, URL-safe. Sent to the user; never stored. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** What we store for a token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

/** A 6-digit code, uniformly random, leading zeros kept. */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function newSalt(): string {
  return randomBytes(16).toString('hex');
}

export function hashCode(code: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${code}`, 'utf8').digest('hex');
}

export const CODE_TTL_MIN = 10;
export const CODE_MAX_ATTEMPTS = 5;
export const LINK_TTL_MIN = 15;
export const INVITE_TTL_DAYS = 7;
