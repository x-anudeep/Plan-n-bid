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
  const approved = await mock.approveUser(pending.id);
  expect(approved.permissions).toEqual(mock.ORG_ROLE_DEFAULTS.admin); // a new vendor is the admin of their own company
  expect(approved.org_id).toBeTruthy();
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

test('vendor teams: invite, join on sign-up, shared work, last admin, permission matrix', async () => {
  as('vendor@mock.test');
  await mock.inviteTeamMembers(['Buyer@Team.test', 'buyer@team.test'], 'purchasing');
  expect((await mock.listOrgInvites()).map((i) => i.email)).toEqual(['buyer@team.test']);
  await expect(mock.inviteTeamMembers(['pm@mock.test'], 'pm')).rejects.toThrow(/already on the team/);

  // signing up with the invited email joins the team, approved
  mock.mockSignInAs(null);
  await mock.sendEmailCode('buyer@team.test', { role: 'client' });
  await mock.verifyEmailCode('buyer@team.test', mock.MOCK_CODE);
  let buyer = (await mock.getMyProfile())!;
  expect([buyer.role, buyer.status, buyer.org_role, buyer.org?.name, buyer.permissions]).toEqual(['vendor', 'pending', 'purchasing', 'Vera Glass Co.', []]);
  await mock.completeOnboarding({ full_name: 'Bo Buyer' });
  as('admin@mock.test');
  await mock.approveUser(buyer.id); // every new account waits for an admin, invited or not
  mock.mockSignInAs(buyer.id);
  buyer = (await mock.getMyProfile())!;
  expect([buyer.status, buyer.org?.name]).toEqual(['approved', 'Vera Glass Co.']);
  expect(buyer.permissions).toContain('po.manage');
  expect(buyer.permissions).not.toContain('proposal.create');
  await expect(mock.inviteTeamMembers(['x@y.test'], 'pm')).rejects.toThrow(/team admin/);
  expect((await mock.listRateCards()).map((c) => c.name)).toEqual(['Glass 2026']); // shared inside the company

  // a teammate's proposal is the next version of the company's quotation
  as('pm@mock.test');
  const v2 = await mock.createProposal({ project_id: '00000000-0000-4000-b000-000000000001', amount: 3000 });
  expect(v2.version_number).toBe(2);
  as('vendor@mock.test');
  await mock.updateDraftProposal(v2.id, { amount: 3100 });

  // last admin can't step down; deactivated people lose access; the matrix reaches members
  await expect(mock.setMemberRole(mock.mockCurrentUserId()!, 'pm')).rejects.toThrow(/at least one admin/);
  await mock.deactivateMember(buyer.id);
  mock.mockSignInAs(buyer.id);
  expect(await mock.listRateCards()).toEqual([]);
  as('vendor@mock.test');
  await mock.reactivateMember(buyer.id);
  await mock.setRolePermissions({ purchasing: ['po.manage'] });
  expect((await mock.listTeam()).find((m) => m.id === buyer.id)!.permissions).toEqual(['po.manage']);
  await expect(mock.setRolePermissions({ pm: ['team.manage'] })).rejects.toThrow(/cannot be given/);
});

