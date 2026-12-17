import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { Profile, ProjectDetail, ProjectListItem, ProposalWithRefs } from '../../../lib/api';

const api = vi.hoisted(() => ({
  listProjects: vi.fn(),
  getProject: vi.fn(),
  createProject: vi.fn(),
  uploadDocument: vi.fn(),
  submitProject: vi.fn(),
  getProposal: vi.fn(),
  listProposals: vi.fn(),
  decideProposal: vi.fn(),
  updateRequest: vi.fn(),
  postProjectMessage: vi.fn(),
  listMyVendors: vi.fn(),
  listMyCustomerInvites: vi.fn(),
  acceptCustomerInvite: vi.fn(),
}));
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api, getMyProfile: vi.fn(), onAuthChange: () => () => {} }));

import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { sessionFromProfile } from '../../../app/session/types';

const client: Profile = {
  id: 'c', email: 'c@x.com', role: 'client', status: 'approved', permissions: ['project.submit'], full_name: 'Cara Client',
  company_name: null, phone: null, data: {}, onboarded: true, created_at: '2026-12-01T00:00:00Z', updated_at: '',
};
const project = {
  id: 'p1', client_id: 'c', title: 'Kitchen windows', type: 'window', status: 'quoted', description: null, address: '1 Elm',
  data: {}, submitted_at: '2026-12-10T00:00:00Z', created_at: '2026-12-09T00:00:00Z', updated_at: '',
  due_date: '2026-12-20', scope: ['Windows'] as string[], restricted: 'no',
} as const;
const org = { id: 'o1', name: 'Vera Glass Co.', city: 'Phoenix', profile: { about: 'We install windows.' } };
const proposal: ProposalWithRefs = {
  id: 'pr1', project_id: 'p1', vendor_id: 'v', version_number: 2, amount: 9500, currency: 'USD',
  data: { lines: [{ description: 'Double hung', quantity: 10, unit: 'ea', unit_price: 950 }] }, valid_until: '2027-01-15',
  status: 'sent', sent_at: '2026-12-11T00:00:00Z', decided_at: null, created_at: '', updated_at: '',
  vendor: { id: 'v', full_name: 'Vic', company_name: 'VV Glass' }, project: { id: 'p1', title: 'Kitchen windows', type: 'window', status: 'quoted', client_id: 'c' },
};

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SessionProvider initial={sessionFromProfile(client)}>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}

const vera = { org_id: 'o1', created_at: '', org: { id: 'o1', name: 'Vera Glass', city: 'Phoenix', profile: {} } };
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listMyVendors.mockResolvedValue([vera]);
  api.listMyCustomerInvites.mockResolvedValue([]);
});

