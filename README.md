# PLAN-N-BID — marketplace on Supabase

Clients submit window/stairs/glass projects with plan files. Vendors send versioned proposals and ask
raw-material suppliers for bids. An admin approves every user. Everyone gets emails.

| Path | What |
|---|---|
| `web/` | React 19 + Vite + React Router app (the product). Backend calls live only in `web/src/lib/api.ts`. |
| `supabase/migrations/` | Schema, row-level security, status RPCs, storage bucket. Tests in `supabase/tests/`. |
| `supabase/functions/send-emails` | Sends the `email_outbox` through Resend (database webhook on INSERT). |
| `supabase/functions/extract-plan` | AI plan reading. **Later:** not deployed, no UI. |
| `api/`, `db/`, `desktop/`, `render.yaml` | **Legacy** Fastify stack. Kept on disk for reference; the web app doesn't use it. |
| `docker-compose.yml` | Local Postgres 16, used to run the SQL tests. |

Project rules for contributors (and Claude Code) are in `CLAUDE.md`; build history in `PLAN.md`.

## Run the web app

```bash
cd web
npm ci
cp .env.example .env.local     # set VITE_SUPABASE_URL and the publishable/anon key
npm run dev                    # http://localhost:5173
# or, with no Supabase at all:
npm run dev:mock               # in-memory data; sign in with any seeded email and code 123456,
                               # (or password mock-password-1), or pick a persona in the "Mock" box
```

