# PLAN-N-BID — notes for Claude Code

This repo is the **marketplace on Supabase** drawn on the Excalidraw board (branch `supabase-marketplace`).
The old single-dealer tool (Fastify `api/` + cookie sessions) is legacy: still on disk, not used by the web app.

## The product (board)
- **Clients** submit window/stairs/glass projects with plan documents.
- **Vendors** (dealers) review submitted projects and send **versioned proposals** (quotations) to clients.
- Vendors send **bid requests** to **raw-material suppliers**, who bid on items; vendors award a bid.
- Vendors keep private **rate cards**.
- An **admin** approves every user and assigns permissions before they can submit, propose or bid.
- Everyone gets relevant **emails**; admins watch the outbox at `/admin/emails` and can retry failed ones.
- **Customers come by invitation (2026-12-16):** a vendor invites a customer on `/vendor/customers` (`inviteCustomer`); the
  email links to `/customer-invite/:id`, which signs them up as a client (`/signup?invite=…`; the public sign-up no longer
  offers "client") or lets an existing client accept. `client_vendors` links them; `projects.org_id` sends a request to that
  company only (`vendor_can_see_project`). Requests with no company (older ones) stay open to every vendor. Admin approval still applies.
- **AI quotation letter:** "Write with AI" in the quotation editor calls `draft-proposal` (`draftProposalText`): Claude writes the
  letter, "why us" reasons and scope from the company page, the request and the lines; nothing is saved until the estimator saves.
  `ProposalView` is the quotation document (cover with total, letter, reasons, prices, terms, then the company page); "Download PDF" prints it.
- **Takeoff → estimate → quotation (Phase 11, 2026-12-16):** vendors read plans with AI (`extract-plan`, Claude) on
  `/vendor/projects/:id/takeoff`, check the items, price them on `/vendor/projects/:id/estimate`, and "Make quotation"
  fills a proposal draft. AI reading switches on once `ANTHROPIC_API_KEY` is set (until then the function answers 503
  "isn't switched on yet" and people type the items).

