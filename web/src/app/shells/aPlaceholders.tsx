/*
 * Person A's screens. Routes import them from here so app/routes.tsx stays unchanged.
 * (Edited by Person A in a/auth and a/team: every placeholder is now a real screen.)
 */
export { default as SignUpPage } from '../../features/auth/SignUpPage';
export { default as SignInPage } from '../../features/auth/SignInPage';
export { default as AcceptInvitePage } from '../../features/auth/AcceptInvitePage';
export { default as CustomerSignUpPage } from '../../features/auth/CustomerSignUpPage';
export { default as CustomerLandingPage } from '../../features/customer/CustomerLandingPage';
export { default as TeamPage } from '../../features/team/TeamPage';
