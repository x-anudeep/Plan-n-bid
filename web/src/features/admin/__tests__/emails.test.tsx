import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { EmailOutboxRow, Profile } from '../../../lib/api';

const admin: Profile = { id: 'a', email: 'admin@x.com', role: 'admin', status: 'approved', permissions: [], full_name: 'Ada Admin', company_name: null, phone: null, data: {}, onboarded: true, created_at: '2026-12-01T00:00:00Z', updated_at: '' };
const row = (id: number, status: EmailOutboxRow['status'], extra: Partial<EmailOutboxRow> = {}): EmailOutboxRow => ({
  id, to_email: `u${id}@x.com`, template: 'account_approved', payload: {}, status, attempts: 1, last_error: null, created_at: '2026-12-14T10:00:00Z', sent_at: null, ...extra,
});
const api = vi.hoisted(() => ({ list: vi.fn(), retry: vi.fn(async () => 1), send: vi.fn(async () => ({ claimed: 1, sent: 1 })) }));
vi.mock('../../../lib/api', async (orig) => {
  const real = await orig<typeof import('../../../lib/api')>();
  return { ...real, listEmailOutbox: api.list, retryFailedEmails: api.retry, sendQueuedEmails: api.send, getMyProfile: vi.fn(), onAuthChange: () => () => {} };
});
import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { sessionFromProfile } from '../../../app/session/types';

function mount(p: Profile) {
  const router = createMemoryRouter(routes, { initialEntries: ['/admin/emails'] });
  render(<SessionProvider initial={sessionFromProfile(p)}><RouterProvider router={router} /></SessionProvider>);
  return router;
}

test('admin sees the outbox, filters by status, and retries failed emails', async () => {
  api.list.mockResolvedValueOnce([
    row(1, 'failed', { template: 'bid_awarded', attempts: 5, last_error: 'resend 403: testing domain' }),
    row(2, 'sent', { sent_at: '2026-12-14T10:01:00Z' }),
    row(3, 'pending'),
  ]).mockResolvedValue([row(1, 'sent'), row(2, 'sent'), row(3, 'sent')]);
  mount(admin);
  const table = await screen.findByRole('table', { name: 'Emails' });
  expect(within(table).getAllByRole('row')).toHaveLength(4);
  expect(screen.getByText('Bid selected')).toBeInTheDocument();
  expect(screen.getByText('resend 403: testing domain')).toBeInTheDocument();
  expect(screen.getByText(/Resend is still in test mode/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: /^Failed/ }));
  expect(within(screen.getByRole('table', { name: 'Emails' })).getAllByRole('row')).toHaveLength(2);

  await userEvent.click(screen.getByRole('button', { name: 'Retry failed (1)' }));
  await waitFor(() => expect(api.send).toHaveBeenCalled());
  expect(api.retry).toHaveBeenCalled();
  expect(api.retry.mock.invocationCallOrder[0]).toBeLessThan(api.send.mock.invocationCallOrder[0]);
  expect(await screen.findByText(/1 email put back in the queue · 1 of 1 sent now/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry failed (0)' })).toBeDisabled();
});

test('non-admins cannot open the email page', async () => {
  const r = mount({ ...admin, role: 'vendor', permissions: ['proposal.create'] });
  await waitFor(() => expect(r.state.location.pathname).toBe('/vendor/projects'));
});
