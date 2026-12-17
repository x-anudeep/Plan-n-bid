import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

const api = vi.hoisted(() => ({ getCustomerInviteInfo: vi.fn() }));
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api, getMyProfile: vi.fn(), onAuthChange: () => () => {} }));

import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';

function mount(path: string) {
  render(
    <SessionProvider initial={null}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </SessionProvider>,
  );
}

test('invite link, signed out: create a customer account with the invite', async () => {
  api.getCustomerInviteInfo.mockResolvedValue({ org_name: 'Vera Glass', org_city: 'Phoenix', from_name: 'Vic', email: 'dana@x.com', name: 'Dana', message: 'Send the set', state: 'open' });
  mount('/customer-invite/i1');
  expect(await screen.findByRole('heading', { name: 'Vera Glass would like to quote your project.' })).toBeInTheDocument();
  expect(screen.getByText('“Send the set”')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Create my account' })).toHaveAttribute('href', '/signup?invite=i1&email=dana%40x.com');
});

test('invite sign-up: customer role, no role picker', async () => {
  api.getCustomerInviteInfo.mockResolvedValue({ org_name: 'Vera Glass', org_city: null, from_name: 'Vic', email: 'dana@x.com', name: null, message: null, state: 'open' });
  mount('/signup?invite=i1&email=dana%40x.com');
  expect(await screen.findByRole('heading', { name: 'Vera Glass invited you' })).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
});

test('a withdrawn invite says so', async () => {
  api.getCustomerInviteInfo.mockResolvedValue({ org_name: 'Vera Glass', org_city: null, from_name: 'Vic', email: 'dana@x.com', name: null, message: null, state: 'withdrawn' });
  mount('/customer-invite/i1');
  expect(await screen.findByText(/was withdrawn/)).toBeInTheDocument();
});
