import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { Profile, ProjectDetail, ProposalWithRefs, RateCard } from '../../../lib/api';
import { applyRateCard, nextVersionInput } from '../proposalMath';

const api = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getProject: vi.fn(),
  createProposal: vi.fn(),
  getProposal: vi.fn(),
  listProposals: vi.fn(),
  listRateCards: vi.fn(),
  updateDraftProposal: vi.fn(),
  sendProposal: vi.fn(),
  withdrawProposal: vi.fn(),
  saveRateCard: vi.fn(),
  listBidRequests: vi.fn(),
  listTeam: vi.fn(),
  respondToRequest: vi.fn(),
  postProjectMessage: vi.fn(),
}));
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api, getMyProfile: vi.fn(), onAuthChange: () => () => {} }));

import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { sessionFromProfile } from '../../../app/session/types';

const vendor: Profile = {
  id: 'v', email: 'v@x.com', role: 'vendor', status: 'approved', permissions: ['proposal.create', 'bid_request.create', 'ratecard.manage'],
  full_name: 'Vic', company_name: 'VV Glass', phone: null, data: {}, onboarded: true, created_at: '', updated_at: '',
};
const card: RateCard = {
  id: 'rc', vendor_id: 'v', name: 'Std', project_type: 'window', currency: 'USD', is_active: true, created_at: '', updated_at: '',
  items: [{ item: 'Double hung', unit: 'ea', price: 420 }],
};
const project: ProjectDetail = {
  id: 'p1', client_id: 'c', title: 'Kitchen windows', type: 'window', status: 'submitted', description: 'Two floors', address: '1 Elm',
  data: {}, submitted_at: '2026-12-10T00:00:00Z', created_at: '', updated_at: '',
  client: { id: 'c', full_name: 'Cara', company_name: null, email: 'c@x.com', phone: '555' }, project_documents: [], proposals: [],
};
const draft: ProposalWithRefs = {
  id: 'pr1', project_id: 'p1', vendor_id: 'v', version_number: 1, amount: null, currency: 'USD', data: { lines: [] }, valid_until: '2027-01-15',
  status: 'draft', sent_at: null, decided_at: null, created_at: '', updated_at: '',
  vendor: { id: 'v', full_name: 'Vic', company_name: 'VV Glass' }, project: { id: 'p1', title: 'Kitchen windows', type: 'window', status: 'submitted', client_id: 'c' },
};

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SessionProvider initial={sessionFromProfile(vendor)}>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listBidRequests.mockResolvedValue([]);
});

test('rate card pricing matches item names regardless of case and spacing', () => {
  const r = applyRateCard([{ description: ' double  HUNG ', quantity: 3, unit: '', unit_price: 0 }, { description: 'Other', quantity: 1, unit: 'ea', unit_price: 5 }], card);
  expect(r.matched).toBe(1);
  expect(r.lines[0]).toMatchObject({ unit: 'ea', unit_price: 420 });
  expect(r.lines[1]!.unit_price).toBe(5);
});

test('next version copies the lines (not the same array)', () => {
  const lines = [{ description: 'a', quantity: 1, unit: 'ea', unit_price: 2 }];
  const n = nextVersionInput({ project_id: 'p1', amount: 2, currency: 'USD', data: { lines, notes: 'n' }, valid_until: null });
  expect(n.data.lines).toEqual(lines);
  expect(n.data.lines).not.toBe(lines);
});

test('project page: Start a proposal creates a draft and opens it', async () => {
  api.getProject.mockResolvedValue(project);
  api.createProposal.mockResolvedValue({ ...draft });
  api.getProposal.mockResolvedValue(draft);
  api.listProposals.mockResolvedValue([draft]);
  api.listRateCards.mockResolvedValue([card]);
  const router = mount('/vendor/projects/p1');
  expect(await screen.findByText('c@x.com')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Start a proposal' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/vendor/proposals/pr1'));
  expect(api.createProposal).toHaveBeenCalledWith(expect.objectContaining({ project_id: 'p1', currency: 'USD' }));
});