test('customer portal: take on, questions, request changes, accept with a reference, withdraw', async () => {
  as('client@mock.test');
  const p = await mock.createProject({ title: 'Porch stairs', type: 'stairs', scope: ['Stairs'], restricted: 'unsure', due_date: '2099-01-10' });
  await mock.uploadDocument(p.id, new File(['%PDF'], 'set.pdf', { type: 'application/pdf' }), 'required');
  await expect(mock.postProjectMessage(p.id, 'hi')).rejects.toThrow(/Send the request/);
  await mock.submitProject(p.id);
  await mock.uploadDocument(p.id, new File(['%PDF'], 'addendum.pdf', { type: 'application/pdf' })); // after sending, too
  await mock.postProjectMessage(p.id, '  Bid date moved up.  ');

  // only team members with project.assign respond; the estimator must be on the team
  as('vendor@mock.test');
  await expect(mock.respondToRequest(p.id, { accept: false, reason: ' ' })).rejects.toThrow(/Say why/);
  const team = await mock.listTeam();
  const pm = team.find((m) => m.email === 'pm@mock.test')!;
  const pv = await mock.respondToRequest(p.id, { accept: true, estimatorId: pm.id, expectedBy: '2099-01-05' });
  expect([pv.status, pv.estimator_id]).toEqual(['accepted', pm.id]);
  as('pm@mock.test');
  await mock.postProjectMessage(p.id, 'Is the gate ours?');
  as('admin@mock.test');
  const mails = await mock.listEmailOutbox();
  expect(mails.some((m) => m.template === 'request_accepted' && m.to_email === 'client@mock.test')).toBe(true);
  expect(mails.some((m) => m.template === 'estimator_assigned' && m.to_email === 'pm@mock.test')).toBe(true);
  expect(mails.some((m) => m.template === 'project_message' && m.to_email === 'client@mock.test')).toBe(true);

  // the customer sees the response, the estimator and both threads; answers the company; changes the date
  as('client@mock.test');
  let d = await mock.getProject(p.id);
  expect(d.project_vendors?.map((r) => [r.org?.name, r.estimator?.full_name])).toEqual([['Vera Glass Co.', 'Paul Pm']]);
  expect(d.project_messages?.map((m) => m.body)).toEqual(['Bid date moved up.', 'Is the gate ours?']);
  await mock.postProjectMessage(p.id, 'Yours.', pv.org_id);
  await mock.updateRequest(p.id, { title: 'Porch stairs', due_date: '2099-01-08', address: null, description: null, scope: ['Stairs', ' Stairs ', 'Gate'], restricted: 'no' });
  d = await mock.getProject(p.id);
  expect(d.scope).toEqual(['Stairs', 'Gate']);
  expect(d.project_messages?.find((m) => m.kind === 'change')?.body).toBe('Changed quotation date to 2099-01-08; what to price to Stairs, Gate; restricted project to no.');
  expect((await mock.listProjects()).find((x) => x.id === p.id)?.project_vendors).toEqual([{ org_id: pv.org_id, status: 'accepted', expected_by: '2099-01-05' }]);

  // the estimator quotes; the company can't decline any more; the customer accepts with a PO number
  as('pm@mock.test');
  const q = await mock.createProposal({ project_id: p.id, amount: 5000 });
  await mock.sendProposal(q.id);
  as('vendor@mock.test');
  await expect(mock.respondToRequest(p.id, { accept: false, reason: 'Busy' })).rejects.toThrow(/withdraw it first/);
  as('client@mock.test');
  expect((await mock.getProposal(q.id)).org?.name).toBe('Vera Glass Co.');
  const acc = await mock.decideProposal(q.id, 'accepted', undefined, ' APX-4471 ');
  expect(acc.client_reference).toBe('APX-4471');
  await expect(mock.updateRequest(p.id, { title: 'x', due_date: null, address: null, description: null, scope: [], restricted: 'no' })).rejects.toThrow(/Only sent requests/);

  // withdrawing another request tells the company that took it on
  const p2 = await mock.createProject({ title: 'Deck', type: 'glass' });
  await mock.uploadDocument(p2.id, new File(['x'], 'a.pdf'));
  await mock.submitProject(p2.id);
  as('vendor@mock.test');
  await mock.respondToRequest(p2.id, { accept: true });
  as('client@mock.test');
  await mock.closeProject(p2.id);
  as('vendor@mock.test');
  await expect(mock.postProjectMessage(p2.id, 'hi')).rejects.toThrow(/closed/);
  as('admin@mock.test');
  expect((await mock.listEmailOutbox()).some((m) => m.template === 'project_closed' && m.to_email === 'vendor@mock.test' && m.payload.project_id === p2.id)).toBe(true);
});

