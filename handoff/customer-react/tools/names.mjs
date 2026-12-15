// Screen file (as in the HTML prototype) -> React component name
export const NAMES = {
  'CustSignUp': 'PortalSignIn', 'CustWaiting': 'RequestWaiting', 'PortalRequest-6ua8': 'UploadPlan', 'PortalUpload-bjzg': 'ReviewAndSend',
  'Intake-3nic': 'ScopeCall', 'PortalStatus-1r6z': 'QuotationProgress', 'CustQuotes': 'MyQuotations', 'CustAccept': 'Decide',
};

// A way forward added to the bottom bar of screens that have none: [label, route key]
export const INJECT = {
  'PortalStatus-1r6z': ['Quotation ready · review and decide', 'decide'],
  'Intake-3nic': ['Customer view · track the quotation', 'receive-quotation'],
  'CustAccept': ['Back to my quotations', 'my-quotations'],
};
