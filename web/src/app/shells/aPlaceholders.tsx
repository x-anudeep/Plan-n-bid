import { devToolsEnabled } from '../session/DevUserMenu';
import { Placeholder } from './Placeholder';

/*
 * Person A's screens. Routes import them from here so app/routes.tsx stays unchanged.
 * Real screens are re-exported; the rest are placeholders until their PR lands.
 */
export { default as SignUpPage } from '../../features/auth/SignUpPage';
export { default as SignInPage } from '../../features/auth/SignInPage';
export { default as AcceptInvitePage } from '../../features/auth/AcceptInvitePage';

export const CustomerSignUpPage = () => (
  <Placeholder owner="A" title="Customer sign-in" note="Customer sign-up with a 6-digit email code (PR #3)." devSignIn={devToolsEnabled()} />
);

export const CustomerLandingPage = () => <Placeholder owner="A" title="Your projects" note="Customer landing page (PR #3)." />;

export const TeamPage = () => <Placeholder owner="A" title="Team" note="Team page: invites, roles, deactivate (PR #5)." />;
