import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Role } from '../../lib/api';
import { useSession } from './useSession';
import { homePathFor, postLoginPath } from './redirects';

export function FullPageStatus({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="muted" style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
      {children}
    </div>
  );
}

function SessionError() {
  const { error, refresh } = useSession();
  return (
    <FullPageStatus>
      <div style={{ textAlign: 'center' }}>
        <p className="error-text">{error ?? 'Could not load your session.'}</p>
        <button type="button" className="btn" onClick={() => void refresh()}>
          Try again
        </button>
      </div>
    </FullPageStatus>
  );
}

function useNextParam() {
  const loc = useLocation();
  return encodeURIComponent(loc.pathname + loc.search);
}

/** Any signed-in user. Signed out → /signin?next=…. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, session } = useSession();
  const next = useNextParam();
  if (status === 'loading') return <FullPageStatus>Loading…</FullPageStatus>;
  if (status === 'error') return <SessionError />;
  if (!session) return <Navigate to={`/signin?next=${next}`} replace />;
  return <>{children}</>;
}

/** Approved users with this role. Pending or suspended → /pending; another role → their home. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { session } = useSession();
  return (
    <RequireAuth>
      {session && session.profile.status !== 'approved' ? (
        <Navigate to="/pending" replace />
      ) : session && session.role !== role ? (
        <Navigate to={homePathFor(session)} replace />
      ) : (
        children
      )}
    </RequireAuth>
  );
}

/** /pending: signed-in users who are not approved yet (or suspended). Approved users go home. */
export function RequireNotApproved({ children }: { children: ReactNode }) {
  const { session } = useSession();
  return (
    <RequireAuth>{session && session.profile.status === 'approved' ? <Navigate to={homePathFor(session)} replace /> : children}</RequireAuth>
  );
}

type PermProps = {
  perm: string;
  children: ReactNode;
  /**
   * What to show without the permission. Default: redirect to the user's home
   * (or a "no access" message if that is where they already are).
   * Pass `null` to hide the content in place (e.g. a button).
   */
  fallback?: ReactNode;
};

/** Shows `children` only if the signed-in user holds `perm` (admins hold all). The database is the real guard. */
export function RequirePermission({ perm, children, fallback }: PermProps) {
  const { status, session, can } = useSession();
  const loc = useLocation();
  if (can(perm)) return <>{children}</>;
  if (fallback !== undefined) return <>{fallback}</>;
  if (status === 'loading') return <FullPageStatus>Loading…</FullPageStatus>;
  if (!session) return <Navigate to={`/signin?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  const home = homePathFor(session);
  if (home !== loc.pathname) return <Navigate to={home} replace />;
  return (
    <FullPageStatus>
      <p>You don&apos;t have access to this page. Ask an admin for the permission.</p>
    </FullPageStatus>
  );
}

/** Auth pages (/signin, /signup): a signed-in user goes to `?next=` (if it fits their role) or their home. */
export function RedirectIfSignedIn({ children }: { children: ReactNode }) {
  const { status, session } = useSession();
  const loc = useLocation();
  if (status === 'loading') return <FullPageStatus>Loading…</FullPageStatus>;
  if (session) {
    const next = new URLSearchParams(loc.search).get('next');
    return <Navigate to={postLoginPath(session, next)} replace />;
  }
  return <>{children}</>;
}
