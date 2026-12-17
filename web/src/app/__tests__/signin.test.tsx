import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

// The real pages against the in-memory backend (what `npm run dev:mock` runs).
vi.mock('../../lib/api', () => import('../../lib/api.mock'));
import { mockReset } from '../../lib/api.mock';
import { routes } from '../routes';
import { SessionProvider } from '../session/SessionProvider';

beforeEach(() => mockReset());
function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<SessionProvider><RouterProvider router={router} /></SessionProvider>);
  return router;
}

test('sign in with an emailed code, then land on the role home (or the email link)', async () => {
  const r = open('/projects/00000000-0000-4000-b000-000000000001');
  await waitFor(() => expect(r.state.location.pathname).toBe('/signin'));
  await userEvent.type(await screen.findByPlaceholderText('name@company.com'), 'client@mock.test');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
  await userEvent.type(await screen.findByPlaceholderText('000000'), '111111');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/wrong or has expired/);
  await userEvent.clear(screen.getByPlaceholderText('000000'));
  await userEvent.type(screen.getByPlaceholderText('000000'), '123456');
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(r.state.location.pathname).toBe('/client/projects/00000000-0000-4000-b000-000000000001'));
  expect(await screen.findByRole('heading', { name: /Glass railing, back deck/ })).toBeInTheDocument();
});

test('an unknown email is told to sign up', async () => {
  open('/signin');
  await userEvent.type(await screen.findByPlaceholderText('name@company.com'), 'nobody@x.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Sign up first/);
  expect(screen.getAllByRole('link', { name: 'Create an account' })[0]).toHaveAttribute('href', '/signup?email=nobody%40x.com');
});

test('customers sign up from an invite link only', async () => {
  open('/signup?role=client');
  expect(await screen.findByText(/Customers join from their vendor’s invite link\. Ask your vendor/)).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: /Client/ })).not.toBeInTheDocument();
});

test('sign up with a password: no email step, straight to waiting for approval', async () => {
  const r = open('/signup?role=vendor');
  await userEvent.type(await screen.findByLabelText('Your name'), 'Dana Rivera');
  await userEvent.type(screen.getByPlaceholderText('name@company.com'), 'dana@apex.test');
  await userEvent.type(screen.getByLabelText(/^Password/), 'short');
  expect(screen.getByText(/Use at least 12 characters/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText(/^Password/), '-but-now-long-enough');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await waitFor(() => expect(r.state.location.pathname).toBe('/pending'));
});