## Repo layout
| Path | What | Rule |
|---|---|---|
| `web/` | React 19 + Vite 8 + React Router 7 frontend | This is where all UI work happens |
| `web/src/lib/api.ts` | **The only backend client.** One function per action | Components and feature `api.ts` files call this; never `supabase` directly |
| `web/src/lib/api.shared.ts` | Types, `ApiError`/`toApiError`/`toAuthError`, `can`, `ROLE_PERMISSIONS` | No Supabase import here |
| `web/src/lib/api.mock.ts` | In-memory backend for `VITE_MOCK=1` (Vite swaps it in for `api.ts`; code 123456) | Every new `api.ts` export needs a mock twin (a test checks) |
| `web/src/lib/supabase.ts` | Supabase client (anon key) | — |
| `supabase/migrations/` | Schema, RLS, RPCs, storage bucket (tested) | Changes = a NEW migration file, then run `supabase/tests/run.sh` |
| `supabase/functions/send-emails` (`templates.ts` texts, `layout.ts` look), `extract-plan` | Email sender (Resend; webhook secret or an approved admin's JWT) and AI plan reading (Claude; needs `ANTHROPIC_API_KEY`) | Secrets via `supabase secrets set`, never `VITE_*` |
| `api/`, `db/`, `render.yaml`, `desktop/` | **Legacy Fastify stack** (README marks it legacy) | Do not edit, do not import from `web/`. Kept on disk; `docker-compose.yml` stays for the SQL tests |
| `handoff/` | HTML prototypes + specs (PortalRequest, CustQuotes, CustAccept, V3Proposal, BidNew, PACompare…) | Port their layout and CSS when building new screens |

## Rules — do not break these
- Reuse existing components, CSS (`web/src/app/theme.css`) and patterns (guards, shells, session context). No UI library.
- Never put the service_role key anywhere in `web/` or the repo.
- Never change a `status` with `.update()` — the database rejects it. Use the RPC functions in `api.ts`.
- Sent proposals and bids are frozen. "Edit" = create a new version.
- Hide buttons with `can(profile, "perm")`, but remember the database is the real guard.
- Keep `npm run build` and `npx tsc --noEmit` in `web/` green after every phase. Commit at the end of every phase.
- Keep `npm test` green too. When `api.ts` changes, change `api.mock.ts` the same way (same exports, same status rules).

## Roles and permissions (granted by admin on approval)
| Role | Permissions | Home route |
|---|---|---|
| admin | everything | `/admin/users` |
| client | `project.submit` | `/client/projects` |
| vendor | team role decides (below); a new vendor is the admin of their own company | `/vendor/projects` |
| supplier | `bid.submit` | `/supplier/bids` |
Pending or suspended users see only `/pending` (and can finish onboarding).

**Vendor teams (Phase 9).** Every vendor belongs to a company (`orgs`, `profiles.org_id`, `org_role`). Proposals, rate cards and
bid requests carry `org_id` and are shared by the whole company (RLS uses `my_org()`); new rows take the author's org via trigger.
Team roles: admin (everything + `team.manage`), pm (`project.assign`, `estimate.manage`, `ratecard.manage`, `proposal.create`,
`bid_request.create`, `po.manage`, `field.manage`, `prices.view`), purchasing (`bid_request.create`, `po.manage`, `field.manage`,
`prices.view`), drafter (`field.manage`). Team admins change the matrix on `/vendor/team` (`set_role_permissions`); invites by email
(`invite_team_members`) put people in the team on sign-up or via `/join`, but every new account still waits for a platform admin's approval. The company page (`/vendor/company`) is page 2 of quotations. Admins create companies on `/admin/companies`
(`adminCreateOrg`: the first admin is invited, joins on sign-up and waits for approval) and can invite into any company.

**Customer portal (Phase 10).** Requests carry `due_date`, `scope`, `restricted`. A vendor company answers a request with
`respondToRequest` (take on + estimator, or decline with a reason) → `project_vendors`. Questions and notes are `project_messages`
(`postProjectMessage`; `org_id` null = to every vendor). Customers change a sent request only with `updateRequest`; accept with a
PO number via `decideProposal(id, 'accepted', undefined, reference)`. Customer-facing wording: request / quotation.

## Board endpoint → api.ts
| Board | Function |
|---|---|
| GET /users, /clients, /vendors, /supplier | `listUsers()`, `listSuppliers()`, `getMyProfile()` |
| GET /projects | `listProjects()`, `getProject(id)` (includes documents + proposals) |
| GET /proposal | `listProposals(projectId)` |
| GET /bid | `listBidRequests()` (includes bids) |
| GET /rate-cards | `listRateCards()` |
| POST /project-plan | `extractPlan(documentId)` (AI reads a plan into `extracted_data`; requester gets `extraction_done`) |
| Takeoff (company-private) | `listTakeoff`, `addTakeoffLine`, `updateTakeoffLine`, `deleteTakeoffLine`, `importTakeoff(documentId, replace)` (RPC) |
| Estimate (`prices.view` / `estimate.manage`) | `getEstimate(projectId)`, `saveEstimate(projectId, settings, components)` (RPC, replaces all components); rate cards load into / save from the estimate |
| AI quotation text | `draftProposalText(proposalId)` (function `draft-proposal`, needs `ANTHROPIC_API_KEY`) |
| Customer invites | `inviteCustomer`, `listCustomerInvites`, `resendCustomerInvite`, `revokeCustomerInvite`, `listCustomers`, `getCustomerInviteInfo` (works signed out), `acceptCustomerInvite`, `listMyCustomerInvites`, `listMyVendors` |
| Email outbox (admin) | `listEmailOutbox()`, `retryFailedEmails()` (RPC), `sendQueuedEmails()` (invokes send-emails) |
| Auth | `sendEmailCode(email, {role})` + `verifyEmailCode(email, code)` (6-digit code; the only way to sign up) |
| Password (optional) | `signUpWithPassword(email, pw, {role})` (no email when Auth "Confirm email" is off), `signIn(email, password)`, `requestPasswordReset(email)` → `/reset-password`, `updatePassword(pw)` (`/account/password`); min `PASSWORD_MIN` = 12 |

## Field mapping from the old UI
| Old UI | New |
|---|---|
| `Project.name` | `title` |
| `Project.trade` (stairs, railings, windows…) | `type`: `window` \| `stairs` \| `glass` |
| `stage` pipeline | `status`: draft → submitted → quoted → accepted / closed (via RPCs) |
| `customer_company_id`, contact fields | `client_id` = the client who submitted |
| `Project.value` / `quoted_value` | the accepted proposal's `amount` |
| `project_files` | `project_documents` + Storage bucket `project-documents` |
| tenant roles (pm, estimator, …) | global roles client / vendor / supplier / admin |

## Setup
1. `cd web && npm ci`; copy `web/.env.example` to `web/.env.local` and fill in the URL and publishable/anon key.
2. `npx supabase link --project-ref <ref>` then `npx supabase db push` (from the repo root).
3. Supabase → Auth → Email: enable email OTP; edit the "Magic Link" template to show `{{ .Token }}` (6-digit code).
4. Sign in once, then in the SQL editor: `update public.profiles set role='admin', status='approved' where email='you@…';`
5. Emails: `npx supabase secrets set RESEND_API_KEY=… EMAIL_FROM="Plan-n-Bid <…>" APP_URL=… WEBHOOK_SECRET=…`,
   `npx supabase functions deploy send-emails --no-verify-jwt`, then Database → Webhooks → INSERT on `email_outbox`
   → POST to the function URL with header `x-webhook-secret`.
6. AI plan reading: `npx supabase secrets set ANTHROPIC_API_KEY=…` (optional `EXTRACT_MODEL`, default `claude-sonnet-5-5`),
   then `npx supabase functions deploy extract-plan` and `npx supabase functions deploy draft-proposal`. Files over 24 MB are
   refused (Claude's PDF limit). Both functions answer "isn't switched on yet" until the key is set.
7. Sign-in emails: on the free plan with Supabase's built-in mailer, templates can't be edited, so emails carry a sign-in link
   (the app handles it; `otp_length` is 6). With custom SMTP, set the Magic link / Confirm signup / Reset password / Change email templates
   from `supabase/templates/` (generated from `send-emails/layout.ts`, same look as the app's emails). Auth URLs + password length were set with a minimal `supabase config push`.
8. Passwords: Auth → Providers → Email → minimum password length **12**. Auth → URL Configuration: add
   `http://localhost:5173/reset-password` and the production `…/reset-password` to Redirect URLs.
9. Auth → Email → **Confirm email is OFF** (set 2026-12-15): password sign-ups get a session at once and send no email, so the
   built-in mailer's ~2 emails/hour limit only affects code/link sign-ins. Every account still needs admin approval.
   Turn it back on once custom SMTP (Resend with a verified domain) is set up.
10. Resend in test mode only delivers to the Resend account owner's address; other recipients fail with 403 until a domain is verified.

## Tests
- SQL: `PGURL=postgres://postgres@localhost:5432 sh supabase/tests/run.sh` (local Postgres 16). With the repo's compose DB (no local psql):
  `docker-compose up -d db`, then `docker cp supabase newproject-db-1:/tmp/supabase` and
  `docker exec newproject-db-1 sh -c 'PGURL=postgres://plannbid:plannbid@localhost:5432 sh /tmp/supabase/tests/run.sh'`.
- Web: `cd web && npx tsc --noEmit && npm run build && npm test`.
