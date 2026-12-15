import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';

// The real pages against the in-memory backend.
vi.mock('../../../lib/api', () => import('../../../lib/api.mock'));
import { listOrgInvites, listTeam, mockPersonas, mockReset, mockSignInAs } from '../../../lib/api.mock';
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';

beforeEach(() => mockReset());
const as = (email: string) => mockSignInAs(mockPersonas().find((p) => p.email === email)!.id);
function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<SessionProvider><RouterProvider router={router} /></SessionProvider>);
  return router;
}

test('team admin invites people, changes a role and edits what PMs can do', async () => {
  as('vendor@mock.test');
  open('/vendor/team');
  expect(await screen.findByRole('heading', { name: 'Team' })).toBeInTheDocument();
  expect(screen.getByText(/2 people on Vera Glass Co\./)).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Invite people' }));
  await userEvent.type(screen.getByPlaceholderText(/maria@yourcompany.com/), 'maria@team.test, not-an-email');
  expect(screen.getByText(/isn’t an email address/)).toBeInTheDocument();
  await userEvent.clear(screen.getByPlaceholderText(/maria@yourcompany.com/));
  await userEvent.type(screen.getByPlaceholderText(/maria@yourcompany.com/), 'maria@team.test');
  await userEvent.click(screen.getByRole('button', { name: 'Send 1 invite' }));
  const row = (await screen.findByRole('cell', { name: 'maria@team.test' })).closest('tr')!;
  expect(within(row).getByText('Invited')).toBeInTheDocument();
  expect((await listOrgInvites()).length).toBe(1);

  await userEvent.selectOptions(screen.getByLabelText('Role for Paul Pm'), 'purchasing');
  await waitFor(async () => expect((await listTeam()).find((m) => m.full_name === 'Paul Pm')!.org_role).toBe('purchasing'));

  await userEvent.click(screen.getByRole('button', { name: 'Edit permissions' }));
  await userEvent.click(screen.getByLabelText('PM / estimator: Send quotations'));
  await userEvent.click(screen.getByRole('button', { name: 'Save 1 change' }));
  expect(await screen.findByText(/Everyone in those roles has the new permissions/)).toBeInTheDocument();
  const quotes = screen.getByRole('cell', { name: 'Send quotations' }).closest('tr')!;
  expect(within(quotes).getByLabelText('PM / estimator: no')).toBeInTheDocument();
});

test('a PM sees the team but cannot change it; the company page is read-only for them', async () => {
  as('pm@mock.test');
  open('/vendor/team');
  expect(await screen.findByRole('heading', { name: 'Team' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Invite people' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('link', { name: 'Company page' }));
  expect(await screen.findByText(/Only your team admin can change the company page/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Why Vera Glass Co.' })).toBeInTheDocument();
});
