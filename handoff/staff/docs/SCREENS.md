# Screens — U.S. Stair end-to-end flow

Per screen: purpose · what it shows · actions → API (see `openapi.yaml`) · AI's part.
Sample project throughout: **Ridgeline Medical Office**, bid **B-2611**, customer **Apex Structural**, quotation **Q-2611 $186,400**, job **J-2611**.

---

## Sign in & team

### Staff sign in — `#staff-sign-in` · StaffSignIn
Invite-only sign-in for U.S. Stair employees.
- **States:** Sign in · Link sent · Not invited · Accept invite · Signed out (tablet idle).
- **Actions:** Continue with Microsoft / Google → SSO (OIDC) via auth provider · Email me a sign-in link → `POST /auth/email-link` · Accept invite → `POST /auth/accept-invite`.
- **Rules:** only invited users; company accounts must match the allowed domain; non-company emails use the email link; customers are redirected to the customer portal.

### Team — `#team` · Team (admin only)
- **Shows:** people (name, email, sign-in method, role, status Active/Invited/Deactivated, last sign-in) with filters; sign-in settings (company accounts provider, allowed domain, email link on/off, session lengths, MFA source); role permissions table.
- **Actions:** Invite people (emails + role) → `POST /team/invites` · Resend / Cancel invite · Change role → `PATCH /team/users/{id}` · Deactivate (confirm) / Reactivate → `POST /team/users/{id}/deactivate|reactivate` · Edit permissions → review changes with affected people → `PUT /team/roles/{role}/permissions` · Toggle email link → `PATCH /team/settings`.
- **Rules:** last active admin can't be demoted or deactivated; Admin column and "Invite people, change roles" are locked.

---

## Before award

### Website — `#website` · Website-xz8v
Marketing entry page (qBotica PLAN N BID). Static; "Get started" → sign-up. No API beyond analytics.

### Workspace sign-up — `#sign-up` · SignUpSimple-exag-gz2l
Fabricator creates a workspace with a work email → sign-in link. `POST /auth/email-link` with `create_workspace=true`. (Customer sign-up is in the customer package.)

### Home — `#home` · Home-ba9t
- **Shows:** title "Home" + status line; counts (new projects to assign, etc.); **Assign new projects** list (project, id, customer, scope, AI status, due, pages read) with an **Assign…** dropdown per row showing each estimator's open-project count, Undo; what needs me; recent work.
- **Actions:** `GET /home` · assign → `PATCH /projects/{id}` `{estimator_id}`.
- **AI:** reads drawings on arrival (status "AI takeoff ready"), suggests an estimator; restricted projects show "Restricted · manual, no AI reading".

### All projects — `#projects` · Projects-d4en-6x75-v5dy
- **Shows:** counts (new unassigned, due this week, waiting on customer, quoted value awaiting decision, accepted last 30 days); search; estimator filter; table: project, customer, received (via portal/email), due, status, estimator (Assign… dropdown), value (quoted or Est.), open items, next step; "Open job" on accepted projects.
- **Actions:** `GET /projects?…` · assign · `POST /projects/{id}/job` (Open job) · Export list (CSV) · "+ New project".

### New project (from email) — `#new-project` · NewProject
PM adds a project when drawings arrive by email.
- **Sections:** The email (optional paste → AI fills fields) · Customer (choose or new: company, contact, email, received) · Drawings (upload, full sets fine) · Project (name, quotation due, job site, what to price, restricted?) · Estimator (assign or leave unassigned; AI suggestion with reason) · Let the customer know (email that plans were received with quotation date; invite to customer portal) · Created summary.
- **Actions:** `POST /projects/parse-email` (AI) · customer search/create · file upload (pre-signed) · `POST /projects` · `POST /projects/{id}/notify-customer`.
- **Rules:** restricted → no AI reading; staff-only file access.

### My projects — `#my-projects` · MyProjects-862u
Signed-in estimator's projects: counts by step (new, reviewing drawings, estimating, quotations waiting, awarded); table: project, customer, due, step, value, where it stands, next step. `GET /projects?estimator=me`.

### Project › Takeoff — `#takeoff` · V2Review-7vym-t32y
Project header + tabs **Takeoff · Estimate · Quotation · Bids**. Two views: **Drawings** and **Takeoff summary** (always openable; draft until verified).

