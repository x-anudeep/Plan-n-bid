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
} as const;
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

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));

test('projects list: KPIs and a Review call to action', async () => {
  const item: ProjectListItem = { ...project, client: null, proposals: [{ id: 'pr1', vendor_id: 'v', status: 'sent', version_number: 2, amount: 9500, currency: 'USD' }], project_documents: [{ id: 'd' }] };
  api.listProjects.mockResolvedValue([item, { ...item, id: 'p2', title: 'Draft one', status: 'draft', proposals: [], submitted_at: null }]);
  mount('/client/projects');
  const table = await screen.findByRole('table', { name: 'Projects' });
  expect(within(table).getByRole('link', { name: 'Review 1 proposal' })).toHaveAttribute('href', '/client/projects/p1');
  expect(within(table).getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/client/projects/p2');
});

test('new project: validates, creates, uploads (first file = main plans) and submits', async () => {
  api.createProject.mockResolvedValue({ ...project, id: 'p9', status: 'draft' });
  api.uploadDocument.mockResolvedValue({});
  api.submitProject.mockResolvedValue({});
  api.getProject.mockResolvedValue({ ...project, id: 'p9', status: 'submitted', client: null, project_documents: [], proposals: [] });
  const router = mount('/client/projects/new');
  await userEvent.click(await screen.findByRole('button', { name: 'Upload and submit' }));
  expect(screen.getByText('Give the project a name.')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText(/^Project name/), 'Porch stairs');
  await userEvent.click(screen.getByRole('button', { name: 'Stairs' }));
  const pdf = new File(['%PDF'], 'set.pdf', { type: 'application/pdf' });
  const spec = new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' });
  await userEvent.upload(screen.getByLabelText('Choose files'), [pdf, spec]);
  await userEvent.click(screen.getByRole('button', { name: 'Upload and submit' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/client/projects/p9'));
  expect(api.submitProject).toHaveBeenCalledWith('p9');
  expect(api.createProject).toHaveBeenCalledWith(expect.objectContaining({ title: 'Porch stairs', type: 'stairs' }));
  expect(api.uploadDocument.mock.calls.map((c) => [c[1].name, c[2]])).toEqual([['set.pdf', 'required'], ['spec.pdf', 'optional']]);
  expect(await screen.findByText(/Submitted. Approved vendors have been emailed/)).toBeInTheDocument();
});

test('draft project: submit is blocked until a file exists', async () => {
  const draft: ProjectDetail = { ...project, status: 'draft', submitted_at: null, client: null, project_documents: [], proposals: [] };
  api.getProject.mockResolvedValue(draft);
  mount('/client/projects/p1');
  expect(await screen.findByRole('button', { name: 'Submit for proposals' })).toBeDisabled();
  expect(screen.getByText(/Add at least one plan file to submit/)).toBeInTheDocument();
});

test('proposal: request a revision needs a note, then calls the RPC with it', async () => {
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

test('proposal: accepting needs the confirmation box', async () => {
  api.getProposal.mockResolvedValue(proposal);
  api.listProposals.mockResolvedValue([proposal]);
  api.decideProposal.mockResolvedValue({});
  mount('/client/proposals/pr1');
  await userEvent.click(await screen.findByRole('button', { name: 'Accept proposal' }));
  const accept = screen.getByRole('button', { name: 'Accept proposal' });
  expect(accept).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(accept);
  await waitFor(() => expect(api.decideProposal).toHaveBeenCalledWith('pr1', 'accepted', undefined));
});
