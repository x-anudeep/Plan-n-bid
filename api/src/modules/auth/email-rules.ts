// Email rules shared by staff and customer sign-up.
import { z } from 'zod';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter an email like you@company.com.');

const FREE = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'yandex.com', 'zoho.com',
]);

export const domainOf = (email: string) => email.split('@')[1]!.toLowerCase();

/** Personal mailbox providers: sign-up needs a work email. */
export function isPersonalEmail(email: string): boolean {
  const d = domainOf(email);
  return FREE.has(d) || /^(gmail|yahoo|outlook|hotmail|icloud|aol)\./.test(d);
}

/** "acme-steel.com" → "Acme Steel" (a starting name; onboarding asks for the real one). */
export function nameFromDomain(domain: string): string {
  const label = domain.split('.')[0] ?? domain;
  return label
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ') || domain;
}

/** "chris.k@acme.com" → "Chris K" (a starting display name). */
export function nameFromEmail(email: string): string {
  return (email.split('@')[0] ?? '')
    .split(/[._+-]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');
}
