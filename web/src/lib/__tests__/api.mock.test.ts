import * as real from '../api';
import * as mock from '../api.mock';

beforeEach(() => mock.mockReset());
const as = (email: string) => mock.mockSignInAs(mock.mockPersonas().find((p) => p.email === email)!.id);

test('the mock exports everything api.ts exports, with the same kinds', () => {
  for (const [name, value] of Object.entries(real)) {
    expect(name in mock, `api.mock.ts is missing ${name}`).toBe(true);
    expect(typeof (mock as Record<string, unknown>)[name], name).toBe(typeof value);
  }
});

test('a full deal: client submits, vendor proposes and asks a supplier, supplier bids, both sides decide', async () => {
  as('client@mock.test');
  const pr = await mock.createProject({ title: 'Stairs', type: 'stairs' });
  await expect(mock.submitProject(pr.id)).rejects.toThrow(/plan document/);
  await mock.uploadDocument(pr.id, new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' }), 'required');
  expect((await mock.submitProject(pr.id)).status).toBe('submitted');

  as('vendor@mock.test');
  expect((await mock.listProjects()).map((p) => p.id)).toContain(pr.id);
  const v1 = await mock.createProposal({ project_id: pr.id, amount: 1000, data: { lines: [] } });
  expect(v1.version_number).toBe(1);
  await mock.sendProposal(v1.id);
  await expect(mock.updateDraftProposal(v1.id, { amount: 1 })).rejects.toThrow(/new version/);
  const br = await mock.createBidRequest({ project_id: pr.id, title: 'Treads', items: [{ item: 'Oak tread', quantity: 14 }], supplier_ids: [(await mock.listSuppliers())[0]!.id] });

  as('supplier@mock.test');
  expect((await mock.supplierProjects()).map((p) => p.id)).toContain(pr.id);
  expect(await mock.listProjects()).toEqual([]);
  const b1 = await mock.submitBid({ bid_request_id: br.id, amount: 700, data: { prices: [{ item: 'Oak tread', unit_price: 50 }] } });
  const b2 = await mock.submitBid({ bid_request_id: br.id, amount: 650 });
  expect(b2.version_number).toBe(2);

  as('vendor@mock.test');
  const req = await mock.getBidRequest(br.id);
  expect(req.bids.find((b) => b.id === b1.id)!.status).toBe('superseded');
  await mock.awardBid(b2.id);
  expect((await mock.getBidRequest(br.id)).status).toBe('awarded');

  as('client@mock.test');
  const [sent] = (await mock.getProject(pr.id)).proposals;
  await mock.decideProposal(sent!.id, 'revision_requested', 'Cheaper please');
  as('vendor@mock.test');
  const v2 = await mock.createProposal({ project_id: pr.id, amount: 900 });
  await mock.sendProposal(v2.id);
  as('client@mock.test');
  await mock.decideProposal(v2.id, 'accepted');
  expect((await mock.getProject(pr.id)).status).toBe('accepted');

  as('admin@mock.test');
  const templates = (await mock.listEmailOutbox()).map((r) => r.template);
  expect(templates).toEqual(expect.arrayContaining(['project_submitted', 'proposal_received', 'bid_request_invited', 'bid_received', 'bid_awarded', 'revision_requested', 'proposal_accepted']));
});

test('admin approval and email retry; non-admins are refused', async () => {
  as('vendor@mock.test');
  await expect(mock.listUsers()).rejects.toThrow(/Admins only/);
  await expect(mock.retryFailedEmails()).rejects.toThrow(/Admins only/);
  as('admin@mock.test');
  const pending = (await mock.listUsers({ status: 'pending' })).find((u) => u.onboarded)!;
  expect((await mock.approveUser(pending.id)).permissions).toEqual(['proposal.create', 'bid_request.create', 'ratecard.manage']);
  expect(await mock.retryFailedEmails()).toBe(1);
  expect(await mock.sendQueuedEmails()).toEqual({ claimed: 1, sent: 1 });
  expect((await mock.listEmailOutbox()).some((r) => r.status === 'failed')).toBe(false);
});

test('sign-up by code creates a pending account that must onboard', async () => {
  await expect(mock.sendEmailCode('nobody@x.com')).rejects.toThrow(/Sign up first/);
  await mock.sendEmailCode('new@x.com', { role: 'supplier', fullName: 'Neo' });
  await expect(mock.verifyEmailCode('new@x.com', '000000')).rejects.toThrow(/wrong or has expired/);
  await mock.verifyEmailCode('new@x.com', mock.MOCK_CODE);
  const p = (await mock.getMyProfile())!;
  expect(p).toMatchObject({ role: 'supplier', status: 'pending', onboarded: false, permissions: [] });
  await expect(mock.submitBid({ bid_request_id: 'x', amount: 1 })).rejects.toThrow(/not allowed/);
});
