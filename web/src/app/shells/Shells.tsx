import { Navigate, Outlet, useNavigate } from 'react-router-dom';
import type { Role } from '../../lib/api';
import { AppLayout } from '../layout/AppLayout';
import { MinimalLayout } from '../layout/MinimalLayout';
import { NAV_BY_ROLE, visibleNav } from '../layout/nav';
import { UserMenu } from '../layout/UserMenu';
import { RedirectIfSignedIn, RequireAuth, RequireNotApproved, RequireRole } from '../session/guards';
import { useSession } from '../session/useSession';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  client: 'Client',
  vendor: 'Vendor',
  supplier: 'Supplier',
};

function useSignOutTo(path: string) {
  const { signOut } = useSession();
  const navigate = useNavigate();
  return () => void signOut().then(() => navigate(path, { replace: true }));
}

function RoleFrame({ role }: { role: Role }) {
  const { session, can } = useSession();
  const onSignOut = useSignOutTo('/signin');
  if (!session) return null;
  return (
    <AppLayout
      user={session.user}
      companyName={session.profile.org?.name ?? session.profile.company_name ?? undefined}
      subtitle={ROLE_LABELS[role]}
      items={visibleNav(NAV_BY_ROLE[role], can)}
      onSignOut={onSignOut}
    >
      <Outlet />
    </AppLayout>
  );
}

/** Approved users of one role: guard + app frame with that role's navigation. */
export function RoleShell({ role }: { role: Role }) {
  return (
    <RequireRole role={role}>
      <RoleFrame role={role} />
    </RequireRole>
  );
}

/** Account pages (/account/*): any approved user, inside their own role's frame. */
function AccountFrame() {
  const { session } = useSession();
  if (!session) return null;
  if (session.profile.status !== 'approved') return <Navigate to="/pending" replace />;
  return <RoleFrame role={session.role} />;
}
export function AccountShell() {
  return (
    <RequireAuth>
      <AccountFrame />
    </RequireAuth>
  );
}

function PendingFrame() {
  const { session } = useSession();
  const onSignOut = useSignOutTo('/signin');
  if (!session) return null;
  return (
    <MinimalLayout
      width="wide"
      right={<UserMenu name={session.user.name} email={session.user.email} subtitle={ROLE_LABELS[session.role]} onSignOut={onSignOut} />}
    >
      <Outlet />
    </MinimalLayout>
  );
}

/** Signed in but not approved yet (or suspended): onboarding and the waiting page. */
export function PendingShell() {
  return (
    <RequireNotApproved>
      <PendingFrame />
    </RequireNotApproved>
  );
}

/** Pages for anyone (signed in or not), e.g. /join from a team invite. */
export function OpenShell() {
  const { session } = useSession();
  const onSignOut = useSignOutTo('/signin');
  return (
    <MinimalLayout
      width="wide"
      right={session ? <UserMenu name={session.user.name} email={session.user.email} subtitle={ROLE_LABELS[session.role]} onSignOut={onSignOut} /> : undefined}
    >
      <Outlet />
    </MinimalLayout>
  );
}

/** Auth pages: minimal frame; signed-in users are sent on to their home. */
export function AuthShell({ redirectSignedIn = true }: { redirectSignedIn?: boolean }) {
  const body = (
    <MinimalLayout width="narrow">
      <Outlet />
    </MinimalLayout>
  );
  return redirectSignedIn ? <RedirectIfSignedIn>{body}</RedirectIfSignedIn> : body;
}
