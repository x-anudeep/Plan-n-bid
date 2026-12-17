# PLAN-N-BID marketplace build plan

Branch `supabase-marketplace`. Rules: see `CLAUDE.md`. After every phase:
`cd web && npx tsc --noEmit && npm run build && npm test`, update **Progress**, commit `Phase N: <name>`.

## Decisions (approved 2026-12-14)
1. Suppliers see plans, read-only, only for projects behind bid requests they're invited to
   (title, type, address, description, documents, storage files). No client contact details, no proposals.
2. Request revision + withdraw proposal: built now, in one migration before Phase 3.
3. ~~Extraction auto-start~~ **AI plan extraction: Later** (scope change, 2026-12-14). No extraction UI. `supabase/functions/extract-plan`,
   the extraction columns, the `extraction_done` email and `extractPlan()` in api.ts stay untouched and unused; the function is not deployed.
4. Phase 7 keeps `api/`, `db/`, `render.yaml`, `desktop/`, `docker-compose.yml`. The web app stops using them, and README marks them legacy.
5. Old tests are deleted together with the old screens they cover, in the phase that replaces them. New tests come in Phase 7.

## Route map
| Who | Routes |
|---|---|
| Public | `/signin`, `/signup?role=` (`/customer/signup` → `/signup?role=client`) |
| Pending / suspended | `/pending` |
| Admin | `/admin/users`, `/admin/emails` |
| Client | `/client/projects`, `/client/projects/new`, `/client/projects/:id`, `/client/proposals/:id` |
| Vendor | `/vendor/projects`, `/vendor/projects/:id`, `/vendor/proposals/:id`, `/vendor/rate-cards`, `/vendor/bids`, `/vendor/bids/new`, `/vendor/bids/:id` |
| Supplier | `/supplier/bids`, `/supplier/bids/:id` |
| Email links | `/projects/:id`, `/bids/:id` → resolved by role |

## Phases

### Phase 1: Auth, session, guards
- Session = Supabase auth plus `profiles` row (`SessionProvider`, `types`, `useSession`, `redirects`, `guards`).
- Guards: `RequireAuth`, `RequireApproved` (pending/suspended → `/pending`), `RequireRole`, `RequirePermission` (uses `can`).
- Role shells and nav (`Shells.tsx`, `nav.ts`, `AppLayout` takes `items`).
- Passwordless sign-in and sign-up with a 6-digit code (`SignInPage`, `SignUpPage`, `CodeStep`).
- `LinkResolver` for email links. Placeholder pages for routes not built yet.
- `lib/api.ts`: `ApiError` with Postgres code and friendly messages, readable sign-in errors, missing types.
- Old auth screens and their tests deleted (AcceptInvite, CustomerSignUp, guards/auth/mock tests).

### Migration `20261214010000_marketplace_gaps.sql` (before Phase 3)
a) supplier read access (projects, project_documents, storage) · b) `withdraw_proposal` ·
c) `decide_proposal` + `revision_requested` + `decision_note` · d) atomic `create_bid_request`, items frozen once bid ·
e) `set_user_permissions`, `reactivate_user` · f) `extraction_started_at`, retry after 10 min in `extract-plan` ·
g) emails: account_suspended, project_closed, bid_rejected, bid_request_closed, proposal_withdrawn, revision_requested, extraction_done ·
h) tests in `supabase/tests/tests.sql`; run locally; `supabase db push`.

### Phase 2: Onboarding and admin approval
- `features/account/PendingPage.tsx` (per-role onboarding form, waiting/suspended states)
- `features/admin/UsersPage.tsx` (approve, suspend, reactivate, permissions, role). Port `Team.dc.html`.
- Delete old `features/team`, `features/onboarding` and their tests.

### Phase 3: Client flow
- `app/ui.tsx` (shared helpers moved from `features/projects/ui.tsx`), `app/ui/StatusTag`, `DocumentList`, `FileDrop`, `ProposalView`.
- `features/client/*`: projects list, new project + upload + submit, project page (draft edit / status + proposals), proposal page (accept / decline / request revision).
- Port PortalRequest, PortalUpload, PortalStatus, CustQuotes, CustAccept. Delete `features/customer`, old `NewProjectPage`.

### Phase 4: Vendor projects, proposals, rate cards
- `features/vendor/*`: projects list (+KPIs), project detail, proposal editor (versions, rate cards, send, withdraw), rate cards.
- Port Projects, Home, V2Review, V3Estimate, V3Proposal. Delete old `features/projects` pages + tests.

