import { toApiError } from '../../lib/api';

/** A message a person can act on, for any error thrown by lib/api. */
export function errorText(e: unknown): string {
  return toApiError(e).message;
}

/** Client-side email check (Supabase checks again). */
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function emailHint(email: string): string | null {
  if (!email) return null;
  if (!EMAIL_RE.test(email.trim())) return 'Enter an email like you@company.com.';
  return null;
}

export function initials(name: string | null | undefined): string {
  return (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
