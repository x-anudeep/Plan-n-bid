import type { Role } from '../../lib/api';
import type { Session } from './types';

export const HOME_BY_ROLE: Record<Role, string> = {
  admin: '/admin/users',
  client: '/client/projects',
  vendor: '/vendor/projects',
  supplier: '/supplier/bids',
};

/** Where a signed-in user lands: pending or suspended → /pending; otherwise their role's home. */
export function homePathFor(s: Session): string {
  if (s.profile.status !== 'approved') return '/pending';
  return HOME_BY_ROLE[s.role];
}

/** Only same-origin paths; never protocol-relative (`//evil.com`) or back-slash tricks. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  return next;
}

const AUTH_PAGES = ['/signin', '/signup', '/customer/signup', '/accept-invite', '/reset-password'];
/** Role-neutral paths used in email links; LinkResolver sends them on. */
const LINK_PATHS = /^\/(projects|bids)\/[^/]+$/;

/** Path after sign-in: a safe `next` inside this user's area (or an email link), else `homePathFor`. */
export function postLoginPath(s: Session, next?: string | null): string {
  const home = homePathFor(s);
  if (home === '/pending') return home;
  const n = safeNext(next);
  if (!n) return home;
  const path = n.split(/[?#]/)[0]!;
  if (AUTH_PAGES.includes(path)) return home;
  if (LINK_PATHS.test(path) || path.startsWith('/account/') || path === '/join') return n;
  if (path === `/${s.role}` || path.startsWith(`/${s.role}/`)) return n;
  return home;
}