test('admin creates a company; its first admin joins on sign-up; admins invite into any company', async () => {
  as('vendor@mock.test');
  await expect(mock.adminCreateOrg({ name: 'X', ownerEmail: 'x@x.test' })).rejects.toThrow(/Admins only/);
  as('admin@mock.test');
  await expect(mock.adminCreateOrg({ name: 'Vera Glass Co.', ownerEmail: 'x@x.test' })).rejects.toThrow(/already exists/);
  await expect(mock.adminCreateOrg({ name: 'Mesa', ownerEmail: 'client@mock.test' })).rejects.toThrow(/client account/);
  const o = await mock.adminCreateOrg({ name: 'Mesa Doors', city: 'Mesa', ownerEmail: 'Mia@Mesa.test' });
  await mock.inviteTeamMembers(['pm@mesa.test'], 'pm', o.id);
  expect((await mock.listOrgInvites(o.id)).map((i) => [i.email, i.org_role])).toEqual(expect.arrayContaining([['mia@mesa.test', 'admin'], ['pm@mesa.test', 'pm']]));
  mock.mockSignInAs(null);
  await mock.sendEmailCode('mia@mesa.test', { role: 'client' });
  await mock.verifyEmailCode('mia@mesa.test', mock.MOCK_CODE);
  const mia = (await mock.getMyProfile())!;
  expect([mia.role, mia.status, mia.org_role, mia.org?.name]).toEqual(['vendor', 'pending', 'admin', 'Mesa Doors']);
  await expect(mock.inviteTeamMembers(['early@mesa.test'], 'pm')).rejects.toThrow(/team admin/);
  as('admin@mock.test');
  await mock.approveUser(mia.id);
  expect((await mock.listOrgsAdmin()).filter((x) => x.name === 'Mesa Doors')).toHaveLength(1);
  mock.mockSignInAs(mia.id);
  await expect(mock.inviteTeamMembers(['z@z.test'], 'pm', '00000000-0000-4000-9000-000000000001')).rejects.toThrow(/team admin/);
  as('admin@mock.test');
  expect((await mock.listOrgsAdmin()).find((x) => x.id === o.id)).toMatchObject({ active_members: 1, admins: ['mia@mesa.test'], open_invites: 1 });
});

