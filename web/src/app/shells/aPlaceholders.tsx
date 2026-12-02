import { Placeholder } from './Placeholder';

/*
 * Person A's screens. Routes import them from here so app/routes.tsx stays unchanged.
 * (Edited in a/auth: the auth and customer placeholders now point at the real screens.)
 */
export { default as SignUpPage } from '../../features/auth/SignUpPage';
export { default as SignInPage } from '../../features/auth/SignInPage';
export { default as AcceptInvitePage } from '../../features/auth/AcceptInvitePage';
export { default as CustomerSignUpPage } from '../../features/auth/CustomerSignUpPage';
export { default as CustomerLandingPage } from '../../features/customer/CustomerLandingPage';

export const TeamPage = () => <Placeholder owner="A" title="Team" note="Team page: invites, roles, deactivate (PR #5)." />;