### Phase 5: Bid requests and supplier portal
- `features/bids/*` (list, new via `create_bid_request`, compare + award + close), `features/supplier/*` (inbox, bid form with versions, plans).
- Port BidsList, BidNew, PARfq, PACompare.

### Phase 6 (revised): Emails dashboard, extraction out
- Remove every extraction badge/prop from the UI. `features/admin/EmailsPage.tsx` at `/admin/emails`: outbox table, status filter,
  "Retry failed" = migration `retry_failed_emails()` (admin only) + invoke `send-emails` (accepts an approved admin's JWT).
- Check every email link against the routes; redeploy `send-emails`.

### Later: AI plan extraction
- `features/extraction/*` (poll hook, panel, extracted items table, "use in proposal / bid request"), auto-start for required docs,
  deploy `extract-plan` with `ANTHROPIC_API_KEY`. The database side and function already exist.

### Phase 7: Cleanup
- Delete `app/api`, `app/mock`, old leftovers, `scripts/netlify-redirects.mjs`.
- `lib/api.mock.ts` swapped in when `VITE_MOCK=1`; new tests; `netlify.toml` SPA redirect; README marks Fastify legacy.

## Front-end team prototypes (received 2026-12-15)
Two React prototypes arrived (`handoff/customer-react`, `handoff/windows-doors-react`): the customer quotation flow and the
Windows & Doors dealer workspace. They are newer versions of `handoff/customer` and `handoff/staff`, re-themed to windows and doors,
with sample data only. Decisions (2026-12-15): build **everything**, including new backend; add project type `door`;
header = qBotica logo + PLAN N BID; real vendor company names wherever the prototypes say "U.S. Stair" or "Northgate".
AI steps in the prototypes (takeoff reading, suggested rates, drafted quotations, reading replies) stay **Later**: the screens work by hand.
Update 2026-12-16: AI takeoff reading is scheduled (Phase 11, proposal part); the other AI steps stay Later.

| Phase | Scope | Backend |
|---|---|---|
| 8 Foundation | Prototypes into `handoff/`; qBotica + PLAN N BID header; shared prototype CSS (pills, steps, sheet, bottom bar, document); `door` type | `door_type` migration |
| 9 Vendor teams | Vendor company (org) per vendor; Team page (invite by email, roles PM/estimator, purchasing, drafter, admin; deactivate; role permission matrix); company profile ("Why us" page) | `orgs`, `org_invites`, profile `org_id`/`org_role`; proposals, rate cards, bid requests shared inside the org; invite/role RPCs; `team_invite` email |
| 10 Customer portal | My quotations; new request in 2 steps (upload plan, review & send: due date, job site, what to price, restricted); request waiting (add files, edit details, note, withdraw); quotation in progress (questions from the estimator, answers); decide (quotation document + "Why <vendor>" page, accept with reference, revise, decline) | project `due_date`, `restricted`, `scope`; `project_vendors` (vendor accepts/declines a request, estimator); `project_messages`; `update_request` RPC; emails |
| 11 Vendor workspace | Home; all projects / my projects; scope call (accept + assign estimator, or decline); new project from an email (private to the vendor, customer contact; invited to the portal); project tabs Takeoff → Estimate → Quotation → Bids | `projects.org_id` + customer contact; `takeoff_lines`; `estimates`; quotation = proposal draft from the estimate; vendor records a customer's decision on private projects |
| 12 Supplier bids | Bids list; new bid (from projects, budget or firm, lines grouped Windows/Storefront/Doors/Frames/Hardware/Glass, suppliers per group); bid workspace (package, who quotes what, replies, level per line, award) | bid request `kind`, per-line groups, per-supplier lines, per-line awards |
| 13 Jobs | Jobs list; job opened (team, schedule of values, carried items); field measure (areas, RFIs, shop drawings, release); purchase order (approval, issue, supplier acknowledgement, delivery); receiving (counts, exceptions, release to install); invoice match (3-way, approve full or partial) | `jobs` (auto-created on acceptance), `job_areas`, `job_rfis`, `purchase_orders`, `supplier_invoices`; supplier PO + invoice pages |
| 14 Website & polish | Public home page; sign-in / sign-up restyle; README, CLAUDE.md | — |

## Progress
- [x] Phase 1: Auth, session, guards (2026-12-14)
  - Supabase session plus profile, role guards, `/pending` gate, role shells and nav, email-link resolver, passwordless sign-in and sign-up.
  - `lib/api.ts`: `ApiError` (Postgres code plus friendly message), readable auth errors, types, deletes, embeds, single reads.
    RPC wrappers for the gaps migration (`withdrawProposal`, `reactivateUser`, `setUserPermissions`, `createBidRequest` RPC, `decideProposal` note) are written ahead of it.
  - Build refuses `VITE_*` secret keys; `lib/supabase.ts` refuses `sb_secret_` keys.
  - Deleted: AcceptInvite, CustomerSignUp, old auth api/mock, guards/auth/mock tests.
  - `npm test`: 22 failures, all in old onboarding/team/projects tests (removed in Phases 2–4).
- [x] Migration: marketplace gaps (2026-12-14). `20261214010000_marketplace_gaps.sql` pushed to plan-n-bid.
  - Suppliers read the project through `supplier_projects()` (five fields), plus documents and storage.
    They get no row access to `projects`, which would expose client_id, status and data.
  - `revision_requested` counts as live: a new version supersedes it, accepting another proposal rejects it, closing the project withdraws it.
    Withdrawing the last live proposal puts the project back to `submitted`.
  - `extract-plan` retries after 10 minutes and claims runs atomically. **Function changes are not deployed yet** (Phase 6 STOP).
  - `send-emails`: 7 new templates; declines now include the note.
  - Tests: `run.sh` applies every migration; the stub can run twice; 88 checks pass.
    Run it with `docker-compose up -d`, then `docker cp supabase newproject-db-1:/tmp/supabase`,
    then `docker exec newproject-db-1 sh -c 'PGURL=postgres://plannbid:plannbid@localhost:5432 sh /tmp/supabase/tests/run.sh'`
    (no local psql; compose user is `plannbid`).
- [x] Phase 2: Onboarding and admin approval (2026-12-14)
  - `/pending`: onboarding form for each role (`features/account`), then waiting (checks every 30 s, Check now, Edit my details), or the suspended notice.
  - `/admin/users`: status tabs and role filter; Approve, Approve with… (custom permissions), Permissions popover, role change (with confirm),
    Suspend (with confirm), Reactivate. Built on the moved `team.css` (now `admin.css`).
  - The form uses `auth.css` (`au-*`) classes, not `onboarding.css`, which was deleted with the old wizard.
  - Deleted: `features/team`, `features/onboarding` and their tests and mocks.
  - Tests: `features/admin/__tests__/approval.test.tsx` (3, mocked lib/api). `npm test`: only the 9 old projects tests fail.
- [x] Phase 3: Client flow (2026-12-14)
  - Shared UI in `app/ui/`: `projects.css` became `ui.css`; `format.ts`; `components.tsx` (PageHeader, Kpi, ErrorBanner, useToast,
    useLoad, Loading, ConfirmBar); StatusTag, FileDrop (type and 50 MB check), DocumentList (signed links), ProposalView.
    It is a folder with `index.ts`, not `app/ui.tsx`, so the file and folder names don't clash.
  - `features/client`: projects list (KPIs, tabs, next action); new project (drop zone, main plans or supporting, save draft or upload and submit);
    project page (draft edit, upload, delete, submit; after submit: timeline, proposals per vendor, addenda, close);
    proposal page (accept with confirmation, request revision with required note, decline with optional note, version list).
  - Deleted: `features/customer`, old `NewProjectPage` and its tests. Tests: `features/client/__tests__/client.test.tsx` (5).
- [x] Phase 4: Vendor projects, proposals, rate cards (2026-12-14)
  - `/vendor/projects`: KPIs, search, type chips, tabs (needs a proposal, in progress, won, closed or lost) kept in the URL, next action.
  - `/vendor/projects/:id`: plans, client contact, my versions with client notes, Start, Continue draft, Revise or New version.
  - `/vendor/proposals/:id`: line-item grid, apply rate card prices or add card items, terms, preview as the client,
    save, send (with confirm; saves first), delete draft, version list. Sent versions are read-only, with Revise and Withdraw.
  - `/vendor/rate-cards`: list and editor (type, currency, active, items), delete with confirm.
  - Deleted: `features/projects` (all old staff screens, their mock and their tests). `npm test`: green (23).
- [x] Phase 5: Bid requests and supplier portal (2026-12-14)
  - `api.ts`: `supplierProjects()` (RPC), `listProjectDocuments()` (suppliers can't embed via projects).
  - Vendor: `/vendor/bids` (tabs, bids received/invited, lowest), `/vendor/bids/new` (project, items, copy from my proposal,
    supplier picker with materials; atomic `create_bid_request`), `/vendor/bids/:id` (item-by-item compare of current bids,
    award or close with confirm, invite more, history). The project page lists its bid requests and has "Ask suppliers for prices".
  - Supplier: `/supplier/bids` (KPIs, to bid, sent, won, closed) and `/supplier/bids/:id` (project's five fields + plans,
    unit price per item, lead time, notes, update creates v+1, result banners).
  - Tests: `features/bids/__tests__/bids.test.tsx` (5). `npm test`: green (28).
- [x] Phase 6 (revised): Emails dashboard, extraction out (2026-12-14)
  - Extraction UI removed: no StatusTag `extraction` kind, no DocumentList badge. extract-plan, columns and `extractPlan()` untouched; not deployed.
  - Migration `20261214020000_email_retry.sql`: `retry_failed_emails()` (admin only) sets failed rows to pending and attempts to 0
    (claim_emails skips rows with 5+ attempts). Pushed. SQL suite: 99 checks pass.
  - `send-emails`: authorizes the webhook secret **or** the Bearer JWT of an approved admin; CORS + OPTIONS. Redeployed.
  - `api.ts`: `retryFailedEmails()`, `sendQueuedEmails()`. `/admin/emails`: time, recipient, email type, status, attempts, last error;
    status tabs with counts; Refresh; "Retry failed (n)"; hint when failures are Resend test-mode 403s.
  - Email links checked: `/admin/users`, `/`, `/projects/:id`, `/bids/:id` all resolve (LinkResolver sends each role to its own page).
  - Deleted the last placeholder (`app/shells/Placeholder.tsx`). Tests: `features/admin/__tests__/emails.test.tsx` (2). `npm test`: green (30).
- [x] Phase 7: Cleanup (2026-12-14)
  - Deleted the legacy web client: `app/api`, `app/mock`, `app/permissions.ts`, `features/auth/Mailbox.tsx`, its test,
    `scripts/netlify-redirects.mjs`, the `/api` dev proxy, `build:desktop`, `VITE_MAILBOX`, password `signUp`/`signIn`,
    the deprecated `tenant`/`company` session fields, the unused AppLayout `devTools` slot.
  - `lib/api.shared.ts` (types, errors, `can`) re-exported by `lib/api.ts` (Supabase) and `lib/api.mock.ts` (in-memory, same RPC rules,
    seeded personas, code 123456, localStorage). A Vite plugin swaps the module when `VITE_MOCK=1`; Supabase isn't bundled then.
    The mock persona picker (bottom right) replaces the old Dev user menu.
  - `netlify.toml`: `npm ci && npm run build`, SPA redirect. `web/.env.example` is the single env template.
  - README: current marketplace section on top; Fastify/Render/desktop text marked legacy. `api/`, `db/`, `desktop/`, `render.yaml`,
    `docker-compose.yml` kept on disk.
  - New tests: redirects, routing/guards + email links, error mapping, mock export parity + full deal, sign-in code flow
    (real pages against the mock). `npm test`: green (10 files, 37 tests). SQL: 99 checks.

- [x] Password sign-in (2026-12-14), added after Phase 7 on request
  - Sign-in tabs "Email code" (default) and "Password" (`?method=password`); "Forgot password?" → `requestPasswordReset`
    → `/reset-password` (signed in by the link; expired/used links show "Link expired"); user menu → `/account/password`
    (any approved user, in their role frame). 12+ characters, readable Auth errors. Sign-up stays code-only.
  - Mock: personas have password `mock-password-1`. Tests: `app/__tests__/password.test.tsx` (6) + error mapping. `npm test`: 44.

- [x] Phase 8: Foundation for the front-end prototypes (2026-12-15)
  - `handoff/customer-react`, `handoff/windows-doors-react`: the two React prototypes as received (no node_modules).
  - Header: `app/layout/Brand.tsx` (qBotica cube + PLAN N BID + company) in the app and minimal frames.
  - `app/ui/proto.css` + `proto.tsx`: Pill (ok/sel/attn/ai/rev/n/bad), Steps, Sheet, Stats, Bar (sticky actions), YouDo,
    StageTabs, Events; quotation document classes (`qdoc`, `qmeta`, `qtable`, `pgbrk`). Theme tokens `--plan`, `--attn`, `--ai`.
  - Migration `20261215000000_door_type.sql`: project type `door` (web: `PROJECT_TYPES`, labels).
  - SQL tests: `run.sh` now also runs `tests_NN_*.sql` in the same session; `tests_08_door.sql`. 100 checks.

- [x] Phase 9: Vendor teams (2026-12-15)
  - Migration `20261215010000_vendor_teams.sql`: `orgs` (name, city, "Why us" profile, role permission matrix), `org_invites`,
    `profiles.org_id/org_role`; one company per existing vendor (backfill); approving a vendor makes them admin of a new company.
    Proposals, rate cards, bid requests get `org_id` (trigger) and RLS by company (`my_org()`, deactivated members lose access at once);
    proposal versions count per company; send/withdraw/award/close check the company. Invited sign-ups join approved (`handle_new_user`);
    existing accounts use `accept_org_invite`. RPCs: team_members, invite/resend/revoke, set_member_role, deactivate/reactivate_member,
    set_role_permissions (the matrix only changes through it). Emails `team_invite`, `team_invite_accepted`.
  - Web: `/vendor/team` (invite panel, people + invites table with filters, role select, deactivate with confirm, reactivate,
    resend/withdraw invite, sign-in settings, permission matrix edit/save/reset), `/vendor/company` (company page editor with live
    preview of quotation page 2, `WhyVendor`), `/join` (invite links; sign up / sign in / join), invite banner on `/pending`.
    Header shows the company. Client pages group proposals by company (`quoteKey`).
  - Tests: SQL `tests_09_teams.sql` (143 checks total); web: mock team rules + Team page against the mock (47 tests).

- [x] Phase 10: Customer portal (2026-12-15)
  - Migration `20261215020000_customer_portal.sql`: projects get `due_date` (backfilled from `data.needed_by`), `scope` (what to
    price), `restricted` (yes/no/unsure); `proposals.client_reference`. `project_vendors` (a company takes a request on with an
    estimator and expected date, or declines with a reason: `respond_to_request`, needs `project.assign`); `project_messages`
    (customer notes to every vendor, per-company threads, request-change summaries: `post_project_message`); `update_request`
    (customer edits a sent request, vendors get the change list); `decide_proposal` takes a PO / reference; `close_project`
    (withdraw) also emails estimators. Emails: request_accepted, request_declined, estimator_assigned, project_message, request_updated.
  - Web: My quotations (stage pill + next step per request), new request in 2 steps (upload plan → what to price, restricted,
    notes → "Your request has been sent."), request page (steps, progress events, questions per company with replies, vendor
    responses, edit details, add files, notes to every vendor, withdraw), Decide (quotation + page 2 "Why <company>", accept with
    PO number). Vendor project page: request panel (take on + estimator + date, or decline; messages with the customer).
  - Tests: SQL `tests_10_portal.sql`; web: mock portal rules, client flow, vendor request panel (51 tests).

- [x] Admin: companies (2026-12-15)
  - Migration `20261215030000_admin_companies.sql`: `admin_create_org` (company + invite of its first admin), `admin_orgs`
    (counts), `invite_team_members` takes `p_org_id` for admins; admins can resend / withdraw any company's invites.
  - Web: `/admin/companies` (list, search, New company, per-company people + open invites + invite form).

**Next step:** STOP: the user runs the end-to-end test. Later: AI plan extraction (see "Later" above); verify a Resend domain.
- [x] Phase 11a: Takeoff → estimate → quotation (2026-12-16)
  - Migration `20261216000000_takeoff_estimate.sql`: `takeoff_lines` (company-private; AI or typed; status ai / review / ok; included),
    `estimates` + `estimate_components` (material, labor, equipment, subcontract; per unit, waste, unit cost), `save_estimate()`,
    `import_takeoff()`, `project_documents.extraction_requested_by` (the "plan read" email goes to whoever asked). Tests: `tests_12_takeoff.sql`.
  - `extract-plan`: windows/doors prompt (storefront, frames, hardware, units), 503 "isn't switched on yet" without `ANTHROPIC_API_KEY`, 24 MB limit.
  - Web: project tabs (Overview / Takeoff / Estimate / Quotation); `/vendor/projects/:id/takeoff` (read with AI, add items, check, fix, untick);
    `/vendor/projects/:id/estimate` (cost build-up, standard costs from rate cards, overhead, margin presets, CSV, "Make quotation" fills
    the draft or the next version). Mock mode "reads" plans with sample items.
  - Still to do in Phase 11: vendor Home, my projects, new project from an email (private projects).
- [x] Phase 11b: rate cards in the estimate, AI quotation letter, customers by invitation (2026-12-16, not pushed)
  - Estimate: "Load rate card" prices costs by name; "Save rates to card" updates or adds card items (or makes a new card).
  - `draft-proposal` function + "Write with AI" (letter, why-us reasons, scope); quotation document redesign (cover with total,
    letter, reasons, prices, terms, company page) and "Download PDF" for vendor and customer.
  - Migration `20261216010000_customer_invites.sql`: `customer_invites`, `client_vendors`, `projects.org_id`, invite RPCs,
    sign-up linking, vendors see only requests addressed to them, submit emails that company's admins. Tests: `tests_13_customers.sql`.
  - Web: `/vendor/customers`, `/customer-invite/:id`, invite-only customer sign-up, new request "Sending to" a vendor who invited you.

