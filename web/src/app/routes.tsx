import { Link, Navigate, useSearchParams, type RouteObject } from 'react-router-dom';
import { AuthShell, PendingShell, RoleShell } from './shells/Shells';
import { Placeholder } from './shells/Placeholder';
import { FullPageStatus, RequirePermission } from './session/guards';
import { LinkResolver } from './session/LinkResolver';
import { homePathFor } from './session/redirects';
import { useSession } from './session/useSession';
import SignInPage from '../features/auth/SignInPage';
import SignUpPage from '../features/auth/SignUpPage';
import PendingPage from '../features/account/PendingPage';
import UsersPage from '../features/admin/UsersPage';
import ClientProjectsPage from '../features/client/ClientProjectsPage';
import NewClientProjectPage from '../features/client/NewClientProjectPage';
import ClientProjectPage from '../features/client/ClientProjectPage';
import ClientProposalPage from '../features/client/ClientProposalPage';
import VendorProjectsPage from '../features/vendor/VendorProjectsPage';
import VendorProjectPage from '../features/vendor/VendorProjectPage';
import ProposalEditorPage from '../features/vendor/ProposalEditorPage';
import RateCardsPage from '../features/vendor/RateCardsPage';
import BidRequestsPage from '../features/bids/BidRequestsPage';
import NewBidRequestPage from '../features/bids/NewBidRequestPage';
import BidComparePage from '../features/bids/BidComparePage';
import SupplierBidsPage from '../features/supplier/SupplierBidsPage';
import SupplierBidPage from '../features/supplier/SupplierBidPage';

/** `/` → the signed-in user's home; a new visitor goes to sign-in. */
function RootRedirect() {
  const { status, session } = useSession();
  if (status === 'loading') return <FullPageStatus>Loading…</FullPageStatus>;
  return <Navigate to={session ? homePathFor(session) : '/signin'} replace />;
}

/** Old customer portal sign-up links → client sign-up. */
function OldCustomerSignUp() {
  const [params] = useSearchParams();
  const email = params.get('email');
  return <Navigate to={`/signup?role=client${email ? `&email=${encodeURIComponent(email)}` : ''}`} replace />;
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

const soon = (title: string, phase: number) => <Placeholder title={title} phase={phase} />;

/** Routes (PLAN.md "Route map"). Exported so tests can mount them in a memory router. */
export const routes: RouteObject[] = [
  { path: '/', element: <RootRedirect /> },

  {
    element: <AuthShell />,
    children: [
      { path: '/signup', element: <SignUpPage /> },
      { path: '/signin', element: <SignInPage /> },
    ],
  },
  { path: '/customer/signup', element: <OldCustomerSignUp /> },
  { path: '/accept-invite', element: <Navigate to="/signin" replace /> },

  // Signed in, not approved yet (or suspended)
  { element: <PendingShell />, children: [{ path: '/pending', element: <PendingPage /> }] },

  // Email links (role-neutral)
  { path: '/projects/:id', element: <LinkResolver kind="project" /> },
  { path: '/bids/:id', element: <LinkResolver kind="bid" /> },

  {
    element: <RoleShell role="admin" />,
    children: [
      { path: '/admin/users', element: <UsersPage /> },
      { path: '/admin/emails', element: soon('Emails', 6) },
    ],
  },
  {
    element: <RoleShell role="client" />,
    children: [
      { path: '/client/projects', element: <ClientProjectsPage /> },
      {
        path: '/client/projects/new',
        element: <RequirePermission perm="project.submit"><NewClientProjectPage /></RequirePermission>,
      },
      { path: '/client/projects/:id', element: <ClientProjectPage /> },
      { path: '/client/proposals/:id', element: <ClientProposalPage /> },
    ],
  },
  {
    element: <RoleShell role="vendor" />,
    children: [
      { path: '/vendor/projects', element: <VendorProjectsPage /> },
      { path: '/vendor/projects/:id', element: <VendorProjectPage /> },
      { path: '/vendor/proposals/:id', element: <ProposalEditorPage /> },
      {
        path: '/vendor/rate-cards',
        element: <RequirePermission perm="ratecard.manage"><RateCardsPage /></RequirePermission>,
      },
      { path: '/vendor/bids', element: <BidRequestsPage /> },
      {
        path: '/vendor/bids/new',
        element: <RequirePermission perm="bid_request.create"><NewBidRequestPage /></RequirePermission>,
      },
      { path: '/vendor/bids/:id', element: <BidComparePage /> },
    ],
  },
  {
    element: <RoleShell role="supplier" />,
    children: [
      { path: '/supplier/bids', element: <SupplierBidsPage /> },
      { path: '/supplier/bids/:id', element: <SupplierBidPage /> },
    ],
  },

  { path: '*', element: <NotFound /> },
];
