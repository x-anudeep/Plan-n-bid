import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

// Real pages against the in-memory backend; requestPasswordReset is spied on.
vi.mock('../../lib/api', async () => {
  const m = await import('../../lib/api.mock');
  return { ...m, requestPasswordReset: vi.fn(m.requestPasswordReset) };
});
import * as api from '../../lib/api';
import { MOCK_PASSWORD, mockReset, mockSignInAs, mockPersonas, signIn as mockSignIn } from '../../lib/api.mock';
import { routes } from '../routes';
import { SessionProvider } from '../session/SessionProvider';

beforeEach(() => {
  mockReset();
  vi.mocked(api.requestPasswordReset).mockClear();
  window.history.replaceState(null, '', '/');
});
function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<SessionProvider><RouterProvider router={router} /></SessionProvider>);
  return router;
}
const signInAs = (email: string) => mockSignInAs(mockPersonas().find((p) => p.email === email)!.id);
const field = (name: RegExp | string) => screen.getByLabelText(name);

test('Email code is the default tab; the Password tab signs in with email + password', async () => {
  const r = open('/signin');
  expect(await screen.findByRole('tab', { name: 'Email code' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByLabelText('Password')).toBeNull();

  await userEvent.click(screen.getByRole('tab', { name: 'Password' }));
  expect(r.state.location.search).toBe('?method=password');
  await userEvent.type(field(/^Email/), 'client@mock.test');
  await userEvent.type(field('Password'), 'not-the-password');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Wrong email or password/);

  await userEvent.clear(field('Password'));
  await userEvent.type(field('Password'), MOCK_PASSWORD);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(r.state.location.pathname).toBe('/client/projects'));
});

test('Forgot password? checks the email, then sends a reset link', async () => {
  open('/signin?method=password');
  await userEvent.click(await screen.findByRole('button', { name: 'Forgot password?' }));
  expect(screen.getByText('Enter an email like you@company.com.')).toBeInTheDocument();
  expect(api.requestPasswordReset).not.toHaveBeenCalled();

  await userEvent.type(field(/^Email/), 'Vendor@Mock.test');
  await userEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
  expect(await screen.findByRole('status')).toHaveTextContent(/If vendor@mock.test has an account, we've emailed a link/);
  expect(api.requestPasswordReset).toHaveBeenCalledWith('vendor@mock.test');
});

test('signed-in users set a password from the user menu (12+ characters, must match)', async () => {
  signInAs('vendor@mock.test');
  const r = open('/vendor/projects');
  await userEvent.click(await screen.findByRole('button', { name: /Vera Vendor/ }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Set / change password' }));
  await waitFor(() => expect(r.state.location.pathname).toBe('/account/password'));
  expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument(); // inside the vendor frame

  const save = () => userEvent.click(screen.getByRole('button', { name: 'Save password' }));
  await userEvent.type(field(/^New password/), 'short');
  await save();
  expect(screen.getByRole('alert')).toHaveTextContent('Use at least 12 characters.');
  await userEvent.clear(field(/^New password/));
  await userEvent.type(field(/^New password/), 'a long new password');
  await userEvent.type(field('Repeat new password'), 'a long new passw0rd');
  await save();
  expect(screen.getByRole('alert')).toHaveTextContent("The two passwords don't match.");
  await userEvent.clear(field('Repeat new password'));
  await userEvent.type(field('Repeat new password'), 'a long new password');
  await save();
  expect(await screen.findByRole('status')).toHaveTextContent('Password saved');
  expect(field(/^New password/)).toHaveValue('');
  await expect(mockSignIn('vendor@mock.test', 'a long new password')).resolves.toBeTruthy();
});

test('/account/password needs a signed-in, approved user', async () => {
  const r = open('/account/password');
  await waitFor(() => expect(r.state.location.pathname).toBe('/signin'));
  expect(r.state.location.search).toBe('?next=%2Faccount%2Fpassword');
});

test('pending users are kept on /pending', async () => {
  signInAs('newvendor@mock.test');
  const r = open('/account/password');
  await waitFor(() => expect(r.state.location.pathname).toBe('/pending'));
});

test('reset link: expired or signed out shows "Link expired"; a valid link sets the password', async () => {
  window.history.replaceState(null, '', '/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  signInAs('client@mock.test');
  const { unmount } = render(<SessionProvider><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/reset-password'] })} /></SessionProvider>);
  expect(await screen.findByRole('heading', { name: 'Link expired' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ask for a new link' })).toHaveAttribute('href', '/signin?method=password');
  unmount();
  window.history.replaceState(null, '', '/reset-password');

  mockSignInAs(null);
  const r1 = open('/reset-password');
  expect(await screen.findByRole('heading', { name: 'Link expired' })).toBeInTheDocument();
  expect(r1.state.location.pathname).toBe('/reset-password');
  document.body.innerHTML = '';

  signInAs('client@mock.test'); // what Supabase does when the link is valid
  open('/reset-password');
  expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();
  await userEvent.type(field(/^New password/), 'brand new password');
  await userEvent.type(field('Repeat new password'), 'brand new password');
  await userEvent.click(screen.getByRole('button', { name: 'Save password' }));
  expect(await screen.findByRole('heading', { name: 'Password saved' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/client/projects');
});
