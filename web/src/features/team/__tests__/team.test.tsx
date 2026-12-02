import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { configureApiClient } from '../../../app/api/client';
import { setDevUserId } from '../../../app/mock/devUser';
import { setMockLatency } from '../../../app/mock/mockServer';
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { resetTeamMock } from '../mock';

const ADMIN = '00000000-0000-4000-b000-000000000001';
const EVAN = '00000000-0000-4000-b000-000000000004';

function renderTeam(as = ADMIN) {
  setDevUserId(as);
  const router = createMemoryRouter(routes, { initialEntries: ['/team'] });
  render(
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}
const row = (text: string) => within(screen.getByRole('table', { name: 'People' })).getByText(text).closest('tr')!;

beforeEach(() => {
  configureApiClient({ mock: true, onUnauthorized: vi.fn() });
  setMockLatency(0);
  resetTeamMock();
});

describe('Team page', () => {
  it('lists people with role, status and filters with counts', async () => {
    renderTeam();
    expect(await screen.findByRole('heading', { name: 'Team' })).toBeInTheDocument();
    expect(screen.getByText('Priya PM')).toBeInTheDocument();
    expect(within(row('Priya PM')).getByRole('button', { name: /Roles for Priya PM: Project manager \+ Estimator/ })).toBeInTheDocument();
    // Other tenants' people never show.
    expect(screen.queryByText('Olga Other')).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Deactivated/ }));
    expect(screen.getByText('Dana Departed')).toBeInTheDocument();
    expect(screen.queryByText('Priya PM')).not.toBeInTheDocument();
  });

  it('invites people with several roles; they show as Invited; resend and cancel', async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(await screen.findByRole('button', { name: 'Invite people' }));
    const panel = screen.getByRole('form', { name: 'Invite people' });
    await user.type(within(panel).getByRole('textbox', { name: /Emails/ }), 'ana.s@usstair.test, tom@gmail.com');
    expect(within(panel).getByText(/tom@gmail.com isn’t a usstair.test address, so it will sign in with an email link/)).toBeInTheDocument();
    await user.click(within(panel).getByRole('checkbox', { name: 'Estimator' }));
    await user.click(within(panel).getByRole('button', { name: 'Send 2 invites' }));

    expect(await screen.findByText(/Sent 2 invites as Project manager \+ Estimator/)).toBeInTheDocument();
    expect(within(row('ana.s')).getByText('Invited')).toBeInTheDocument();

    await user.click(within(row('ana.s')).getByRole('button', { name: 'Resend' }));
    expect(await screen.findByText('Invite resent to ana.s@usstair.test.')).toBeInTheDocument();
    await user.click(within(row('ana.s')).getByRole('button', { name: 'Cancel invite' }));
    expect(await screen.findByText('Invite to ana.s@usstair.test cancelled.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('ana.s')).not.toBeInTheDocument());
  });

  it('deactivate asks first, then signs them out', async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(within((await screen.findByRole('table', { name: 'People' }), row('Evan Estimator'))).getByRole('button', { name: 'Deactivate' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Deactivate Evan Estimator? They’re signed out everywhere right away.');
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Evan Estimator is deactivated and signed out everywhere.')).toBeInTheDocument();
    expect(within(row('Evan Estimator')).getByRole('button', { name: 'Reactivate' })).toBeInTheDocument();
  });

  it('the last active admin (me) cannot be deactivated or lose the admin role', async () => {
    const user = userEvent.setup();
    renderTeam();
    const me = (await screen.findByRole('table', { name: 'People' }), row('Alex Admin'));
    expect(within(me).queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
    await user.click(within(me).getByRole('button', { name: /Roles for Alex Admin/ }));
    expect(within(me).getByRole('checkbox', { name: /Admin/ })).toBeDisabled();
  });

  it('change roles', async () => {
    const user = userEvent.setup();
    renderTeam();
    const evan = (await screen.findByRole('table', { name: 'People' }), row('Evan Estimator'));
    await user.click(within(evan).getByRole('button', { name: /Roles for Evan Estimator/ }));
    await user.click(within(evan).getByRole('checkbox', { name: 'Purchasing' }));
    await user.click(within(evan).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Evan Estimator is now Estimator + Purchasing.')).toBeInTheDocument();
  });

  it('edit permissions shows a review with the people affected, then saves', async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(await screen.findByRole('button', { name: 'Edit permissions' }));
    expect(screen.getByRole('checkbox', { name: 'Send quotations for Admin' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Invite people, change roles for Project manager' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'See prices and margins for Estimator' }));
    const review = screen.getByLabelText('Changes to review');
    expect(review).toHaveTextContent('Review 1 change before saving');
    expect(review).toHaveTextContent('Remove Estimator: see prices and margins');
    expect(review).toHaveTextContent('Affects Priya PM, Evan Estimator, Erin Estimator');
    await user.click(screen.getByRole('button', { name: 'Save 1 change' }));
    expect(await screen.findByText(/Saved 1 permission change/)).toBeInTheDocument();
    expect(screen.getByText('Changed from the defaults.')).toBeInTheDocument();
  });

  it('email link setting toggles', async () => {
    const user = userEvent.setup();
    renderTeam();
    const toggle = await screen.findByRole('checkbox', { name: 'Email link for others' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(await screen.findByText('Email links are off. Only company accounts can sign in.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Email link for others' })).not.toBeChecked();
  });

  it('is hidden from people without team.manage', async () => {
    const router = renderTeam(EVAN);
    await waitFor(() => expect(router.state.location.pathname).toBe('/my-projects'));
    expect(screen.queryByRole('link', { name: 'Team' })).not.toBeInTheDocument();
  });
});
