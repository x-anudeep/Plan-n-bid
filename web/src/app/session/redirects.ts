import type { Session } from './types';

/**
 * Where a signed-in user lands (README §5.4):
 * admin with onboarding_required → /onboarding; projects.manage → /home;
 * other staff → /my-projects; customer → /customer.
 */
export function homePathFor(s: Session): string {
  if (s.portal === 'customer') return '/customer';
  if (s.onboardingRequired && (s.portal === 'admin' || s.roles.includes('admin'))) return '/onboarding';
  if (s.permissions.includes('projects.manage')) return '/home';
  return '/my-projects';
}

/** Only same-origin paths; never protocol-relative (`//evil.com`) or back-slash tricks. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  return next;
}

const AUTH_PAGES = ['/signin', '/signup', '/accept-invite', '/customer/signup'];

/** Path after sign-in: a safe `next` that belongs to this user's portal, else `homePathFor`. Onboarding wins. */
export function postLoginPath(s: Session, next?: string | null): string {
  const home = homePathFor(s);
  if (home === '/onboarding') return home;
  const n = safeNext(next);
  if (!n) return home;
  const path = n.split(/[?#]/)[0]!;
  if (AUTH_PAGES.includes(path)) return home;
  const isCustomerPath = path === '/customer' || path.startsWith('/customer/');
  if ((s.portal === 'customer') !== isCustomerPath) return home;
  return n;
}
