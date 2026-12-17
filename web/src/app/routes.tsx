import { Link, Navigate, useSearchParams, type RouteObject } from 'react-router-dom';
import { AccountShell, AuthShell, OpenShell, PendingShell, RoleShell } from './shells/Shells';
import { FullPageStatus, RequirePermission } from './session/guards';
import { LinkResolver } from './session/LinkResolver';
import { homePathFor } from './session/redirects';
import { useSession } from './session/useSession';
import SignInPage from '../features/auth/SignInPage';
import SignUpPage from '../features/auth/SignUpPage';
import PendingPage from '../features/account/PendingPage';
import PasswordPage from '../features/account/PasswordPage';
import ResetPasswordPage from '../features/auth/ResetPasswordPage';
import UsersPage from '../features/admin/UsersPage';
import EmailsPage from '../features/admin/EmailsPage';
import CompaniesPage from '../features/admin/CompaniesPage';
import ClientProjectsPage from '../features/client/ClientProjectsPage';
import NewClientProjectPage from '../features/client/NewClientProjectPage';
import ClientProjectPage from '../features/client/ClientProjectPage';
import ClientProposalPage from '../features/client/ClientProposalPage';
import VendorProjectsPage from '../features/vendor/VendorProjectsPage';
import VendorProjectPage from '../features/vendor/VendorProjectPage';
import ProposalEditorPage from '../features/vendor/ProposalEditorPage';
import TakeoffPage from '../features/vendor/TakeoffPage';
import EstimatePage from '../features/vendor/EstimatePage';
import RateCardsPage from '../features/vendor/RateCardsPage';
import CustomersPage from '../features/vendor/CustomersPage';
import CustomerInvitePage from '../features/client/CustomerInvitePage';
import BidRequestsPage from '../features/bids/BidRequestsPage';
import NewBidRequestPage from '../features/bids/NewBidRequestPage';
import BidComparePage from '../features/bids/BidComparePage';
import SupplierBidsPage from '../features/supplier/SupplierBidsPage';
import SupplierBidPage from '../features/supplier/SupplierBidPage';
import TeamPage from '../features/team/TeamPage';
import CompanyPage from '../features/team/CompanyPage';
import JoinPage from '../features/team/JoinPage';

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
  // Forgot-password email link: signed in by the link itself, so no redirect for signed-in users.
  { element: <AuthShell redirectSignedIn={false} />, children: [{ path: '/reset-password', element: <ResetPasswordPage /> }] },
  { path: '/customer/signup', element: <OldCustomerSignUp /> },
  { path: '/accept-invite', element: <Navigate to="/join" replace /> },
  // Team invite links: signed out → sign up / sign in; signed in → join
  { element: <OpenShell />, children: [{ path: '/join', element: <JoinPage /> }] },
  // Customer invite links (signed out → sign up as a customer; signed in → accept)
  { element: <OpenShell />, children: [{ path: '/customer-invite/:id', element: <CustomerInvitePage /> }] },

  // Signed in, not approved yet (or suspended)
  { element: <PendingShell />, children: [{ path: '/pending', element: <PendingPage /> }] },

  // Any approved user, in their own role's frame
  { element: <AccountShell />, children: [{ path: '/account/password', element: <PasswordPage /> }] },

  // Email links (role-neutral)
  { path: '/projects/:id', element: <LinkResolver kind="project" /> },
  { path: '/bids/:id', element: <LinkResolver kind="bid" /> },

  {
    element: <RoleShell role="admin" />,
    children: [
      { path: '/admin/users', element: <UsersPage /> },
      { path: '/admin/emails', element: <EmailsPage /> },
      { path: '/admin/companies', element: <CompaniesPage /> },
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
      { path: '/vendor/projects/:id/takeoff', element: <TakeoffPage /> },
      { path: '/vendor/projects/:id/estimate', element: <EstimatePage /> },
      { path: '/vendor/customers', element: <CustomersPage /> },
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
      { path: '/vendor/team', element: <TeamPage /> },
      { path: '/vendor/company', element: <CompanyPage /> },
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
