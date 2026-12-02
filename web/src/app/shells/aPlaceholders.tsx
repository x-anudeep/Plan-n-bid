import { Placeholder } from './Placeholder';

/*
 * Person A's screens. Routes import them from here so app/routes.tsx stays unchanged.
 * Real screens are re-exported; the rest are placeholders until their PR lands.
 */
export { default as SignUpPage } from '../../features/auth/SignUpPage';
export { default as SignInPage } from '../../features/auth/SignInPage';
export { default as AcceptInvitePage } from '../../features/auth/AcceptInvitePage';
export { default as CustomerSignUpPage } from '../../features/auth/CustomerSignUpPage';

export const CustomerLandingPage = () => <Placeholder owner="A" title="Your projects" note="Customer landing page (PR #3)." />;

export const TeamPage = () => <Placeholder owner="A" title="Team" note="Team page: invites, roles, deactivate (PR #5)." />;
