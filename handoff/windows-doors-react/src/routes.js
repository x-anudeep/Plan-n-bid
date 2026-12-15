// The flow, in prototype order: [route key, screen component, menu label]
export const GROUPS = [
  ['Sign in & team', [
    ['staff-sign-in', 'StaffSignIn', 'Staff sign in'],
    ['team', 'Team', 'Team · invite & roles'],
  ]],
  ['Before award', [
    ['website', 'Website-xz8v', 'Website'],
    ['sign-up', 'SignUpSimple-exag-gz2l', 'Sign up'],
    ['home', 'Home-ba9t', 'Home · Chris'],
    ['projects', 'Projects-d4en-6x75-v5dy', 'All projects'],
    ['new-project', 'NewProject', 'New project (from email)'],
    ['my-projects', 'MyProjects-862u', 'My projects'],
    ['takeoff', 'V2Review-7vym-t32y', 'Takeoff'],
    ['estimate', 'V3Estimate', 'Estimate'],
    ['quotation', 'V3Proposal', 'Quotation'],
    ['project-bids', 'ProjectBids', 'Project · bids'],
    ['bids-list', 'BidsList', 'Bids'],
    ['bid-create', 'BidCreate', 'Bids · new bid'],
    ['new-bid', 'BidNew', 'Bids · bid workspace'],
    ['customer-accepts', 'CustAccept', 'Customer accepts'],
  ]],
  ['After award', [
    ['jobs', 'JobsList', 'Jobs'],
    ['job-opened', 'PAJob', '01 Job opened'],
    ['detailing', 'PADetailing', '02 Field measure'],
    ['purchase-order', 'PAPurchaseOrder', '03 Purchase order'],
    ['receiving', 'PAReceiving', '04 Receiving'],
    ['invoice-match', 'PAInvoice', '05 Invoice match'],
  ]],
];

export const FLOW = [];
export const ROUTE_BY_FILE = {};
export const ROUTE_BY_KEY = {};
GROUPS.forEach(([group, list]) => list.forEach(([key, file, label]) => {
  const r = { key, file, label, group };
  FLOW.push(r); ROUTE_BY_FILE[file] = r; ROUTE_BY_KEY[key] = r;
}));

// Older screen names some links still point at
export const FILE_ALIAS = {
  'SignUpSimple-exag': 'SignUpSimple-exag-gz2l', SignUpSimple: 'SignUpSimple-exag-gz2l', SignIn: 'SignUpSimple-exag-gz2l', SignUp: 'SignUpSimple-exag-gz2l',
  Website: 'Website-xz8v', Home: 'Home-ba9t', V3Home: 'Home-ba9t',
  'Projects-d4en-6x75': 'Projects-d4en-6x75-v5dy', Projects: 'Projects-d4en-6x75-v5dy', MyProjects: 'MyProjects-862u',
  'V2Review-7vym': 'V2Review-7vym-t32y', V2Review: 'V2Review-7vym-t32y',
  'V2Quote-c8t1': 'V3Estimate', 'V2Compare-t2up': 'V3Estimate', 'V2Estimate-cd5k': 'V3Estimate',
  'V2Quotation-8a39': 'V3Proposal', 'V2Fulfill-rn6v': 'JobsList', V3Awarded: 'JobsList', V3Purchasing: 'BidNew',
};
