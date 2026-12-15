import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { AdminOrg, Profile } from '../../../lib/api';

const admin: Profile = { id: 'a', email: 'admin@x.com', role: 'admin', status: 'approved', permissions: [], full_name: 'Ada Admin', company_name: null, phone: null, data: {}, onboarded: true, created_at: '2026-12-01T00:00:00Z', updated_at: '' };
const vera: AdminOrg = { id: 'o1', name: 'Vera Glass Co.', city: 'Phoenix', created_at: '2026-12-01T00:00:00Z', members: 2, active_members: 2, admins: ['Vera Vendor'], open_invites: 0 };
const api = vi.hoisted(() => ({
  listOrgsAdmin: vi.fn(), adminCreateOrg: vi.fn(), listOrgMembers: vi.fn(), listOrgInvites: vi.fn(), inviteTeamMembers: vi.fn(),
}));
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api, getMyProfile: vi.fn(), onAuthChange: () => () => {} }));
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { sessionFromProfile } from '../../../app/session/types';

test('admin creates a company with its first admin, then invites more people into it', async () => {
  api.listOrgsAdmin.mockResolvedValue([vera]);
  api.adminCreateOrg.mockResolvedValue({ id: 'o2', name: 'Mesa Doors' });
  api.listOrgMembers.mockResolvedValue([]);
  api.listOrgInvites.mockResolvedValue([]);
  api.inviteTeamMembers.mockResolvedValue([]);
  const router = createMemoryRouter(routes, { initialEntries: ['/admin/companies'] });
  render(<SessionProvider initial={sessionFromProfile(admin)}><RouterProvider router={router} /></SessionProvider>);
  expect(await screen.findByRole('cell', { name: /Vera Glass Co\./ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'New company' }));
  const form = screen.getByRole('region', { name: 'New company' });
  await userEvent.type(within(form).getByLabelText('Company name'), 'Mesa Doors');
  await userEvent.type(within(form).getByLabelText(/First admin/), 'mia@mesa.com');
  api.listOrgsAdmin.mockResolvedValue([{ ...vera, id: 'o2', name: 'Mesa Doors', admins: [], members: 0, active_members: 0, open_invites: 1 }, vera]);
  await userEvent.click(within(form).getByRole('button', { name: 'Create and invite' }));
  await waitFor(() => expect(api.adminCreateOrg).toHaveBeenCalledWith({ name: 'Mesa Doors', city: '', ownerEmail: 'mia@mesa.com' }));
  expect(await screen.findByText(/Mesa Doors created/)).toBeInTheDocument();
  await userEvent.type(await screen.findByLabelText('Emails'), 'pm@mesa.com, buy@mesa.com');
  await userEvent.click(screen.getByRole('button', { name: 'Send invites' }));
  await waitFor(() => expect(api.inviteTeamMembers).toHaveBeenCalledWith(['pm@mesa.com', 'buy@mesa.com'], 'pm', 'o2'));
});