test('my quotations: status pill and the next step per request', async () => {
  const item: ProjectListItem = {
    ...project, client: null, project_documents: [{ id: 'd' }],
    proposals: [{ id: 'pr1', vendor_id: 'v', status: 'sent', version_number: 2, amount: 9500, currency: 'USD', sent_at: '2026-12-11T00:00:00Z', decided_at: null }],
  };
  api.listProjects.mockResolvedValue([
    item,
    { ...item, id: 'p2', title: 'Draft one', status: 'draft', proposals: [], submitted_at: null },
    { ...item, id: 'p3', title: 'Porch', status: 'submitted', proposals: [], project_vendors: [{ org_id: 'o1', status: 'accepted', expected_by: '2026-12-18' }] },
  ]);
  mount('/client/projects');
  const table = await screen.findByRole('table', { name: 'Requests' });
  expect(within(table).getByRole('link', { name: 'Review and decide' })).toHaveAttribute('href', '/client/projects/p1');
  expect(within(table).getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/client/projects/p2');
  expect(within(table).getByText('Being priced')).toBeInTheDocument();
  expect(within(table).getByText(/Expected by/)).toBeInTheDocument();
});

test('new request: upload plan, then review & send with scope and restricted answer', async () => {
  api.createProject.mockResolvedValue({ ...project, id: 'p9', status: 'draft' });
  api.uploadDocument.mockResolvedValue({});
  api.submitProject.mockResolvedValue({ ...project, id: 'p9', status: 'submitted', title: 'Porch stairs' });
  mount('/client/projects/new');
  await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));
  expect(screen.getByText('Give the project a name.')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText(/^Project name/), 'Porch stairs');
  await userEvent.click(screen.getByRole('button', { name: 'Stairs' }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByText(/Add your plans first/)).toBeInTheDocument();
  const pdf = new File(['%PDF'], 'set.pdf', { type: 'application/pdf' });
  const spec = new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' });
  await userEvent.upload(screen.getByLabelText('Choose files'), [pdf, spec]);
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByRole('heading', { name: 'Check what vendors should price.' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Guard & handrails' }));
  await userEvent.type(screen.getByLabelText('Something else to price'), 'Gate{Enter}');
  await userEvent.click(screen.getByRole('radio', { name: 'Not sure' }));
  await userEvent.click(screen.getByRole('button', { name: 'Send for quotation' }));
  expect(await screen.findByRole('heading', { name: 'Your request has been sent.' })).toBeInTheDocument();
  expect(api.createProject).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Porch stairs', type: 'stairs', scope: ['Guard & handrails', 'Gate'], restricted: 'unsure', org_id: 'o1' }),
  );
  expect(api.uploadDocument.mock.calls.map((c) => [c[1].name, c[2]])).toEqual([['set.pdf', 'required'], ['spec.pdf', 'optional']]);
  expect(api.submitProject).toHaveBeenCalledWith('p9');
});

test('new request needs an inviting vendor: open invites can be accepted right there', async () => {
  api.listMyVendors.mockResolvedValueOnce([]).mockResolvedValue([vera]);
  api.listMyCustomerInvites.mockResolvedValue([{ id: 'i1', org_id: 'o1', org_name: 'Vera Glass', from_name: 'Vic', message: 'Send the plans', created_at: '' }]);
  api.acceptCustomerInvite.mockResolvedValue({});
  mount('/client/projects/new');
  expect(await screen.findByRole('heading', { name: 'Accept your invite to send plans.' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(api.acceptCustomerInvite).toHaveBeenCalledWith('i1');
  expect(await screen.findByRole('heading', { name: 'Send us your plans.' })).toBeInTheDocument();
});

test('draft: sending is blocked until a file exists', async () => {
  const draft: ProjectDetail = { ...project, status: 'draft', submitted_at: null, client: null, project_documents: [], proposals: [] };
  api.getProject.mockResolvedValue(draft);
  mount('/client/projects/p1');
  expect(await screen.findByRole('button', { name: 'Send for quotation' })).toBeDisabled();
  expect(screen.getByText(/Add at least one plan file to send/)).toBeInTheDocument();
});

test('waiting request: edit details goes through updateRequest; a note goes to every vendor', async () => {
  const waiting: ProjectDetail = { ...project, status: 'submitted', client: null, project_documents: [], proposals: [], project_vendors: [], project_messages: [] };
  api.getProject.mockResolvedValue(waiting);
  api.updateRequest.mockResolvedValue({});
  api.postProjectMessage.mockResolvedValue({});
  mount('/client/projects/p1');
  expect(await screen.findByText('Waiting for vendors to review your request.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Edit details' }));
  const date = screen.getByLabelText(/Quotation needed by/);
  await userEvent.clear(date);
  await userEvent.type(date, '2026-12-16');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.updateRequest).toHaveBeenCalledWith('p1', expect.objectContaining({ due_date: '2026-12-16', scope: ['Windows'], restricted: 'no' })));
  await userEvent.type(await screen.findByLabelText(/Need it sooner/), 'Bid date moved up');
  await userEvent.click(screen.getByRole('button', { name: 'Send a note' }));
  await waitFor(() => expect(api.postProjectMessage).toHaveBeenCalledWith('p1', 'Bid date moved up'));
});

test('being priced: the estimator question waits on the customer, the answer goes to that company', async () => {
  const pricing: ProjectDetail = {
    ...project, status: 'submitted', client: null, project_documents: [], proposals: [],
    project_vendors: [{ project_id: 'p1', org_id: 'o1', status: 'accepted', estimator_id: 'e1', expected_by: '2026-12-18', reason: null, decided_by: 'e1', decided_at: '2026-12-10T00:00:00Z', org, estimator: { id: 'e1', full_name: 'Chris K.', company_name: null } }],
    project_messages: [{ id: 'm1', project_id: 'p1', org_id: 'o1', author_id: 'e1', from_client: false, kind: 'message', body: 'Is the mezzanine guard ours?', created_at: '2026-12-11T00:00:00Z', author: { id: 'e1', full_name: 'Chris K.', company_name: null } }],
  };
  api.getProject.mockResolvedValue(pricing);
  api.postProjectMessage.mockResolvedValue({});
  mount('/client/projects/p1');
  const q = await screen.findByRole('region', { name: 'Questions from Vera Glass Co.' });
  expect(within(q).getByText('Waiting on you')).toBeInTheDocument();
  expect(within(q).getByText('Is the mezzanine guard ours?')).toBeInTheDocument();
  await userEvent.type(within(q).getByLabelText('Your answer'), 'By others');
  await userEvent.click(within(q).getByRole('button', { name: 'Send answer' }));
  await waitFor(() => expect(api.postProjectMessage).toHaveBeenCalledWith('p1', 'By others', 'o1'));
});

test('quotation: request a revision needs a note, then calls the RPC with it', async () => {
  api.getProposal.mockResolvedValue(proposal);
  api.listProposals.mockResolvedValue([proposal]);
  api.decideProposal.mockResolvedValue({});
  mount('/client/proposals/pr1');
  expect(await screen.findByText('Double hung')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Request a revision' }));
  const send = screen.getByRole('button', { name: 'Request revision' });
  expect(send).toBeDisabled();
  await userEvent.type(screen.getByLabelText('What should change?'), 'Black frames please');
  await userEvent.click(send);
  await waitFor(() => expect(api.decideProposal).toHaveBeenCalledWith('pr1', 'revision_requested', 'Black frames please'));
});

test('quotation: page 2 is the company page; accepting needs the box and sends the PO number', async () => {
  api.getProposal.mockResolvedValue({ ...proposal, org });
  api.listProposals.mockResolvedValue([proposal]);
  api.decideProposal.mockResolvedValue({});
  mount('/client/proposals/pr1');
  expect(await screen.findByRole('heading', { name: 'Why Vera Glass Co.' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Accept quotation' }));
  const accept = screen.getByRole('button', { name: 'Accept quotation' });
  expect(accept).toBeDisabled();
  await userEvent.type(screen.getByLabelText(/PO or subcontract number/), 'APX-4471');
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(accept);
  await waitFor(() => expect(api.decideProposal).toHaveBeenCalledWith('pr1', 'accepted', undefined, 'APX-4471'));
});
