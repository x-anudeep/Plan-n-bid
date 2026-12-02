import { devToolsEnabled } from '../session/DevUserMenu';
import { Placeholder } from './Placeholder';

/*
 * Placeholders for Person A's screens. When A's screens land in
 * web/src/features/{auth,team,customer}, swap the imports in app/routes.tsx.
 */

export const SignUpPage = () => <Placeholder owner="A" title="Create your workspace" note="Workspace sign-up (PR #3)." />;

export const SignInPage = () => (
  <Placeholder owner="A" title="Sign in" note="Staff sign-in by email link or SSO (PR #3)." devSignIn={devToolsEnabled()} />
);

export const AcceptInvitePage = () => <Placeholder owner="A" title="Accept your invite" note="Accept invite (PR #3)." />;

export const CustomerSignUpPage = () => (
  <Placeholder owner="A" title="Customer sign-in" note="Customer sign-up with a 6-digit email code (PR #3)." devSignIn={devToolsEnabled()} />
);

export const CustomerLandingPage = () => <Placeholder owner="A" title="Your projects" note="Customer landing page (PR #3)." />;

export const TeamPage = () => <Placeholder owner="A" title="Team" note="Team page: invites, roles, deactivate (PR #5)." />;