test('takeoff and estimate: read a plan, import it, price it; private to the company', async () => {
  as('pm@mock.test');
  const projectId = (await mock.listProjects()).find((p) => p.status !== 'draft')!.id;
  const doc = (await mock.getProject(projectId)).project_documents[0]!;
  await expect(mock.importTakeoff(doc.id)).rejects.toThrow(/hasn't been read/);
  await mock.extractPlan(doc.id);
  expect((await mock.getDocument(doc.id)).extraction_status).toBe('done');
  const n = await mock.importTakeoff(doc.id);
  expect(n).toBeGreaterThan(0);
  await expect(mock.importTakeoff(doc.id)).rejects.toThrow(/already on your takeoff/);
  expect(await mock.importTakeoff(doc.id, true)).toBe(n);
  let lines = await mock.listTakeoff(projectId);
  expect(lines).toHaveLength(n);
  expect(lines.every((l) => l.source === 'ai')).toBe(true);
  const typed = await mock.addTakeoffLine(projectId, { description: ' Freight ', quantity: 2, unit: 'load' });
  expect(typed).toMatchObject({ description: 'Freight', status: 'ok', source: 'manual' });
  await mock.updateTakeoffLine(lines[0]!.id, { status: 'ok', quantity: 3 });
  await expect(mock.addTakeoffLine(projectId, { description: '  ' })).rejects.toThrow();

  await mock.saveEstimate(projectId, { overhead_pct: 10, margin_pct: 20, labor_rate: 90 }, [
    { line_id: lines[0]!.id, kind: 'material', name: 'Unit', per_unit: 1, waste_pct: 0, unit: 'ea', unit_cost: 100 },
    { line_id: typed.id, kind: 'equipment', name: 'Truck', per_unit: 1, waste_pct: 0, unit: 'load', unit_cost: 500 },
  ]);
  let est = await mock.getEstimate(projectId);
  expect(est.estimate?.margin_pct).toBe(20);
  expect(est.components).toHaveLength(2);
  await expect(mock.saveEstimate(projectId, { overhead_pct: 10, margin_pct: 95, labor_rate: 90 }, [])).rejects.toThrow();
  await expect(mock.saveEstimate(projectId, { overhead_pct: 10, margin_pct: 20, labor_rate: 90 },
    [{ line_id: 'nope', kind: 'material', name: 'x', per_unit: 1, waste_pct: 0, unit: 'ea', unit_cost: 1 }])).rejects.toThrow(/isn't on this takeoff/);
  await mock.deleteTakeoffLine(typed.id);
  est = await mock.getEstimate(projectId);
  expect(est.components).toHaveLength(1);

  // customers see none of it and can't add to it
  as('client@mock.test');
  expect(await mock.listTakeoff(projectId)).toHaveLength(0);
  expect((await mock.getEstimate(projectId)).components).toHaveLength(0);
  await expect(mock.addTakeoffLine(projectId, { description: 'x' })).rejects.toThrow(/vendor teams/);
  as('vendor@mock.test');
  lines = await mock.listTakeoff(projectId);
  expect(lines).toHaveLength(n);
});

test('customers by invitation: invite, sign up from the link, send a request to that vendor only; AI letter', async () => {
  as('pm@mock.test');
  await expect(mock.inviteCustomer('supplier@mock.test')).rejects.toThrow(/supplier account/);
  const inv = await mock.inviteCustomer(' Dana@Apex.test ', 'Dana', 'Send the Canyon Ridge set');
  expect(inv.email).toBe('dana@apex.test');
  expect((await mock.listCustomerInvites()).map((i) => i.id)).toEqual([inv.id]);

  mock.mockSignInAs(null);
  expect(await mock.getCustomerInviteInfo(inv.id)).toMatchObject({ org_name: 'Vera Glass Co.', state: 'open', email: 'dana@apex.test' });
  await mock.signUpWithPassword('dana@apex.test', 'long-enough-password', { role: 'client', fullName: 'Dana' });
  expect((await mock.getMyProfile())?.status).toBe('pending');
  expect((await mock.listMyVendors()).map((v) => v.org?.name)).toEqual(['Vera Glass Co.']);
  expect((await mock.getCustomerInviteInfo(inv.id))?.state).toBe('accepted');

  // a request can only go to a vendor who invited you
  await expect(mock.createProject({ title: 'X', type: 'door', org_id: '00000000-0000-4000-9000-00000000ffff' })).rejects.toThrow(/vendors who invited you/);
  const pr = await mock.createProject({ title: 'Canyon Ridge', type: 'door', org_id: (await mock.listMyVendors())[0]!.org_id });
  expect(pr.org_id).toBeTruthy();

  as('pm@mock.test');
  expect((await mock.listCustomers()).find((c) => c.email === 'dana@apex.test')).toMatchObject({ status: 'pending', requests: 0 });
  await expect(mock.inviteCustomer('dana@apex.test')).rejects.toThrow(/already your customer/);
  const other = await mock.inviteCustomer('eve@apex.test');
  await mock.revokeCustomerInvite(other.id);
  await expect(mock.resendCustomerInvite(other.id)).rejects.toThrow();

  // AI letter (mock writer) on a draft quotation
  const projectId = (await mock.listProjects()).find((p) => p.status === 'quoted')!.id;
  const draft = await mock.createProposal({ project_id: projectId, amount: 2952, data: { lines: [{ description: 'Glass panel', quantity: 6, unit: 'ea', unit_price: 492 }] } });
  const text = await mock.draftProposalText(draft.id);
  expect(text.cover_letter).toMatch(/Vera Glass Co\./);
  expect(text.highlights.length).toBeGreaterThan(0);
  expect(text.scope).toMatch(/Glass panel/);
});