**Drawings view**
- Sheet tabs (A-101, A-501, A-502, A-520, S-401) with page number in the full set; Prev/Next sheet; zoom − / + / Fit; scroll to zoom at cursor, drag to pan; Fit fits beside the panel.
- Numbered pins on items; colours: AI read / Needs review / Verified / Edited.
- **AI review panel** (overlay, Hide/Show), tabs:
  - **Needs review (n):** selected item (values, source, "Show it on A-501"), Verify / Edit / suggested fix (Edit to 19, Set as assumption, Carry as allowance); "Needs a person" list; bulk "Verify the n AI-read items".
  - **AI read:** stats (pages read, stair sheets, items read, spec sections); every item read, grouped by sheet, filter All / Needs review / Read cleanly; click → jumps to sheet, highlights pin.
  - **On the drawing:** Scope layer (hatched zones: by others / excluded) and Questions layer (numbered clouds Q1…, green when answered).
- **API:** `GET /projects/{id}/sheets` · `GET /projects/{id}/takeoff/items` · `POST …/items/{itemId}/verify` · `PATCH …/items/{itemId}` (edit, assumption, allowance) · `POST …/items/verify-bulk`.

**Takeoff summary view**
- Draft banner while items are open; lines (no., configuration, tags, used on, quantity, weight lb, status Verified/Assumption/Allowance/Not verified); total in lb and tons.
- **Estimate scope** panel (by Line items / Tags / Sheets) — unticked lines stay in takeoff, out of the estimate.
- **Before you estimate** checklist (items, allowances, assumptions, scope, questions).
- **Scope of work:** Included / By others / Excluded lists with source and move dropdown, "Show on drawing", "Save as our standard".
- **Questions for the customer:** Q-number, sheet, status Draft → Sent → Answered, add/remove, "Send n questions", "Show on drawing".
- **Spec notes:** grade, finish, railing loads, engineering, treads, welding, submittals with section/page; conflicts flagged.
- **Ready to estimate** locked until every item is checked.
- **API:** `GET/PATCH /projects/{id}/takeoff/summary` · `PUT …/estimate-scope` · `GET/PUT /projects/{id}/scope` · `POST /tenant/scope-standards` · `GET/POST /projects/{id}/questions` · `POST …/questions/send` · `GET /projects/{id}/spec-notes` · `POST /projects/{id}/takeoff/ready`.
- **AI:** sheet indexing, item reading with confidence, flags (code limits, missing sheets, missing values, new types, mismatches), spec reading, scope proposal, question drafting, grouping into lines with weights.

### Project › Estimate — `#estimate` · V3Estimate
STACK-style sheet built from the takeoff summary.
- **Shows:** each takeoff line as a parent row with component rows (material, fabricate, install, galvanize/subcontract…): recipe, quantity, unit, unit cost, extended cost; changed cells marked; totals; overhead & margin; price ($186,400 sample).
- **Actions:** edit unit costs/quantities → `PATCH /projects/{id}/estimate/cells` · **Open in Excel** (CSV export of every line) → `GET /projects/{id}/estimate/export?format=csv|xlsx` · **Import from Excel** → `POST …/estimate/import` returns a diff (item, column, current, file) → `POST …/estimate/import/{importId}/apply`.
- **Rate sources:** supplier quote on this job → recent quote/PO → price book (see DATA-MODEL `price_book`). Every cell keeps its source.

### Project › Quotation — `#quotation` · V3Proposal
- **Shows:** customer view of Q-2611 v1 exactly as Apex sees it (lines, total, assumptions, exclusions/terms, validity); after send: "Dana R. got a guest link… no sign-up needed".
- **Actions:** `POST /projects/{id}/quotations` (generate from estimate) · edit text · `POST /quotations/{id}/send` (creates guest link, emails customer).

### Bids (main menu) — `#bids-list` · BidsList
All supplier pricing, with or without a project. Counts (open requests, ready to compare, suppliers still to reply, pick waiting on a PO); table: bid, project (or not linked), quote type (budget/firm), suppliers, due, best quote, material budget, status, next step; filters All / Not linked / Before award / After award. `GET /bids`.

