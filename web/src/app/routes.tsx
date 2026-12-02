import { Link, Navigate, type RouteObject } from 'react-router-dom';
import { AuthShell, CustomerShell, StaffShell } from './shells/Shells';
import {
  AcceptInvitePage,
  CustomerLandingPage,
  CustomerSignUpPage,
  SignInPage,
  SignUpPage,
  TeamPage,
} from './shells/aPlaceholders';
import { FullPageStatus, RequirePermission } from './session/guards';
import { homePathFor } from './session/redirects';
import { useSession } from './session/useSession';
import HomePage from '../features/projects/HomePage';
import ProjectsPage from '../features/projects/ProjectsPage';
import MyProjectsPage from '../features/projects/MyProjectsPage';
import NewProjectPage from '../features/projects/NewProjectPage';
import OnboardingPage from '../features/onboarding/OnboardingPage';

/** `/` → the signed-in user's home (README §5.4); a new visitor gets "Get started" (sign-up → setup questions). */
function RootRedirect() {
  const { status, session } = useSession();
  if (status === 'loading') return <FullPageStatus>Loading…</FullPageStatus>;
  return <Navigate to={session ? homePathFor(session) : '/signup'} replace />;
}

function NotFound() {
  return (
    <FullPageStatus>
      <div style={{ textAlign: 'center' }}>
        <h1 className="disp" style={{ fontSize: 40 }}>
          Page not found
        </h1>
        <p>
          <Link to="/">Go to your home page</Link>
        </p>
      </div>
    </FullPageStatus>
  );
}

/** Routes from README §5.4. Exported so tests can mount them in a memory router. */
export const routes: RouteObject[] = [
  { path: '/', element: <RootRedirect /> },

  // Auth pages (Person A): minimal layout, signed-in users are sent on.
  {
    element: <AuthShell />,
    children: [
      { path: '/signup', element: <SignUpPage /> },
      { path: '/signin', element: <SignInPage /> },
      { path: '/customer/signup', element: <CustomerSignUpPage /> },
    ],
  },
  // Accepting an invite works even if someone else is signed in on this browser.
  { element: <AuthShell redirectSignedIn={false} />, children: [{ path: '/accept-invite', element: <AcceptInvitePage /> }] },

  // Customer portal
  { element: <CustomerShell />, children: [{ path: '/customer', element: <CustomerLandingPage /> }] },

  // Staff app
  {
    element: <StaffShell />,
    children: [
      {
        path: '/onboarding',
        element: (
          <RequirePermission perm="team.manage">
            <OnboardingPage />
          </RequirePermission>
        ),
      },
      { path: '/home', element: <HomePage /> },
      { path: '/projects', element: <ProjectsPage /> },
      {
        path: '/projects/new',
        element: (
          <RequirePermission perm="projects.manage">
            <NewProjectPage />
          </RequirePermission>
        ),
      },
      { path: '/my-projects', element: <MyProjectsPage /> },
      {
        path: '/team',
        element: (
          <RequirePermission perm="team.manage">
            <TeamPage />
          </RequirePermission>
        ),
      },
    ],
  },

  { path: '*', element: <NotFound /> },
];
