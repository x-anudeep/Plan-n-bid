# PLAN-N-BID — Pre-build audit

Date: 2026-12-14 · Repo: `~/Documents/New project` (origin `x-anudeep/Plan-n-bid`), branch `main` at `55db769` · Read-only audit; the only change made is this file.

---

## 1. Summary

- **The Supabase backend the brief describes does not exist.** There is no `CLAUDE.md`, no `supabase/` folder (no `20261214000000_init.sql`, no `send-emails` or `extract-plan` functions, no `supabase/tests`), and no `src/lib/api.ts` or `src/lib/supabase.ts`. They are not in the working tree, on any of the 12 local branches or 7 remote branches, in the stash, or anywhere under the home folder. Every comparison the brief asks for against those files could not be done. This has to be fixed before any wiring starts.
- **What does exist is a different, working stack:** React 19 + Vite 8 + React Router 7 frontend (`web/`) talking to its own **Fastify + plain Postgres** backend (`api/`, `db/migrations`) over cookie sessions. It is deployed to Render (API) and Netlify (web), and there's also a macOS desktop app. Nothing uses Supabase.
- **The product model differs from the brief.** The repo is a **single-company, multi-tenant dealer tool** (the "U.S. Stair" steel stairs/railings fabricator). Staff roles are admin/pm/estimator/purchasing/detailer/sales, and there's a customer portal. There's no multi-vendor marketplace and no admin approval of every user: users join by invite or by creating a workspace. Suppliers, bids, rate cards, proposal versions and AI extraction are all explicitly out of scope for sprint 1 (README §1) and have no tables or screens.
- **The sprint-1 screens that exist are real, not mocked.** There are 11 routes. Sign-up/sign-in, customer sign-up, accept invite, onboarding, team, home, all projects, my projects and new project all call the real API. Only the customer landing page is a static placeholder. Mock mode (`VITE_MOCK=1`) is opt-in.
- **Health is good.** `tsc --noEmit` passes for web and API, the web `vite build` and the API build both pass, and the tests pass (web 73/73, API 144/144). No secrets, `.env` files or service-role keys are committed. The risk is not broken code. It's that the brief, the missing Supabase backend and the existing Fastify backend describe three different systems.

---

## 2. Stack and structure

| Area | What's there |
|---|---|
| Frontend | React 19.3, TypeScript 6, **Vite 8** (`web/vite.config.ts`), **React Router 7** data router (`createBrowserRouter`, `web/src/app/App.tsx:6`) |
| State | No library. A React context for the session (`web/src/app/session/SessionProvider.tsx`) plus `useState` per screen, and a small hook for project lists (`web/src/features/projects/useProjectList.ts`) |
| UI library | None. Hand-written CSS (`web/src/app/theme.css`, per-feature `.css`) matching the handoff `.dc.html` screens |
| HTTP | `apiClient.staff` → `/api/staff/v1`, `apiClient.customer` → `/api/customer/v1` (`web/src/app/api/client.ts:6-9`), `fetch` with `credentials: 'include'` |
| Mock mode | `VITE_MOCK=1` routes all calls to `web/src/app/mock/mockServer.ts` + `features/*/mock.ts`, seeded from `handoff/*/docs/sample-data.json` |
| Backend | `api/`: Fastify 5, `pg` / PGlite, zod, nodemailer. Plain SQL migrations in `db/migrations/0001_core.sql`, `0002_onboarding.sql`; seeds in `db/seed/` |
| Auth | Server sessions: random token in an httpOnly cookie, with its SHA-256 stored in `sessions` (`api/src/modules/auth/sessions.ts:1-3`). Staff use email links, customers use 6-digit codes. No passwords. |
| Hosting | `render.yaml` (API + Postgres + serves built web), `netlify.toml` (web, `/api/*` proxied to Render), `docker-compose.yml` (local Postgres), `desktop/` (Electron-style `.dmg`) |
| Specs | `handoff/staff` and `handoff/customer`: openapi.yaml, DATA-MODEL.md, SCREENS.md, sample data, HTML prototypes. `README.md` is the sprint contract, along with `PROMPT_PERSON_A.md` / `PROMPT_PERSON_B.md`. |

