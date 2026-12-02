# PLAN N BID · U.S. Stair end-to-end flow — engineering handoff

This package is the clickable front-end prototype of the **U.S. Stair (staff) side** of PLAN N BID, from sign-in to the supplier invoice, plus what the backend team needs to build it.

Prototype live: https://claude.ai/artifact/Gyei8b2A21RFyHJhpcrHkb
Customer side: separate package, `PLAN-N-BID-customer-flow-handoff.zip` (its API is the customer API; this one is the staff API).
Package date: Nov 25, 2026 · Owner: TJ (product/design)

## What's in the package

| Path | What it is |
| --- | --- |
| `frontend/index.html` | Prototype shell: router, prev/next bar, screen menu, light/dark toggle, and the small runtime that renders screen files |
| `frontend/screens/*.dc.html` | One file per screen (22): styles, markup, and a `renderVals()` script with state and **hard-coded sample data** |
| `frontend/img/` | Images used by the marketing site screen |
| `docs/SCREENS.md` | Every screen: purpose, what it shows, actions, API calls, AI's part |
| `docs/DATA-MODEL.md` | Tables, fields, status values, relationships, multi-tenant rules |
| `docs/openapi.yaml` | Staff API contract (OpenAPI 3.1) |
| `docs/EVENTS.md` | Notifications, background and AI jobs, status flows |
| `docs/sample-data.json` | The prototype's sample data as JSON, shaped like API responses |

## Run the prototype locally

```
cd frontend
python3 -m http.server 8080
# open http://localhost:8080/index.html#home
```

## Screens and routes

| Group | Route | File | Screen |
| --- | --- | --- | --- |
| Sign in & team | `#staff-sign-in` | StaffSignIn | Staff sign in (5 states) |
| | `#team` | Team | Team: invite, roles, permissions, sign-in settings |
| Before award | `#website` | Website-xz8v | Marketing site (entry) |
| | `#sign-up` | SignUpSimple-exag-gz2l | Workspace sign-up (fabricator) |
| | `#home` | Home-ba9t | Home: what needs me, assign new projects |
| | `#projects` | Projects-d4en-6x75-v5dy | All projects |
| | `#new-project` | NewProject | New project from an emailed drawing set |
| | `#my-projects` | MyProjects-862u | My projects |
| | `#takeoff` | V2Review-7vym-t32y | Project › Takeoff (drawings, AI review, takeoff summary, scope, questions) |
| | `#estimate` | V3Estimate | Project › Estimate (STACK-style sheet, Excel in/out) |
| | `#quotation` | V3Proposal | Project › Quotation |
| | `#bids-list` | BidsList | Bids (all supplier pricing) |
| | `#new-bid` | BidNew | New bid: multi-project, material groups, per-supplier RFQs, compare & award |
| | `#bids` | PARfq | Project › Bids › Request quotes |
| | `#bids-compare` | PACompare | Project › Bids › Compare quotes |
| | `#customer-accepts` | CustAccept | Customer accepts (guest link; also in the customer package) |
| After award | `#jobs` | JobsList | Jobs |
| | `#job-opened` | PAJob | 01 Job opened |
| | `#detailing` | PADetailing | 02 Detailing |
| | `#purchase-order` | PAPurchaseOrder | 03 Purchase order |
| | `#receiving` | PAReceiving | 04 Receiving & mill certificates |
| | `#invoice-match` | PAInvoice | 05 Invoice match |

## How the prototype is built

- **Design prototype, not production code.** Use it as the visual and behavioural spec and rebuild in the team's framework (e.g. React/Next.js), matching layout, copy, states and tokens.
- Each `.dc.html`: `<helmet>` styles → markup with `{{placeholders}}`, `<sc-for>` loops, `<sc-if>` conditions → `<script type="text/x-dc">` with `renderVals()`. The object `renderVals()` returns is the screen's **view model**; every key is data the API must supply or the UI must compute.
- All data is sample data. `[brackets]` = unconfirmed with U.S. Stair.
- The Takeoff screen has real interaction worth reusing as reference: free pan/zoom canvas (scroll to zoom at cursor, drag to pan, pins counter-scaled), overlay panel, layers (Needs review · AI read · Scope · Questions). See `componentDidMount`, `tkZoomAt`, `tkFocus` in `V2Review-7vym-t32y.dc.html`.
- Design tokens are CSS variables (`--ink`, `--paper`, `--green`, `--orange`, `--sel`…), dark by default, `.light` to switch. One brand-green primary action per screen.
- Prototype-only elements, do not build: "(demo)" buttons, "Preview:" state switchers, "Undo (demo)", "Meanwhile at U.S. Stair" panels, the top prototype bar.

## Suggested build order

1. **Foundation:** tenants, auth (Microsoft/Google SSO + email link), users, roles & permissions → Staff sign in, Team
2. **Projects:** customers, projects, file upload, assignment → Home, All projects, New project, My projects
3. **Takeoff:** sheet index, AI reading job, items, verify/edit, scope, questions, spec notes, takeoff summary
4. **Estimate:** assemblies, price book, estimate engine, Excel export/import
5. **Quotation:** generate, send with guest link, customer decision (customer API)
6. **Bids:** RFQs, supplier guest portal, quote capture (form + AI-read PDFs), compare & award
7. **After award:** jobs, schedule of values, detailing/RFIs/material release, POs with approval, receiving & mill certs, 3-way invoice match

Backlog with tickets for steps 1–2 was shared separately ("Epic 1–5").

## Open questions (confirm with U.S. Stair)

- Microsoft 365 or Google Workspace; email domain; who is admin.
- PO approval limit and approver `[Casey, $25,000]`; receiving owner; in-house vs outside detailing.
- Where current rates live (spreadsheet, Tekla PowerFab); whether actual hours are tracked per job.
- Bids inbox address; upload size limit; restricted/government project handling.
