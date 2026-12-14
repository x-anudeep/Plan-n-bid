import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { BidRequestWithRefs, BidWithSupplier, Profile } from '../../../lib/api';
import { bidTotal, latestBids, unitPrice } from '../bidMath';

const api = vi.hoisted(() => ({
  listProjects: vi.fn(),
  listProposals: vi.fn(),
  listSuppliers: vi.fn(),
  createBidRequest: vi.fn(),
  getBidRequest: vi.fn(),
  awardBid: vi.fn(),
  listBidRequests: vi.fn(),
  supplierProjects: vi.fn(),
  listProjectDocuments: vi.fn(),
  submitBid: vi.fn(),
}));
vi.mock('../../../lib/api', async (orig) => ({ ...(await orig<typeof import('../../../lib/api')>()), ...api, getMyProfile: vi.fn(), onAuthChange: () => () => {} }));

import { routes } from '../../../app/routes';
import { SessionProvider } from '../../../app/session/SessionProvider';
import { sessionFromProfile } from '../../../app/session/types';

const person = (role: Profile['role'], permissions: string[]): Profile => ({
  id: role[0]!, email: `${role}@x.com`, role, status: 'approved', permissions, full_name: role, company_name: `${role} co`,
  phone: null, data: {}, onboarded: true, created_at: '', updated_at: '',
});
const vendor = person('vendor', ['proposal.create', 'bid_request.create', 'ratecard.manage']);
const supplier = person('supplier', ['bid.submit']);

const bid = (id: string, supplierId: string, version: number, amount: number, status: BidWithSupplier['status'] = 'submitted'): BidWithSupplier => ({
  id, bid_request_id: 'br', supplier_id: supplierId, version_number: version, amount, currency: 'USD', notes: null, status, created_at: `2026-12-1${version}T00:00:00Z`,
  data: { prices: [{ item: 'IGU', unit_price: amount / 10 }] }, supplier: { id: supplierId, full_name: null, company_name: `S-${supplierId}` },
});
const request = (bids: BidWithSupplier[]): BidRequestWithRefs => ({
  id: 'br', project_id: 'p1', vendor_id: 'v', title: 'Glass', items: [{ item: 'IGU', quantity: 10, unit: 'ea' }], due_date: '2027-01-10',
  status: 'open', created_at: '2026-12-10T00:00:00Z', updated_at: '', project: { id: 'p1', title: 'Kitchen', type: 'glass' },
  vendor: { id: 'v', full_name: 'Vic', company_name: 'VV Glass' }, bids,
  bid_request_suppliers: [{ supplier_id: 's1', invited_at: '', supplier: null }, { supplier_id: 's2', invited_at: '', supplier: null }],
});

function mount(who: Profile, path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <SessionProvider initial={sessionFromProfile(who)}>
      <RouterProvider router={router} />
    </SessionProvider>,
  );
  return router;
}

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));

test('latest bid per supplier, cheapest first; prices by index with a name check', () => {
  const l = latestBids([bid('a', 's1', 1, 500, 'superseded'), bid('b', 's1', 2, 450), bid('c', 's2', 1, 400)]);
  expect(l.map((b) => b.id)).toEqual(['c', 'b']);
  expect(unitPrice(l[0]!, 0, { item: 'IGU', quantity: 10 })).toBe(40);
  expect(unitPrice({ data: { prices: [{ item: 'other', unit_price: 1 }] } }, 0, { item: 'IGU', quantity: 1 })).toBeNull();
  expect(bidTotal([{ item: 'a', quantity: 3 }, { item: 'b', quantity: 2 }], [1.5, null])).toBe(4.5);
});

test('vendor: new bid request validates, then calls the atomic RPC', async () => {
  api.listProjects.mockResolvedValue([{ id: 'p1', title: 'Kitchen', type: 'glass', status: 'submitted', proposals: [], project_documents: [], client: null }]);
  api.listSuppliers.mockResolvedValue([{ ...supplier, id: 's1', data: { materials: ['Glass'] } }]);
  api.createBidRequest.mockResolvedValue({ id: 'br' });
  api.getBidRequest.mockResolvedValue(request([]));
  const router = mount(vendor, '/vendor/bids/new?project=p1');
  expect(await screen.findByDisplayValue('Materials for Kitchen')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Send to suppliers' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Add at least one item. Invite at least one supplier.');
  await userEvent.type(screen.getByLabelText('Item 1'), 'IGU');
  await userEvent.click(screen.getByRole('checkbox', { name: /supplier co/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Send to suppliers' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/vendor/bids/br'));
  expect(api.createBidRequest).toHaveBeenCalledWith({ project_id: 'p1', title: 'Materials for Kitchen', items: [{ item: 'IGU', quantity: 1, unit: 'ea' }], due_date: null, supplier_ids: ['s1'] });
});

test('vendor: compare shows only current bids and awards after confirming', async () => {
  api.getBidRequest.mockResolvedValue(request([bid('old', 's1', 1, 900, 'superseded'), bid('b1', 's1', 2, 800), bid('b2', 's2', 1, 700)]));
  api.listSuppliers.mockResolvedValue([]);
  api.awardBid.mockResolvedValue({});
  mount(vendor, '/vendor/bids/br');
  const table = await screen.findByRole('table', { name: 'Compare bids' });
  expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Item', 'Qty', expect.stringContaining('S-s2'), expect.stringContaining('S-s1')]);
  expect(within(table).getByText('lowest')).toBeInTheDocument();
  await userEvent.click(within(table).getAllByRole('button', { name: 'Award' })[0]!);
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Award' }));
  await waitFor(() => expect(api.awardBid).toHaveBeenCalledWith('b2'));
});

test('supplier: sees the project (no client), prices every item, sends a bid', async () => {
  api.getBidRequest.mockResolvedValue({ ...request([]), project: null, bid_request_suppliers: [] });
  api.supplierProjects.mockResolvedValue([{ id: 'p1', title: 'Kitchen', type: 'glass', address: '1 Elm', description: null }]);
  api.listProjectDocuments.mockResolvedValue([]);
  api.submitBid.mockResolvedValue({ version_number: 1, amount: 425, currency: 'USD' });
  mount(supplier, '/supplier/bids/br');
  expect(await screen.findByText('1 Elm')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a unit price for every item');
  await userEvent.type(screen.getByLabelText('Unit price for IGU'), '42.5');
  await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));
  await waitFor(() =>
    expect(api.submitBid).toHaveBeenCalledWith({ bid_request_id: 'br', amount: 425, currency: 'USD', notes: null, data: { prices: [{ item: 'IGU', unit_price: 42.5 }], lead_time_days: null } }),
  );
});

test('supplier: a vendor cannot open supplier pages', async () => {
  const router = mount(vendor, '/supplier/bids');
  await waitFor(() => expect(router.state.location.pathname).toBe('/vendor/projects'));
});
