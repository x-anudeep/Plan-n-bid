import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { Profile } from '../../../lib/api';

const base: Profile = { id: 'a', email: 'admin@x.com', role: 'admin', status: 'approved', permissions: [], full_name: 'Ada Admin', company_name: null, phone: null, data: {}, onboarded: true, created_at: '2026-12-01T00:00:00Z', updated_at: '' };
const pend: Profile = { ...base, id: 'v', email: 'v@x.com', role: 'vendor', status: 'pending', full_name: 'Vic Vendor', company_name: 'VV Glass', data: { project_types: ['glass'], service_area: 'PHX' } };
const api = vi.hoisted(() => ({ approveUser: vi.fn(), completeOnboarding: vi.fn() }));
vi.mock('../../../lib/api', async (orig) => {
  const real = await orig<typeof import('../../../lib/api')>();
  return { ...real, listUsers: vi.fn(async () => [base, pend]), approveUser: api.approveUser, completeOnboarding: api.completeOnboarding, getMyProfile: vi.fn(), onAuthChange: () => () => {} };
});
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { sessionFromProfile } from '../../../app/session/types';

function mount(p: Profile, path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<SessionProvider initial={sessionFromProfile(p)}><RouterProvider router={router} /></SessionProvider>);
  return router;
}

test('admin users page lists pending and approves', async () => {
  mount(base, '/admin/users');
  expect(await screen.findByText('Vic Vendor')).toBeInTheDocument();
  expect(screen.getByText(/service area: PHX/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(api.approveUser).toHaveBeenCalledWith('v'));
});

test('pending vendor sees onboarding form; validation; submit', async () => {
  const r = mount({ ...pend, onboarded: false, company_name: null, data: {} }, '/vendor/projects');
  await waitFor(() => expect(r.state.location.pathname).toBe('/pending'));
  await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
  expect(screen.getByText('Enter your company name.')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText(/^Company/), 'VV');
  await userEvent.click(screen.getByLabelText('Stairs'));
  await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
  await waitFor(() => expect(api.completeOnboarding).toHaveBeenCalled());
  expect(api.completeOnboarding.mock.calls[0][0]).toMatchObject({ full_name: 'Vic Vendor', company_name: 'VV', data: { project_types: ['stairs'] } });
});

test('approved client is kept out of admin and pending', async () => {
  const r = mount({ ...base, role: 'client', permissions: ['project.submit'] }, '/admin/users');
  await waitFor(() => expect(r.state.location.pathname).toBe('/client/projects'));
});