**Folder layout (web):** `src/app/` (router, layout, session, api client, mock, permissions) and `src/features/{auth,customer,onboarding,projects,team}/` (each has `api.ts`, pages, `mock.ts`, tests).

**Scripts:**
- web: `dev`, `dev:mock`, `build` (`tsc -b && vite build`), `preview`, `test`, `lint`, `build:desktop`
- api: `dev` (tsx watch), `start`, `build`, `test`, `lint`, `typecheck`, `db:migrate`, `db:seed`

**Env files:** only `.env.example`, `api/.env.example` and `web/.env.example` are committed. There are no real `.env` files on disk. The env vars in use are `VITE_MOCK`, `VITE_MAILBOX`, `API_URL`, `DATABASE_URL`, `APP_URL`, `DEV_AUTH`, `COOKIE_SECURE`, `DEFAULT_TENANT_SLUG`, `UPLOAD_DIR`, `SMTP_*`, `EMAIL_FROM`, `WEB_DIST` and `MIGRATE_ON_START`. No `VITE_SUPABASE_*` variables exist.

**Git:** `main` is up to date with `origin/main`. The only untracked file is an empty file named `Plan-n-bid` at the repo root. `origin/b/project-options` (4 commits, PR #1 open: new-project options from the onboarding config) is **not merged** into `main`. The last 20 commits cover onboarding, auth, team, SMTP email, desktop app and Netlify/Render hosting.

---

## 3. Screens

"Backend it should use" names the existing Fastify endpoint. The Supabase function names can't be given because `CLAUDE.md` and `api.ts` are missing.

| Route | File | Role | Current data source | Backend it should use (existing → brief) | Status |
|---|---|---|---|---|---|
| `/` | `web/src/app/routes.tsx:21` | any | Session context → redirect | — | done |
| `/signup` | `web/src/features/auth/SignUpPage.tsx` | public (new dealer) | `authApi.sendLink(email, true)` `:26` → `POST /auth/email-link` | Supabase Auth sign-up, then a pending-approval profile | done (Fastify) |
| `/signin` | `web/src/features/auth/SignInPage.tsx` | staff | `authApi.consumeLink` `:37`, `authApi.sendLink` `:71` | Supabase Auth magic link / OTP | done (Fastify) |
| `/customer/signup` | `web/src/features/auth/CustomerSignUpPage.tsx` | client | `authApi.fabricator` `:13`, `customerLogin/Signup` `:45-46`, `verifyCode` `:63`, `resendCode` `:81` | Supabase Auth email OTP | done (Fastify) |
| `/accept-invite` | `web/src/features/auth/AcceptInvitePage.tsx` | invited staff | `authApi.lookupInvite` `:29`, `acceptInvite` `:43` | Supabase invite flow | done (Fastify) |
| `/customer` | `web/src/features/customer/CustomerLandingPage.tsx` | client | **Hard-coded**: count `0` `:30`, static empty state `:42-47`; reads only the session `:9` | client's projects + proposals list | **mock / placeholder** |
| `/onboarding` | `web/src/features/onboarding/OnboardingPage.tsx`, `Review.tsx` | tenant admin | `onboardingApi.get` `:29`, `.save` `:54`; `preview` `Review.tsx:57`, `apply` `:64` | (no equivalent in the brief) | done (Fastify) |
| `/home` | `web/src/features/projects/HomePage.tsx` | staff with `projects.manage` | `projectsApi.home` `:33`, `assign` `:47` | vendor dashboard | done (Fastify) |
| `/projects` | `web/src/features/projects/ProjectsPage.tsx` | staff | `useProjectList` → `projectsApi.list`; `estimators` `:51`, `assign` `:60`, `exportCsv` `:81` | vendor "review projects" list | done (Fastify) |
| `/projects/new` | `web/src/features/projects/NewProjectPage.tsx` | staff (`projects.manage`) | `estimators` `:61`, `create` `:77`, `uploadFile` `:94`, `notifyCustomer` `:104`, `customers`/`createCustomer` `:334/:346`; **hard-coded** `TRADES` `:7-14`, `SCOPES` `:15` | brief: **clients** submit projects + plans | done (Fastify); trades/scopes hard-coded (fixed on unmerged `b/project-options`) |
| `/my-projects` | `web/src/features/projects/MyProjectsPage.tsx` | staff | `useProjectList({estimator:'me'})` `:12-13` | — | done (Fastify) |
| `/team` | `web/src/features/team/TeamPage.tsx` | tenant admin | `teamApi.people/roles/settings` `:65`, `invite` `:159`, `deactivate` `:194`, `setRoles` `:247`, `resend/cancel` `:260/:263`, `reactivate` `:281`, `patchSettings` `:311`, `setPermissions` `:322` | brief: **platform admin** approves users and assigns permissions | done (Fastify), different model |
| (overlay) | `web/src/features/auth/Mailbox.tsx:34` | desktop build only | `fetch('/api/dev/mailbox')` | — | done (dev only) |

**Nav:** `web/src/app/layout/nav.ts:4-9` has Home, Projects, My projects and Team. There's no navigation for proposals, bids, suppliers, rate cards or admin approval.

---

## 4. Auth and roles: current vs needed

| | Current (in repo) | Needed (brief) |
|---|---|---|
| Identity | Own `users` / `customer_users` tables and server sessions in an httpOnly cookie (`api/src/modules/auth/sessions.ts`) | Supabase Auth (`auth.users`) + JWT; RLS reads `auth.uid()` |
| Sign-up | Dealer creates a workspace by email link; customer signs up with a 6-digit code; staff join by invite only | Anyone signs up as client, vendor or supplier, then waits |
| Approval | **None.** A workspace creator becomes active admin immediately; customers are active on verify (`customer_users.status` default `'active'`, `0001_core.sql:144`) | **Admin must approve every user** before they can submit, propose or bid |
| Roles | Per-tenant staff roles admin, pm, estimator, purchasing, detailer, sales, plus `supplier` (reserved, no logins) (`web/src/app/permissions.ts:15-23`, `db/seed/seed.sql:19-24`). Customers are a separate portal | Global roles: client, vendor, supplier, admin |
| Permissions | 7 keys: `projects.manage`, `takeoff_estimate`, `quotations.send`, `bids_pos`, `detailing_receiving`, `prices.view`, `team.manage` (`0001_core.sql:72-74`). The tenant admin edits them per role on `/team` | Admin assigns per-user permissions (submit, propose, bid) |
| User stored | React context, filled from `GET /me` on staff, then customer (`web/src/app/session/SessionProvider.tsx:18-30`). Normalised by `sessionFromStaffMe` / `sessionFromCustomerMe` (`session/types.ts:40-66`) | Supabase session + profile row |
| Route guards | `RequireStaff`, `RequireCustomer`, `RequirePermission`, `RedirectIfSignedIn` (`web/src/app/session/guards.tsx:34-93`); home routing in `session/redirects.ts:8-13` | Same pattern plus a "pending approval" gate and supplier/admin areas |
| Dev auth | `X-Dev-User-Id` header, only when `NODE_ENV!=production` and `DEV_AUTH=1`; server refuses to start otherwise (`api/src/server.ts:40-41`) | Remove when moving to Supabase |
| Multi-tenancy | Every row has `tenant_id`; app code filters by it. `withTenant` sets `app.tenant_id` but **there are no RLS policies** (`api/src/db/index.ts:48-54`) | RLS on every table |

---

## 5. Data mismatches

The brief's comparison target (`supabase/migrations/20261214000000_init.sql` and the types in `src/lib/api.ts`) is missing, so UI-vs-Supabase mismatches **can't be listed field by field**. Below are (a) mismatches inside the existing stack, and (b) concept gaps between the UI and the brief's domain that any Supabase schema will hit.

### 5a. UI ↔ existing DB / API

| UI field | DB / API | Where |
|---|---|---|
| `Project.value` | DB column `quoted_value` (DTO maps `quoted_value` → `value`) | UI `web/src/features/projects/api.ts:37`; DB `db/migrations/0001_core.sql:209`; DTO `api/src/modules/projects/project.dto.ts:47,75` |
| `Project.customer: {id,name}` | Join on `customer_companies.name` as `customer_name` | UI `api.ts:22`; DTO `project.dto.ts:44,60` |
| `Project.estimator: {id,name}` | Join on `users.name` as `estimator_name` | UI `api.ts:35`; DTO `project.dto.ts:46,73` |
| `Customer.persona` in mocks: `'gc'`, `'erector'`, `'architect'` | DB/API persona enum: `general_contractor`, `erector_fabricator`, `architect_engineer`, … | mock `web/src/features/projects/mock.ts:18-20`; DB `0001_core.sql:142-143`; UI enum `features/auth/api.ts:16-22` |
| `Project.trade` free text, options hard-coded (stairs, railings, windows, ladders, misc_metals, other) | `projects.trade text` with no check; the tenant's real trades are in `tenant_trades` (`0002_onboarding.sql:16`) | `NewProjectPage.tsx:7-14`. Fixed on unmerged `origin/b/project-options` |
| `price_scope` options hard-coded (Fabricate, Install, …) | `text[]` with no check | `NewProjectPage.tsx:15` |
| `Project.number` | Generated server-side (`UNIQUE (tenant_id, number)`) | — (fine, noted for Supabase port) |
| Team `Person.role` (single) **and** `roles[]` | `user_roles` many-to-many | `web/src/features/team/api.ts:10-11` |
| `TeamSettings.session_office_days`, `session_tablet_idle_min`, `po_approval_limit`, `quotation_valid_days` | Stored on the tenant / settings, not per user | `team/api.ts:21-29` |

### 5b. UI ↔ brief domain (applies to any Supabase schema)

| UI concept | Brief concept | Note |
|---|---|---|
| `Project.name` | likely `title` (brief example) | Rename or map in `api.ts` |
| `stage`: `new, takeoff, estimate, quotation_sent, revision_requested, awarded, lost` (`projects/api.ts:3`, `0001_core.sql:205-206`) | project status for clients and vendors; proposal status (draft/sent/accepted/…); bid status (open/submitted/awarded) | The UI has a single dealer pipeline. The brief needs separate project, proposal and bid lifecycles, and status changes should go through RPCs, not `PATCH stage` |
| `estimator_id` (internal assignment) | vendor ↔ project relationship | Many vendors per client project in the brief; one tenant per project here |
| `customer_company_id`, `contact_*` (staff type the client in) | `client_id` = the submitting user | In the brief, the client submits; here staff create projects for customers |
| `tenant_id` everywhere | vendor/org id | The marketplace may need a shared project pool across vendors |
| `restricted`, `delegated_design`, `source`, `open_items`, `next_step`, `value_is_estimate`, `custom_fields` | — | Fields with no counterpart in the brief; decide keep/drop |
| `project_files.kind`: `drawings, spec, addendum, other` (`0001_core.sql:233`) | plan documents in a Storage bucket | Local disk storage today (`UPLOAD_DIR`, `api/src/modules/projects/storage.ts`) |
| — | proposal versions, line items, bid requests, bids, awards, rate cards, approval status, AI-extracted items | **No UI fields or columns at all** |

---

## 6. Missing screens and missing backend pieces

### 6a. Missing backend files (from the brief)
- `CLAUDE.md` (rules, endpoint→function map, screens checklist). Without it there's no checklist to compare against.
- `supabase/migrations/20261214000000_init.sql`, `supabase/functions/send-emails`, `supabase/functions/extract-plan`, `supabase/tests/*`
- `src/lib/api.ts`, `src/lib/supabase.ts`. Also note the frontend lives in `web/src/`, not `src/`, so the files would need to go at `web/src/lib/`.
- `@supabase/supabase-js` is not a dependency (`web/package.json`).

### 6b. Screens the brief needs that don't exist

| Role | Missing screen |
|---|---|
| public | Role-choosing sign-up (client / vendor / supplier); "pending approval" page |
| admin (platform) | User approval queue; per-user permission assignment; supplier/vendor directory |
| client | Submit project with plan upload (the customer handoff `PortalRequest`/`PortalUpload` exist only as HTML prototypes); my projects/status (`PortalStatus`); proposals list (`CustQuotes`, currently a hard-coded placeholder); proposal detail with accept/decline/revision (`CustAccept`) |
| vendor | Project detail; AI-extracted items / takeoff review (`V2Review`); proposal builder with versions (`V3Estimate`, `V3Proposal`); bid requests list/new (`BidsList`, `BidNew`, `PARfq`); compare and award bids (`PACompare`); **rate cards** (no prototype at all) |
| supplier | Entire portal: sign-in, bid requests inbox, submit bid on items, bid status. The role is reserved with no screens (README §1) |

### 6c. Backend pieces missing in the existing Fastify API

Proposals/quotations, versions, bids/RFQs, suppliers, rate cards/price book, user approval, AI extraction (`POST /projects/parse-email` is in the handoff spec only), Storage signed URLs, job/PO flow. Emails exist only for auth codes, invites and "plans received" (`api/src/lib/email.ts`, `POST /projects/:id/notify-customer`).

### 6d. In the UI but not in the brief

Onboarding questionnaire (`/onboarding`), per-tenant role/permission editor, CSV export, estimator assignment/workload, SSO settings, desktop mailbox. Decide whether these survive the move to Supabase.

---

## 7. Risks and build/type errors

### Build / type check (run 2026-12-14, Node 22.19)

| Check | Result |
|---|---|
| `web`: `npx tsc --noEmit` | ✅ 0 errors |
| `web`: `vite build` (output sent to a temp dir so the repo was untouched) | ✅ built, 421 kB JS (127 kB gzip) |
| `api`: `npx tsc --noEmit` | ✅ 0 errors |
| `api`: `tsc -p tsconfig.build.json` (output to a temp dir) | ✅ |
| `web`: `vitest run` | ✅ 7 files, 73 tests |
| `api`: `vitest run` | ✅ 9 files, 144 tests |
| `supabase/tests` | ⚠️ not run because the folder doesn't exist |

### Risks
1. **Missing backend (blocker).** Every Supabase deliverable named in the brief is absent; the wiring task has no target.
2. **Two backends, one UI.** The UI is coupled to the Fastify contract (paths, cookie sessions, `{code,message,field}` errors, `X-Dev-User-Id`). Moving to Supabase replaces `web/src/app/api/client.ts`, the session provider, every `features/*/api.ts` and all mock handlers. Hosting (`render.yaml`, `netlify.toml`, desktop app) assumes Fastify. Running both side by side doubles the surface.
3. **Domain divergence.** Approval, roles, project ownership and statuses differ (see §4 and §5b). Product needs to confirm the brief's marketplace model replaces the dealer model. Otherwise you'd be building the wrong app on top of working code.
4. **Direct status updates.** `stage` is set through a generic `PATCH /projects/:id` (`projects/api.ts:98`, `ProjectInput.stage` `:85`). The brief wants status changes through RPCs.
5. **No RLS.** Tenant isolation is enforced only in app code (`api/src/db/index.ts:48-54`). That's fine for Fastify, but it means nothing carries over to Supabase, where RLS is the only guard.
6. **Service-role key:** none anywhere (no `service_role`, `SUPABASE`, JWT-looking strings or private keys in tracked files or git history). Keep it that way: the `send-emails` and `extract-plan` functions must read it from function secrets, never from `VITE_*`.
7. **Missing env vars for the target:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, function secrets (email provider key, AI provider key). None are documented in the `.env.example` files.
8. **Mock code ships to production.** `mockServer` and `mock` chunks are in the production bundle (lazy-loaded, gated by `VITE_MOCK`). Low risk, but they bundle the handoff sample data.
9. **Unmerged work:** `origin/b/project-options` (PR #1) changes `NewProjectPage.tsx`, `projects/api.ts` and `projects/mock.ts`. Wiring these files first will cause conflicts.
10. **Repo hygiene:** a stray empty file `Plan-n-bid` sits untracked at the root. `desktop/dist` holds a built `.dmg` (git-ignored).
11. **AI extraction under 5 minutes:** there's no queue/job model, no file-page limits and no status polling in the UI. The brief's target is unverified.

---

## 8. Wiring plan

Ordered smallest-first. **Step 0 is a prerequisite.** Estimates assume one developer who knows the repo, and that the Supabase files arrive as described. Re-estimate once `CLAUDE.md` exists.

### 0. Prerequisites (½ day)
- Get `CLAUDE.md`, `supabase/` and `src/lib/{api,supabase}.ts` into the repo (commit/branch), at `web/src/lib/`. **(blocker)**
- Product decision: marketplace model replaces the dealer model? Keep or drop onboarding, per-tenant roles and the Fastify API? **(blocker)**
- Merge or close `origin/b/project-options`. Add `@supabase/supabase-js` to `web`. Add `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` to `web/.env.example`.
- Re-run this audit's §5 against the real migration and `api.ts` types (1–2 h).

### A. Auth + onboarding + admin (3–4 days)
1. Replace `loadSession`/`signOut` with Supabase Auth + profile read. Files: `web/src/app/session/SessionProvider.tsx`, `session/types.ts`, `session/redirects.ts`. Est. ½ day.
2. Add a pending-approval gate and role-based shells (client / vendor / supplier / admin). Files: `session/guards.tsx`, `app/shells/Shells.tsx`, `app/routes.tsx`, `app/layout/nav.ts`, `app/permissions.ts`. Est. ½ day.
3. Sign-up/sign-in pages → Supabase OTP / magic link, with a role choice at sign-up. Files: `features/auth/{SignUpPage,SignInPage,CustomerSignUpPage,AcceptInvitePage}.tsx`, `features/auth/api.ts` (thin wrapper over `lib/api.ts`). Est. 1 day.
4. Admin approval queue + permission assignment: new `features/admin/` pages, reusing table/role UI from `features/team/TeamPage.tsx`. Est. 1–1½ days.
5. Decide the fate of `/onboarding` and `/team` (remove or keep for vendor orgs). Est. ¼ day.

### B. Client flow (3 days)
6. Submit project + plan upload to Storage (port the `PortalRequest`/`PortalUpload` prototypes; reuse the `NewProjectPage` form parts). New `features/client/`. Est. 1 day.
7. My projects/status for clients (`PortalStatus`). Est. ½ day.
8. Proposals list → replace the hard-coded `features/customer/CustomerLandingPage.tsx:30-47` with real data (`CustQuotes`). Est. ½ day.
9. Proposal detail: accept / decline / request revision through RPCs (`CustAccept`). Est. 1 day.

### C. Vendor flow (5–6 days)
10. Point the project lists at `lib/api.ts`: `features/projects/{api.ts,useProjectList.ts,ProjectsPage.tsx,MyProjectsPage.tsx,HomePage.tsx}`, with the field renames from §5. Est. 1 day.
11. Project detail page (new): plans, extracted items. Est. 1 day.
12. Proposal builder with versions + send (port `V3Estimate`/`V3Proposal`). Est. 1½–2 days.
13. Rate cards CRUD (new, no prototype). Est. 1 day.
14. Bid requests: create, list, compare, award (`BidNew`, `BidsList`, `PARfq`, `PACompare`). Est. 1½ days.

### D. Supplier flow (2 days)
15. Supplier shell + bid-request inbox. Est. ½ day.
16. Bid on items, edit before deadline, see award result. Est. 1–1½ days.

### E. Emails + AI extraction (2 days)
17. Trigger `send-emails` from the RPCs or DB webhooks for each event (approval, submission, proposal sent/accepted, bid request, bid award). Verify templates. Est. 1 day.
18. Call `extract-plan` after upload. Show extraction status and items, and handle the >5 min / failure case. Est. 1 day.

### F. Deploy (1 day)
19. Supabase project: run migrations, create the storage bucket, set function secrets, configure auth redirect URLs. Netlify: drop the `/api` proxy (`web/scripts/netlify-redirects.mjs`, `netlify.toml`), add `VITE_SUPABASE_*`. Retire or keep `render.yaml`, `api/` and `desktop/` per the step-0 decision. Update `README.md`. Est. 1 day.
20. Replace the mock layer (`app/mock/*`, `features/*/mock.ts`) or point it at the new types; fix the tests. Est. ½–1 day.

**Rough total:** 16–19 working days after step 0.