### New bid — `#new-bid` · BidNew
Tabs: **What to price · Lines · Suppliers & send · Compare quotes**.
- **What to price:** source = from projects (multi-select; matching items summed into one line with per-job split) · upload drawings or a material list · type/paste lines · copy a past bid. Project link optional.
- **Lines:** grouped by material group (Channel & angle, Plate, Pipe & tube, Bar & pickets, Treads & grating, Galvanizing, Other); quantity, unit, group dropdown, "Yard" (in stock, not sent), remove, add line.
- **Suppliers & send:** suppliers with the groups they sell (chips); each gets only its groups; "Gets n lines" / "Nothing in this bid"; gap warning when no selected supplier sells a group; due date, Budget/Firm, partial quotes, validity, mill certs; side panel "What goes out"; **Send n RFQs**.
- **Sent:** one RFQ per supplier (RFQ-xxxx-A…), reply status (form / PDF read by AI / waiting).
- **Compare quotes:** rows = lines (grouped), columns = suppliers; cells: price · Doesn't sell · Waiting; lowest underlined; click to award per line; totals (awarded, saved vs best single supplier, POs to draft, lines open); POs per supplier; cost split back to each job by quantity; Keep as price history · Send prices to an estimate · Draft n POs.
- **API:** `POST /bids` · `POST /bids/{id}/lines/from-projects` · `POST /bids/{id}/lines/parse` (upload/paste, AI) · `PATCH /bids/{id}/lines` · `POST /bids/{id}/send` · `GET /bids/{id}/quotes` · `PUT /bids/{id}/awards` · `POST /bids/{id}/purchase-orders`.

### Project › Bids › Request quotes — `#bids` · PARfq
Project-scoped RFQ: basis toggle From the takeoff (budget) / From released material (firm, after award); lines to quote; suggested suppliers; mill certs; partials; send → each supplier gets a guest link with only their lines; replies tracked, AI chases after 48 h.

### Project › Bids › Compare quotes — `#bids-compare` · PACompare
Quotes by line vs the estimate's material budget; one vendor or split; AI suggestion with trade-off; then Keep as price history · Start or update an estimate · Draft PO (after award).

### Customer accepts — `#customer-accepts` · CustAccept
Guest-link decision page (built from the customer API). Accept with optional PO number → project Awarded, AI drafts the job.

---

## After award

### Jobs — `#jobs` · JobsList
Counts (in detailing, buying material, receiving, contract value of open jobs); table: job, customer, contract, step, PM, detailer (assign dropdown incl. outside firm), purchasing (assign), waiting on, next. `GET /jobs` · `PATCH /jobs/{id}` (assignments).

### 01 Job opened — `#job-opened` · PAJob
Step tabs 01–05 across all job screens. AI opened J-2611 from the accepted quotation.
- **Shows:** contract value, schedule of values (lines from the quotation, allowance noted), material budget from the estimate, need date; carried over from the bid (open items, assumptions, exclusions); assign the team (PM, detailer with AI suggestion, purchasing).
- **API:** `GET /jobs/{id}` · `PATCH /jobs/{id}` · `POST /jobs/{id}/confirm`.

### 02 Detailing — `#detailing` · PADetailing
Progress by stair (model, RFIs, approval drawings, material release); RFIs to Apex (logged by AI from detailer questions); **Material release:** AI reads the released list and compares to the takeoff (e.g. stringers +6 lf); Send to purchasing.
API: `GET /jobs/{id}/detailing` · `POST /jobs/{id}/rfis` · `PATCH /rfis/{id}` · `POST /jobs/{id}/material-releases` · `POST …/material-releases/{rid}/send-to-purchasing`.

### 03 Purchase order — `#purchase-order` · PAPurchaseOrder
Sub-steps: Approve & issue · Acknowledgement · Track delivery. PO lines (material, qty, price, vendor says); total incl. freight; terms (mill certs, net 30, partials); approval rule (POs over `[$25,000]` need `[Casey]`); vendor acknowledgement read by AI with changes to accept or push back; promised ship date.
API: `POST /purchase-orders` (from bid award) · `POST /purchase-orders/{id}/approve` · `POST …/issue` · `POST …/acknowledgements` (upload/AI read) · `POST …/changes/{cid}/accept|reject`.

### 04 Receiving & mill certificates — `#receiving` · PAReceiving
Delivery vs PO lines (ordered, received, certificate); AI matched packing slip and read each mill certificate (heat number, grade, mill); exceptions (unreadable cert, planned partial); release to production.
API: `POST /purchase-orders/{id}/receipts` · `POST /receipts/{id}/certificates` · `PATCH /receipts/{id}/lines/{lid}` · `POST /receipts/{id}/release`.

### 05 Invoice match — `#invoice-match` · PAInvoice
3-way match PO · receipt · invoice by line; totals (invoice, PO incl. accepted change, received to date, billed not received); AI suggests pay matched amount and hold the rest ("Approve $57,064, hold $886").
API: `POST /invoices` (upload; AI reads) · `GET /invoices/{id}/match` · `POST /invoices/{id}/approve` `{amount, hold_amount, hold_reason}`.