test('editor: add a line, price it from the rate card, save, send', async () => {
  api.getProposal.mockResolvedValue(draft);
  api.listProposals.mockResolvedValue([draft]);
  api.listRateCards.mockResolvedValue([card]);
  api.updateDraftProposal.mockResolvedValue({});
  api.sendProposal.mockResolvedValue({});
  mount('/vendor/proposals/pr1');
  await userEvent.click(await screen.findByRole('button', { name: 'Add line' }));
  await userEvent.type(screen.getByLabelText('Item 1'), 'Double hung');
  await userEvent.clear(screen.getByLabelText('Quantity 1'));
  await userEvent.type(screen.getByLabelText('Quantity 1'), '10');
  await userEvent.selectOptions(screen.getByLabelText('Rate card'), 'rc');
  await userEvent.click(screen.getByRole('button', { name: 'Apply prices' }));
  expect(screen.getByText('Priced 1 line from Std.')).toBeInTheDocument();
  const totals = screen.getAllByText('$4,200');
  expect(totals.length).toBeGreaterThan(0);
  await userEvent.click(screen.getByRole('button', { name: 'Send to client' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Send proposal' }));
  await waitFor(() => expect(api.sendProposal).toHaveBeenCalledWith('pr1'));
  expect(api.updateDraftProposal).toHaveBeenCalledWith('pr1', expect.objectContaining({
    amount: 4200,
    data: expect.objectContaining({ lines: [{ description: 'Double hung', quantity: 10, unit: 'ea', unit_price: 420 }] }),
  }));
});

test('sent proposal is read-only and can be revised or withdrawn', async () => {
  const sent = { ...draft, status: 'sent' as const, amount: 4200, sent_at: '2026-12-11T00:00:00Z', data: { lines: [{ description: 'Double hung', quantity: 10, unit: 'ea', unit_price: 420 }] } };
  api.getProposal.mockResolvedValue(sent);
  api.listProposals.mockResolvedValue([sent]);
  api.listRateCards.mockResolvedValue([]);
  api.withdrawProposal.mockResolvedValue({});
  api.createProposal.mockResolvedValue({ ...draft, id: 'pr2', version_number: 2 });
  const router = mount('/vendor/proposals/pr1');
  expect(await screen.findByText('Double hung')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Add line' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Withdraw' }));
  await waitFor(() => expect(api.withdrawProposal).toHaveBeenCalledWith('pr1'));
  await userEvent.click(screen.getByRole('button', { name: 'Revise (new version)' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/vendor/proposals/pr2'));
  expect(api.createProposal).toHaveBeenCalledWith(expect.objectContaining({ project_id: 'p1', amount: 4200 }));
});

test('rate cards: needs a name and an item; saves cleaned items', async () => {
  api.listRateCards.mockResolvedValue([]);
  api.saveRateCard.mockImplementation(async (c) => ({ ...card, ...c, id: 'new' }));
  mount('/vendor/rate-cards');
  await userEvent.click(await screen.findByRole('button', { name: 'New rate card' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save rate card' }));
  expect(screen.getByText('Give the card a name.')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Name'), 'Glass 2027');
  await userEvent.type(screen.getByLabelText('Item 1'), ' IGU 36x48 ');
  await userEvent.clear(screen.getByLabelText('Price 1'));
  await userEvent.type(screen.getByLabelText('Price 1'), '310');
  await userEvent.click(screen.getByRole('button', { name: 'Save rate card' }));
  await waitFor(() => expect(api.saveRateCard).toHaveBeenCalledWith(expect.objectContaining({ name: 'Glass 2027', items: [{ item: 'IGU 36x48', unit: 'ea', price: 310 }] })));
});

test('request panel: take it on with a teammate as estimator, or decline with a reason', async () => {
  const assigner = { ...vendor, permissions: [...vendor.permissions, 'project.assign'], org_id: 'o1', org_role: 'admin' as const };
  api.getProject.mockResolvedValue({ ...project, project_vendors: [], project_messages: [] });
  api.listTeam.mockResolvedValue([
    { id: 'v', email: 'v@x.com', full_name: 'Vic', org_role: 'admin', status: 'approved', permissions: [], last_sign_in_at: null, created_at: '' },
    { id: 'e1', email: 'e@x.com', full_name: 'Chris K.', org_role: 'pm', status: 'approved', permissions: [], last_sign_in_at: null, created_at: '' },
  ]);
  api.respondToRequest.mockResolvedValue({});
  const router = createMemoryRouter(routes, { initialEntries: ['/vendor/projects/p1'] });
  render(
    <SessionProvider initial={sessionFromProfile(assigner)}>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  const panel = await screen.findByRole('region', { name: 'Customer request' });
  expect(within(panel).getByText('Needs a decision')).toBeInTheDocument();
  await userEvent.click(within(panel).getByRole('button', { name: 'Decline' }));
  const decline = within(panel).getByRole('button', { name: 'Decline request' });
  expect(decline).toBeDisabled();
  await userEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
  await userEvent.click(within(panel).getByRole('button', { name: 'Take it on' }));
  await userEvent.selectOptions(await within(panel).findByLabelText('Estimator'), 'e1');
  await userEvent.click(within(panel).getByRole('button', { name: 'Take it on' }));
  await waitFor(() => expect(api.respondToRequest).toHaveBeenCalledWith('p1', { accept: true, estimatorId: 'e1', expectedBy: null }));
});
