import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import { ApiError, type Profile, type ProjectDetail, type ProposalWithRefs, type RateCard, type TakeoffLine } from '../../../lib/api';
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
  listTakeoff: vi.fn(),
  addTakeoffLine: vi.fn(),
  updateTakeoffLine: vi.fn(),
  deleteTakeoffLine: vi.fn(),
  importTakeoff: vi.fn(),
  extractPlan: vi.fn(),
  getEstimate: vi.fn(),
  saveEstimate: vi.fn(),
  draftProposalText: vi.fn(),
  inviteCustomer: vi.fn(),
  listCustomers: vi.fn(),
  listCustomerInvites: vi.fn(),
  resendCustomerInvite: vi.fn(),
  revokeCustomerInvite: vi.fn(),
}));
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api, getMyProfile: vi.fn(), onAuthChange: () => () => {} }));

import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { sessionFromProfile } from '../../../app/session/types';

const vendor: Profile = {
  id: 'v', email: 'v@x.com', role: 'vendor', status: 'approved', permissions: ['proposal.create', 'bid_request.create', 'ratecard.manage', 'estimate.manage', 'prices.view'],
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
  api.getProject.mockResolvedValue(project);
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

const tline = (id: string, status: TakeoffLine['status'], quantity = 10): TakeoffLine => ({
  id, project_id: 'p1', org_id: 'o', position: 1, tag: id.toUpperCase(), category: 'window', description: `Window ${id}`, quantity, unit: 'ea',
  width_in: 48, height_in: 72, location: null, note: status === 'review' ? 'Check the quantity.' : null, source: 'ai', document_id: 'd1', status, included: true,
  created_by: 'v', created_at: '', updated_at: '',
});
const readDoc = {
  id: 'd1', project_id: 'p1', uploaded_by: 'c', kind: 'required' as const, name: 'plans.pdf', storage_path: 'p1/plans.pdf', mime_type: 'application/pdf', size_bytes: 1,
  extraction_status: 'done' as const, extraction_error: null, created_at: '',
  extracted_data: { project_type: 'window' as const, notes: ['Type C missing'], items: [] as never[] },
};

test('takeoff: add what the AI read, check items; AI not switched on yet is explained', async () => {
  const doc = { ...readDoc, extracted_data: { ...readDoc.extracted_data, items: [{}, {}] as never[] } };
  const other = { ...readDoc, id: 'd2', name: 'addendum.pdf', extraction_status: 'none' as const, extracted_data: null };
  api.getProject.mockResolvedValue({ ...project, project_documents: [doc, other] });
  api.listTakeoff.mockResolvedValueOnce([]).mockResolvedValue([tline('a', 'ai'), tline('b', 'review')]);
  api.importTakeoff.mockResolvedValue(2);
  api.updateTakeoffLine.mockResolvedValue(tline('a', 'ok'));
  api.extractPlan.mockRejectedValue(new ApiError("AI plan reading isn't switched on yet. Add the items by hand for now.", 'function'));
  mount('/vendor/projects/p1/takeoff');
  expect(await screen.findByText(/Type C missing/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Add 2 items to takeoff' }));
  expect(api.importTakeoff).toHaveBeenCalledWith('d1', false);
  expect(await screen.findByRole('heading', { name: '2 of 2 items need you.' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Mark Window a checked' }));
  expect(api.updateTakeoffLine).toHaveBeenCalledWith('a', { status: 'ok' });
  await userEvent.click(screen.getByRole('button', { name: 'Read with AI' }));
  expect(await screen.findByText(/isn't switched on yet/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Estimate →' })).toHaveAttribute('href', '/vendor/projects/p1/estimate');
});

test('estimate: standard costs, margin, then the quotation is filled in from it', async () => {
  api.getProject.mockResolvedValue({ ...project, project_documents: [readDoc] });
  api.listTakeoff.mockResolvedValue([tline('a', 'ok', 10)]);
  api.getEstimate.mockResolvedValue({ estimate: null, components: [] });
  api.listRateCards.mockResolvedValue([{ ...card, items: [{ item: 'Window a', unit: 'ea', price: 100 }] }]);
  api.saveEstimate.mockResolvedValue({});
  api.createProposal.mockResolvedValue({ ...draft, id: 'pr9' });
  api.getProposal.mockResolvedValue(draft);
  api.listProposals.mockResolvedValue([draft]);
  const router = mount('/vendor/projects/p1/estimate');
  await userEvent.click(await screen.findByRole('button', { name: /Add unit \+ install/ }));
  // 10 × $100 material + 10 h × $85 labor = $1,850 direct; × 1.12 / 0.82, rounded per unit like the quotation
  expect(screen.getByRole('heading', { name: /Estimate: \$2,526\.80/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '20%' }));
  expect(screen.getByRole('heading', { name: /Estimate: \$2,590\./ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Make quotation' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Make quotation' }));
  await waitFor(() => expect(api.createProposal).toHaveBeenCalled());
  expect(api.saveEstimate).toHaveBeenCalledWith('p1', { overhead_pct: 12, margin_pct: 20, labor_rate: 85 }, [
    expect.objectContaining({ line_id: 'a', kind: 'material', unit_cost: 100 }),
    expect.objectContaining({ line_id: 'a', kind: 'labor', unit_cost: 85 }),
  ]);
  expect(api.createProposal.mock.calls[0]![0]).toMatchObject({ project_id: 'p1', amount: 2590, data: { lines: [{ description: 'A · Window a', quantity: 10, unit: 'ea', unit_price: 259 }] } });
  await waitFor(() => expect(router.state.location.pathname).toBe('/vendor/proposals/pr9'));
});

test('quotation letter: Write with AI fills the letter and reasons; the preview shows them with the company page', async () => {
  const org = { id: 'o', name: 'VV Glass', city: 'Phoenix', profile: { about: 'We glaze.' } };
  const withOrg = { ...draft, org, data: { lines: [{ description: 'Double hung', quantity: 10, unit: 'ea', unit_price: 420 }] }, amount: 4200 };
  api.getProposal.mockResolvedValue(withOrg);
  api.listProposals.mockResolvedValue([withOrg]);
  api.listRateCards.mockResolvedValue([]);
  api.updateDraftProposal.mockResolvedValue({});
  api.draftProposalText
    .mockRejectedValueOnce(new ApiError("AI writing isn't switched on yet. Write the letter yourself for now.", 'function'))
    .mockResolvedValue({ cover_letter: 'Dear Cara,\n\nOur price is $4,200.', highlights: ['Same-week installs.', 'One contact.'], scope: 'Ten double-hung windows.' });
  mount('/vendor/proposals/pr1');
  await userEvent.click(await screen.findByRole('button', { name: 'Write with AI' }));
  expect(await screen.findByText(/isn't switched on yet/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
  await waitFor(() => expect(screen.getByLabelText('Letter')).toHaveValue('Dear Cara,\n\nOur price is $4,200.'));
  expect(screen.getByLabelText(/Why us for this project/)).toHaveValue('Same-week installs.\nOne contact.');
  await userEvent.click(screen.getByRole('button', { name: 'Preview as the client' }));
  const doc = screen.getByRole('article', { name: 'Quotation v1' });
  expect(within(doc).getByText('Same-week installs.')).toBeInTheDocument();
  expect(within(doc).getByText(/Prepared for/)).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Why VV Glass' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(api.updateDraftProposal).toHaveBeenCalledWith('pr1', expect.objectContaining({
    data: expect.objectContaining({ cover_letter: 'Dear Cara,\n\nOur price is $4,200.', highlights: ['Same-week installs.', 'One contact.'], scope: 'Ten double-hung windows.' }),
  })));
});

test('customers: invite by email, see who joined', async () => {
  api.listCustomers.mockResolvedValue([{ id: 'c', email: 'c@x.com', full_name: 'Cara', company_name: 'Apex', status: 'approved', joined_at: '2026-12-10T00:00:00Z', requests: 2, open_requests: 1 }]);
  api.listCustomerInvites.mockResolvedValueOnce([]).mockResolvedValue([{ id: 'i1', org_id: 'o', email: 'dana@x.com', name: 'Dana', message: null, invited_by: 'v', created_at: '2026-12-15T00:00:00Z', expires_at: '2027-01-14T00:00:00Z', accepted_at: null, accepted_by: null, revoked_at: null }]);
  api.inviteCustomer.mockResolvedValue({});
  mount('/vendor/customers');
  expect(await screen.findByText('Cara')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Email'), 'dana@x.com');
  await userEvent.type(screen.getByLabelText('Name (optional)'), 'Dana');
  await userEvent.click(screen.getByRole('button', { name: 'Send invite' }));
  expect(api.inviteCustomer).toHaveBeenCalledWith('dana@x.com', 'Dana', '');
  expect(await screen.findByText(/Invite sent to dana@x.com/)).toBeInTheDocument();
  expect(within(screen.getByRole('list', { name: 'Invites waiting' })).getByText('Dana · dana@x.com')).toBeInTheDocument();
});

test('estimate: load a rate card, then save the rates back to it', async () => {
  const winCard = { ...card, items: [{ item: 'Window a', unit: 'ea', price: 100 }] };
  api.listTakeoff.mockResolvedValue([tline('a', 'ok', 10)]);
  api.getEstimate.mockResolvedValue({ estimate: null, components: [{ id: 'k1', line_id: 'a', org_id: 'o', position: 1, kind: 'material', name: 'window A', per_unit: 1, waste_pct: 0, unit: 'ea', unit_cost: 0 }] });
  api.listRateCards.mockResolvedValue([winCard]);
  api.saveRateCard.mockResolvedValue({ ...winCard });
  mount('/vendor/projects/p1/estimate');
  await userEvent.selectOptions(await screen.findByLabelText('Rate card'), 'rc');
  await userEvent.click(screen.getByRole('button', { name: 'Load rate card' }));
  expect(screen.getByText(/priced 1 cost/)).toBeInTheDocument();
  expect(screen.getByLabelText('Unit cost')).toHaveValue(100);
  await userEvent.clear(screen.getByLabelText('Unit cost'));
  await userEvent.type(screen.getByLabelText('Unit cost'), '120');
  await userEvent.click(screen.getByRole('button', { name: 'Save rates to card' }));
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Save rates' }));
  await waitFor(() => expect(api.saveRateCard).toHaveBeenCalledWith(expect.objectContaining({ id: 'rc', items: [{ item: 'Window a', unit: 'ea', price: 120 }] })));
});
