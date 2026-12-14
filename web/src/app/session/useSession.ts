import { useContext } from 'react';
import { can as canDo } from '../../lib/api';
import { SessionContext } from './SessionProvider';

/**
 * `useSession()` → `{ profile, user, role, permissions }` for the signed-in user,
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
    profile: s?.profile ?? null,
    user: s?.user ?? null,
    role: s?.role ?? null,
    permissions: s?.permissions ?? [],
    /** @deprecated old dealer screens only */
    tenant: s?.tenant ?? null,
    /** @deprecated old dealer screens only */
    company: s?.company ?? null,
    /** Hides buttons only: the database is the real guard. */
    can: (perm: string) => canDo(s?.profile ?? null, perm),
    refresh: ctx.refresh,
    signOut: ctx.signOut,
  };
}
