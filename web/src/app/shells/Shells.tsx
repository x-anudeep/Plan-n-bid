import { Outlet, useNavigate } from 'react-router-dom';
import { AppLayout } from '../layout/AppLayout';
import { MinimalLayout } from '../layout/MinimalLayout';
import { UserMenu } from '../layout/UserMenu';
import { DevUserMenu, devToolsEnabled } from '../session/DevUserMenu';
import { RedirectIfSignedIn, RequireCustomer, RequireStaff } from '../session/guards';
import { useSession } from '../session/useSession';

function StaffFrame() {
  const { session, signOut } = useSession();
  const navigate = useNavigate();
  if (!session) return null;
  return (
    <AppLayout
      user={session.user}
      tenantName={session.tenant?.name}
      roles={session.roles}
      permissions={session.permissions}
      onSignOut={() => void signOut().then(() => navigate('/signin', { replace: true }))}
      devTools={devToolsEnabled() ? <DevUserMenu compact /> : undefined}
    >
      <Outlet />
    </AppLayout>
  );
}

/** Signed-in staff pages: guard + app frame with navigation. */
export function StaffShell() {
  return (
    <RequireStaff>
      <StaffFrame />
    </RequireStaff>
  );
}

function CustomerFrame() {
  const { session, signOut } = useSession();
  const navigate = useNavigate();
  if (!session) return null;
  return (
    <MinimalLayout
      width="wide"
      right={
        <>
          {devToolsEnabled() && <DevUserMenu compact />}
          <UserMenu
            name={session.user.name}
            email={session.user.email}
            subtitle={session.company?.name}
            onSignOut={() => void signOut().then(() => navigate('/customer/signup', { replace: true }))}
          />
        </>
      }
    >
      <Outlet />
    </MinimalLayout>
  );
}

/** Customer portal: guard + minimal frame. */
export function CustomerShell() {
  return (
    <RequireCustomer>
      <CustomerFrame />
    </RequireCustomer>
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
