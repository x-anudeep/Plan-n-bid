// The flow, in prototype order: [route key, screen, menu label]
export const SHELL_TAG = 'Customer · Apex Structural · clickable prototype · sample data';
export const GROUPS = [
  ['Customer', [
    ['sign-up', 'CustSignUp', 'Portal · sign in & request a quote'],
    ['request-waiting', 'CustWaiting', 'Request · waiting for review'],
    ['upload-plan', 'PortalRequest-6ua8', 'Step 1 · Upload plan'],
    ['review-components', 'PortalUpload-bjzg', 'Step 2 · Review & send'],
  ]],
  ['At U.S. Stair', [
    ['scope-call', 'Intake-3nic', 'Scope call & assign estimator'],
  ]],
  ['Customer ', [
    ['receive-quotation', 'PortalStatus-1r6z', 'Quotation in progress'],
    ['my-quotations', 'CustQuotes', 'My quotations'],
    ['decide', 'CustAccept', 'Quotation · decide'],
  ]],
];

export const FLOW = [];
export const ROUTE_BY_FILE = {};
export const ROUTE_BY_KEY = {};
GROUPS.forEach(([group, list]) => list.forEach(([key, file, label]) => {
  const r = { key, file, label, group: group.trim() };
  FLOW.push(r); ROUTE_BY_FILE[file] = r; ROUTE_BY_KEY[key] = r;
}));

// Older screen names some links still point at
export const FILE_ALIAS = { PortalRequest: 'PortalRequest-6ua8', PortalUpload: 'PortalUpload-bjzg', Intake: 'Intake-3nic', PortalStatus: 'PortalStatus-1r6z' };

// Screens that live in the U.S. Stair staff prototype open there, in a new tab
export const EXTERNAL = {
  JobsList: 'https://claude.ai/artifact/Gyei8b2A21RFyHJhpcrHkb#jobs',
  Sales: 'https://claude.ai/artifact/Gyei8b2A21RFyHJhpcrHkb#projects',
  Main: 'https://claude.ai/artifact/Gyei8b2A21RFyHJhpcrHkb#home',
};