Seeded mock users: `admin@mock.test`, `client@mock.test`, `vendor@mock.test`, `supplier@mock.test`,
`newvendor@mock.test` (waiting for approval), `newclient@mock.test` (hasn't onboarded).

## Checks

```bash
cd web && npx tsc --noEmit && npm run build && npm test
# SQL (row-level security, RPCs, emails) against the compose Postgres:
docker-compose up -d db
docker cp supabase newproject-db-1:/tmp/supabase
docker exec newproject-db-1 sh -c 'PGURL=postgres://plannbid:plannbid@localhost:5432 sh /tmp/supabase/tests/run.sh'
```

## Supabase setup and deploy

See `CLAUDE.md` → Setup (link, `db push`, email OTP template, first admin, Resend secrets, webhook).
Hosting: any static host. **Cloudflare Pages**: root directory `web`, build `npm run build`, output `dist`,
env `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` (Node from `web/.nvmrc`; `web/public/_headers` sets caching;
no `404.html`, so Pages serves `index.html` for every route). Netlify still works via `netlify.toml`.
After moving domains, update Supabase Auth Site URL + Redirect URLs (`…/reset-password`) and the `APP_URL` secret.

---

> **Everything below describes the legacy Fastify stack** (`api/`, `db/`, `desktop/`, `render.yaml`).
> It is kept for history only. The web app no longer uses `/api`, the dev proxy, the desktop Mailbox
> or the Netlify → Render forwarding described below.

# Legacy: Sprint 1 — Sign-up, Roles, Data Modeling, Projects (Fastify stack)

Due: **Wed 12/02/2026**. Two developers: **Person A** and **Person B**.
Each person builds the **backend and the frontend** for their own cards, so the work is split equally and you rarely edit the same files.

| Card | Owner |
|---|---|
| Sign up Page (diff role access): role distribution, store passwords, diff portals | **A** |
| Roles: Admin RBAC, Customer for US Stairs page, Dealer page, Raw materials | **A** |
| Business-Driven Software Data Modeling (onboarding questionnaire) | **B** |
| Backend Projects page: search, filters, list, assigning (NL search later) | **B** |

Shared setup: **A** owns the repo, database schema and seed. **B** owns the frontend app shell.

---

## 1. Scope

**In scope:** workspace sign-up, staff sign-in (email link; SSO stubbed), customer sign-up (6-digit email code), roles and permissions, Team page, onboarding questionnaire that generates each company's setup, Home, All projects, My projects, New project, project assignment.

**Do NOT build yet** (TJ is still working on these):
- Bids, RFQs, suppliers, supplier guest portal: `/bids*`, `/rfq*`, `/suppliers`
- Jobs and everything after award: `/jobs*`, `/purchase-orders*`, `/receipts*`, `/invoices*`, `POST /projects/{id}/job` ("Open job" button: hide it)
- Takeoff, estimate, quotation screens; AI reading; natural-language search
- The "Raw materials" (supplier) role is **reserved** in the roles table, but has no screens or logins yet (suppliers only appear through bids)

## 2. Source of truth

Copy both handoff zips into the repo in PR #1:

```
/handoff/staff/      ← PLAN-N-BID-end-to-end-handoff   (staff API, U.S. Stair side)
/handoff/customer/   ← PLAN-N-BID-customer-flow-handoff (customer API)
```

- API contracts: `handoff/staff/docs/openapi.yaml`, `handoff/customer/docs/openapi.yaml`. Use their paths, field names and the error shape `{ "code", "message", "field" }`.
- Screens: `handoff/*/frontend/screens/*.dc.html` are the visual spec. Rebuild them in React, matching their layout, text, states and CSS tokens. `renderVals()` in each file is the screen's view model: what the API must return.
- Sample data for mocks: `handoff/*/docs/sample-data.json`.
- Prototype-only elements are not built: "(demo)" buttons, "Preview:" state switchers, "Meanwhile at U.S. Stair" panels, the top prototype bar.

## 3. Stack

If the team repo (`udayreddy3249/Plan-N-bid`) is used, follow its existing framework and patterns. Otherwise use:

- **Backend:** Node 20 + TypeScript + Fastify + PostgreSQL, plain SQL migrations, Vitest for tests
- **Frontend:** React + TypeScript + Vite + React Router
- **Email:** log emails to the console in development (one `sendEmail()` function so SMTP can be added later)

Both APIs live in one backend, under two prefixes so the routes in the two contracts don't collide (both have `/auth/*` and `/me`):

```
/api/staff/v1/...      paths from handoff/staff/docs/openapi.yaml
/api/customer/v1/...   paths from handoff/customer/docs/openapi.yaml
```

## 4. Repo layout and ownership

```
/handoff                         A (copied once in PR #1)
/db/migrations                   A  (B never edits a merged migration; B may add a NEW numbered file and tell A)
/db/seed                         A
/api/src/server.ts, config       A
/api/src/middleware/*            A  (auth, permissions, tenant scoping, errors)
/api/src/modules/auth/*          A
/api/src/modules/team/*          A
/api/src/modules/customer-auth/* A
/api/src/modules/onboarding/*    B
/api/src/modules/projects/*      B  (includes /home, /projects/export)
/web/src/app/*                   B  (router, layout, nav, theme tokens, API client, mock mode, session hook)
/web/src/features/auth/*         A  (workspace sign-up, staff sign-in, customer sign-up)
/web/src/features/team/*         A
/web/src/features/customer/*     A  (customer landing page placeholder)
/web/src/features/onboarding/*   B
/web/src/features/projects/*     B  (Home, All projects, My projects, New project)
```

If you need a change in a folder the other person owns, ask them, or make it in your own PR and point it out in the PR description.

## 5. Shared contracts (agree before coding; do not change without telling the other person)

### 5.1 Database (A writes in PR #1)

Every business table has `id uuid`, `tenant_id`, `created_at`, `updated_at`. **Every query filters by the caller's `tenant_id`** (use Postgres row-level security with `app.tenant_id` as well if the repo already does).

`0001_core.sql`

| Table | Columns |
|---|---|
| tenants | name, slug (unique), email_domain, sso_provider (`microsoft`/`google`/null), email_link_enabled (default true), onboarding_status (`not_started`/`in_progress`/`applied`), settings jsonb |
| users | email (unique per tenant), name, sign_in_method (`sso`/`email_link`), status (`invited`/`active`/`deactivated`), last_sign_in_at |
| tenant_roles | key, label, is_system bool, enabled bool. Unique (tenant_id, key) |
| user_roles | user_id, role_key. PK (user_id, role_key). One person may hold several roles |
| role_permissions | role_key, permission, allowed. PK (tenant_id, role_key, permission) |
| invites | email, role_keys text[], invited_by, token_hash, expires_at, accepted_at, cancelled_at |
| login_links | email, tenant_id (null when creating a workspace), purpose (`sign_in`/`create_workspace`), token_hash, expires_at, used_at |
| sessions | subject_type (`staff`/`customer`), subject_id, token_hash, expires_at, revoked_at, last_seen_at |
| customer_companies | name, email_domain, persona |
| customer_users | customer_company_id, email (unique per tenant), name, persona, status (`invited`/`active`/`disabled`), last_login_at |
| auth_codes | email, code_hash, expires_at (10 min), attempts, used_at |
| projects | number (e.g. B-2611, unique per tenant), name, customer_company_id, contact_name, contact_email, job_site, due_at, trade, price_scope text[], delegated_design, restricted (`yes`/`no`/`not_sure`), source (`portal`/`email`/`staff`), stage (`new`/`takeoff`/`estimate`/`quotation_sent`/`revision_requested`/`awarded`/`lost`), estimator_id → users, received_at, quoted_value numeric(14,2), value_is_estimate, open_items int, next_step, custom_fields jsonb, created_by |
| project_files | project_id, kind (`drawings`/`spec`/`addendum`/`other`), file_name, size_bytes, storage_key, version, status |
| activity | project_id, actor_id, verb, detail, at |
| audit_log | actor_type, actor_id, action, entity_type, entity_id, before jsonb, after jsonb, at |

`0002_onboarding.sql`

| Table | Columns |
|---|---|
| onboarding_answers | question_key, answer jsonb, version, answered_by. PK (tenant_id, question_key) |
| tenant_trades | key, label, enabled |
| planned_seats | name, email, role_keys text[], status (`planned`/`invited`/`skipped`), invite_id |
| custom_field_definitions | entity (`project`), key, label, type (`text`/`number`/`date`/`select`/`bool`), options jsonb, required |
| onboarding_applies | config jsonb, applied_by, applied_at (history, used to show a diff on re-apply) |

**Customization is data, not schema.** Every company uses these same tables. Onboarding fills config rows (`tenant_roles`, `role_permissions`, `tenant_trades`, `planned_seats`, `custom_field_definitions`, `tenants.settings`). Never create tables per company.

### 5.2 Roles and permissions

Permission keys (from the staff handoff): `projects.manage`, `takeoff_estimate`, `quotations.send`, `bids_pos`, `detailing_receiving`, `prices.view`, `team.manage`.

Default roles (onboarding may disable or add roles):

| Role | Default permissions |
|---|---|
| admin | all |
| pm | projects.manage, takeoff_estimate, quotations.send, prices.view |
| estimator | takeoff_estimate, prices.view |
| purchasing | bids_pos, prices.view |
| detailer | detailing_receiving |
| sales | quotations.send |
| supplier | none; reserved for bids (not used yet) |

Rules:
- A user's permissions = union of their roles' allowed permissions **within their tenant**.
- `GET /projects`: users with `projects.manage` see all projects and can assign; everyone else sees only projects where `estimator_id = me`.
- Onboarding and Team need `team.manage`.
- The last active admin cannot be demoted or deactivated.
- Customers never get staff roles. Public sign-up never lets anyone choose a staff role.

### 5.3 Auth (no passwords anywhere)

- Staff: SSO (stubbed for now) or emailed sign-in link. Customers: 6-digit email code.
- Store only **hashes** of codes, links, invite tokens and session tokens (SHA-256 of a 32-byte random token; codes hashed with a per-row salt). Codes expire in 10 minutes, max 5 attempts, single use. Links and invites are single use with an expiry.
- Session = random token in an httpOnly, Secure, SameSite=Lax cookie; hash stored in `sessions`.
- `/auth/login` and `/auth/email-link` answer the same way whether or not the email exists.
- Rate-limit code and link sending per email and per IP.

### 5.4 Interfaces between A and B

A provides, in PR #1 (stub) and PR #3 (real):

```ts
// api/src/middleware/auth.ts
requireStaff(): preHandler           // 401 if no staff session
requireCustomer(): preHandler        // 401 if no customer session
requirePermission(key: string): preHandler   // 403 if missing
// sets request.ctx:
type Ctx = { tenantId: string; subjectType: 'staff'|'customer'; userId: string;
             roles: string[]; permissions: string[] };
```

In development only, the PR #1 stub reads the header `X-Dev-User-Id` and loads that seeded user. It is removed or disabled outside development in PR #3.

A provides in PR #5:

```ts
// api/src/modules/team/invites.service.ts
createInvite({ tenantId, email, roleKeys, invitedBy }): Promise<{ inviteId: string }>
```

B provides in PR #2:

```ts
// web/src/app
apiClient.staff.get/post/patch(...)   apiClient.customer.get/post(...)
// VITE_MOCK=1 → answers from handoff sample-data.json
useSession() → { user, roles, permissions, tenant, portal, onboardingRequired } from GET /me
<RequirePermission perm="team.manage"> ... </RequirePermission>
routes: /signup /signin /accept-invite /customer/signup /customer
        /onboarding /home /projects /projects/new /my-projects /team
```

`GET /api/staff/v1/me` returns the handoff shape plus `roles: string[]`, `portal: "admin" | "staff"` and `onboarding_required: boolean`.
`GET /api/customer/v1/me` returns the customer handoff shape plus `portal: "customer"`.

After login the frontend routes: admin with `onboarding_required` → `/onboarding`; anyone with `projects.manage` → `/home`; other staff → `/my-projects`; customer → `/customer`.

## 6. Git workflow

**Branches**
- `main`: protected. Merged once, at the end, after the end-to-end test passes.
- `dev`: integration branch. All pull requests go into `dev`.
- Feature branches from `dev`, prefixed with your letter: `a/foundation`, `b/app-shell`, …

**Repo:** one shared GitHub repo. It already exists (empty) and both A and B are collaborators. Nobody forks; both clone the same repo and push branches to it.

**The only direct pushes allowed:** A's first commit that fills the empty repo with the skeleton (step A0 below), pushed to `main`, then `dev` created from it. After that, the repo owner sets `dev` as the default branch and protects `main` and `dev` (pull request + 1 approval required).

**Commit messages:** `type(area): what changed`
Types: `feat`, `fix`, `test`, `chore`, `refactor`, `docs`. Examples:
```
chore(db): core and onboarding migrations with seed
feat(auth): customer sign-up with 6-digit email code
feat(projects): search and stage filter on GET /projects
test(team): last admin cannot be deactivated
```
Commit small and often; each commit should build.

**Before every push**
```
git fetch origin
git rebase origin/dev          # get the other person's merged work
npm test && npm run lint && npm run build   # in /api and /web
git push -u origin <branch>    # use --force-with-lease after a rebase
```

**Pull requests**
- Title = main commit message. Description: what it does, how to test, screenshots for screens, anything the other person must know (new migration, changed contract).
- **The other person reviews and merges.** Nobody merges their own PR. Review within 30 minutes of being asked.
- Squash-merge into `dev`. Delete the branch after merging.
- After any merge into `dev`, the other person rebases their current branch on `dev`.

## 7. Order of work and merge points

| PR | Who | Branch → dev | Can start when | Blocks |
|---|---|---|---|---|
| A0 | A | skeleton pushed into the shared empty repo (`main`, then `dev`) | now | everything |
| #1 | A | `a/foundation`: backend skeleton, migrations 0001 + 0002, seed, stub auth, error handler, handoff copied | A0 | all backend work |
| #2 | B | `b/app-shell`: router, layout, theme tokens, API client with mock mode, `useSession`, `RequirePermission` | A0 (parallel with #1) | all screens |
| #3 | A | `a/auth`: staff link sign-in, workspace sign-up, accept invite, customer code sign-up, sessions, real middleware, both `/me` routes + sign-up/sign-in screens + customer landing | #1 merged; screens after #2 merged | real logins |
| #4 | B | `b/projects`: `GET/POST /projects`, `PATCH /projects/{id}`, `GET /home`, `GET /projects/export` + Home, All projects, My projects, New project | #1 and #2 merged | assignment |
| #5 | A | `a/team`: `/team/*` endpoints, `createInvite`, Team page | #3 merged | onboarding apply |
| #6 | B | `b/onboarding`: questions, answers, `buildTenantConfig`, preview, apply + wizard screen | #4 merged; the **apply** step after #5 merged | full flow |
| #7 | both | `fix/*` from the end-to-end test, then `dev → main` | #1–#6 merged | done |

While waiting for a merge, work on the next part that doesn't depend on it (tests, the screen against mock data, the next endpoint).

## 8. End-to-end test (both, before `dev → main`)

1. Run migrations and seed on a fresh database.
2. Sign up a new workspace with a work email → sign-in link in the console → onboarding.
3. Answer the questions (2 estimators, 1 PM, trades = stairs + railings, one person is both PM and estimator) → preview → apply.
4. Check: roles and permissions match the answers; invites created for each planned seat; `onboarding_status = applied`.
5. Accept an estimator invite in a private window.
6. As admin, create a project, assign it to that estimator from Home.
7. The estimator sees it in My projects; a second estimator does not.
8. A customer signs up with a code and lands on `/customer`; calling any `/api/staff/v1` route returns 401.
9. A user from a second seeded tenant gets 404 on the first tenant's project.

## 9. Definition of done for each PR

- Matches the handoff contract (paths, fields, error shape) and screen design
- Tests for the rules in the PR (permissions, tenant isolation, validation)
- `npm test`, lint and build pass in `/api` and `/web`
- No secrets committed (`.env` in `.gitignore`; `.env.example` updated)
- Reviewed and merged by the other person

## 10. Open questions for TJ

1. The handoff's role list has no `estimator`, but projects have `estimator_id`. Which role estimates? (We added `estimator` as a default role.)
2. There's no onboarding screen in the handoff. Is TJ designing it, or do we use the question list in `PROMPT_PERSON_B.md`?
3. Are roles a fixed list, or can each company add its own?
4. The architecture docs use one login per role; the handoff uses one account per person. We built one account per person with several roles. OK?
5. Microsoft 365 or Google Workspace for U.S. Stair SSO?

---

## 11. Run it locally

Needs Node 20.12+ and Docker.

```bash
docker-compose up -d                     # Postgres 16 (or: docker compose up -d)

cd api
cp .env.example .env                     # dev defaults: DEV_AUTH=1, COOKIE_SECURE=0
npm ci
npm run db:seed                          # migrations + seed + demo data (safe to run again)
npm run dev                              # API on http://localhost:3000

cd ../web
npm ci
npm run dev                              # app on http://localhost:5173 (proxies /api to :3000)
# or: npm run dev:mock                   # no backend; data lives in the browser only
```

No Docker? Put `DATABASE_URL=pglite:.data/pglite` in `api/.env` for an in-process Postgres.

**Data is stored in Postgres** (Docker volume `pgdata`). It survives sign-out, restarts and re-seeding.
Only `docker-compose down -v` deletes it.

**Emails are not sent yet.** In development every email (sign-in links, invite links, 6-digit customer
codes) is printed in the API terminal. Copy the link or code from there.

## 12. First-time setup questions (onboarding)

A new visitor opening the app lands on **Get started** (`/signup`):

1. Enter a work email → open the sign-in link from the API terminal.
2. A new workspace is created with you as its admin, and you are taken to the **setup questions**:
   company and email domain, what the company does and who manufactures, which portals to use
   (staff app always; customer portal on/off; supplier portal reserved), sign-in method, trades,
   jobs and head count, names and emails, people with several jobs, approvals, detailing,
   customer types, policies, restricted projects, custom fields.
3. **Review** shows exactly what will be created; **Apply** writes it: roles and permissions, trades,
   planned seats and invites, settings, custom fields. It is deterministic: same answers → same setup.

The questions are shown **once per company**: every new person who creates a workspace gets them;
after Apply (`onboarding_status = applied`) they never appear on their own again. An admin can still
reopen `/onboarding` to change answers; re-applying shows a diff first.

## 13. Test logins (seed data)

There are **no passwords** (README §5.3). Staff sign in with an emailed link, customers with a 6-digit
code; both appear in the API terminal. In development you can also switch users instantly with the
**Dev user** menu in the top bar.

| Email | Name | Role | Workspace |
|---|---|---|---|
| admin@usstair.test | Alex Admin | admin | U.S. Stair Corporation |
| pm@usstair.test | Priya PM | pm + estimator | U.S. Stair Corporation |
| chris.k@usstair.test | Chris K. | pm | U.S. Stair Corporation |
| evan@usstair.test | Evan Estimator | estimator | U.S. Stair Corporation |
| erin@usstair.test | Erin Estimator | estimator | U.S. Stair Corporation |
| paul@usstair.test | Paul Purchasing | purchasing | U.S. Stair Corporation |
| luis.t@usstair.test | Luis T. | detailer | U.S. Stair Corporation |
| owner@newco.test | Nora New | admin (setup not done → questions) | NewCo Metals |
| admin@second.test | Olga Other | admin | Test Fab Co |
| est@second.test | Sam Second | estimator | Test Fab Co |
| gone@usstair.test | Dana Departed | deactivated (can't sign in) | U.S. Stair Corporation |

Customers (sign in at `/customer/signup` → "Sign in"):

| Email | Name | Company |
|---|---|---|
| casey@buildco.test | Casey Customer | BuildCo General Contractors |
| dana@apexstructural.test | Dana R. | Apex Structural |

Mock mode (`npm run dev:mock`): pick any user in the Dev user menu; customer codes are `123456`.

## 14. Desktop app (.dmg)

The desktop app is the whole product in one Mac app: it starts the API inside the app with its own
database (PGlite) in `~/Library/Application Support/PLAN N BID`, so no Docker or internet is needed.

```bash
cd desktop
npm ci
npm run dist          # → desktop/dist/PLAN N BID-0.1.0-arm64.dmg (Apple silicon)
npm run dist:intel    # Intel Macs
npm start             # run it without packaging
```

- First launch loads the demo companies and test logins (§13) and opens **Get started**.
- No email is sent: a **✉ Mailbox** button (bottom right) shows sign-in links, invite links and codes.
- Data stays on that Mac and survives restarts. Each person who installs it gets their own data.
- The app isn't signed with an Apple Developer ID, so the first time: right-click the app → **Open** → **Open**.
  (Signing and notarising needs an Apple Developer account and `mac.identity` in `desktop/package.json`.)

## 15. Host it online (Render)

`render.yaml` describes one web service (API + web app on one address) and a Postgres database.

1. Sign in at https://render.com with GitHub → **New → Blueprint** → choose this repo → **Apply**.
2. Fill in the variables Render asks for:
   - `APP_URL`: the service address, e.g. `https://plan-n-bid.onrender.com`
   - `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM`: a Gmail address and its App Password
     (Google Account → Security → 2-Step Verification on → App passwords). Never your normal password.
   - `DEFAULT_TENANT_SLUG`: leave empty for now.
3. Open the address → **Get started** with your work email → the link arrives in your inbox → answer the
   setup questions. Your workspace slug is shown on the Team page URL / `/api/staff/v1/me`; put it in
   `DEFAULT_TENANT_SLUG` so `/customer/signup` is your company's customer portal.

Notes: the hosted site has no demo data (seed users use `.test` addresses that can't get email).
Render's free plan sleeps when idle (first request takes ~30 s) and free Postgres expires after 30 days;
any Postgres works (Neon, Supabase): set `DATABASE_URL` to its connection string.

## 16. Website on Netlify (API on Render)

Netlify serves the web app; every `/api/...` request is forwarded to the backend on Render
(`netlify.toml` + `web/scripts/netlify-redirects.mjs`). The browser only sees the Netlify address,
so sign-in cookies work normally.

1. **Backend first:** do §15 (Render Blueprint). Note the service address, e.g. `https://plan-n-bid.onrender.com`.
2. **Netlify:** sign in with GitHub → **Add new project → Import an existing project** → GitHub →
   `Plan-n-bid`. Netlify reads `netlify.toml` (base `web`, publish `dist`) — leave those as they are.
3. Before deploying, add the environment variable **`API_ORIGIN`** = the Render address from step 1. Deploy.
4. Back on **Render**, set **`APP_URL`** to your Netlify address (e.g. `https://plan-n-bid.netlify.app`)
   so email links open the Netlify site. Render redeploys by itself.
5. Open the Netlify address → **Get started**.

The build stops with a clear message if `API_ORIGIN` is missing. Render's free plan sleeps when idle,
so the first request after a while can take ~30 s.
