import { useContext } from 'react';
import { SessionContext } from './SessionProvider';

/**
 * `useSession()` → `{ user, roles, permissions, tenant, portal, onboardingRequired }` from `GET /me`,
 * plus `status`, `can(perm)`, `refresh()` and `signOut()`.
 */
export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  const s = ctx.session;
  return {
    status: ctx.status,
    error: ctx.error,
    session: s,
    user: s?.user ?? null,
    roles: s?.roles ?? [],
    permissions: s?.permissions ?? [],
    tenant: s?.tenant ?? null,
    company: s?.company ?? null,
    portal: s?.portal ?? null,
    onboardingRequired: s?.onboardingRequired ?? false,
    can: (perm: string) => Boolean(s?.permissions.includes(perm)),
    refresh: ctx.refresh,
    signOut: ctx.signOut,
  };
}
