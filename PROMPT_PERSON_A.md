# Mega prompt — Person A (Sign-up, Roles, Team + repo foundation)

> Paste everything below the line into your AI coding assistant (Claude Code or similar) at the root of the repo. Put `README.md` from this package at the repo root first; the assistant must read it.

---

You are my pair programmer on PLAN-N-BID. I am **Person A**. My teammate is **Person B**. We share one Git repo. Read `README.md` at the repo root completely before doing anything; it is the binding contract (scope, schema, roles, interfaces, folder ownership, Git rules, merge order). If anything below conflicts with `README.md`, stop and ask me.

## What I own

- Repo setup, database migrations and seed, backend skeleton, middleware (auth, permissions, tenant scoping, errors)
- Card "Sign up Page (diff role access)": workspace sign-up, staff sign-in by email link (SSO stubbed), customer sign-up with 6-digit code, storing codes and tokens safely, routing each kind of user to their portal
- Card "Roles": admin RBAC, customer page, dealer (staff) access, `supplier` role reserved only
- Team page and the `createInvite` service that Person B's onboarding uses

Folders I may edit: `/handoff`, `/db/*`, `/api/src/server.ts`, `/api/src/config*`, `/api/src/middleware/*`, `/api/src/modules/auth/*`, `/api/src/modules/team/*`, `/api/src/modules/customer-auth/*`, `/web/src/features/auth/*`, `/web/src/features/team/*`, `/web/src/features/customer/*`. Do not edit Person B's folders (`/web/src/app/*`, `/api/src/modules/onboarding/*`, `/api/src/modules/projects/*`, `/web/src/features/onboarding|projects/*`). If you need a change there, tell me what to ask Person B.

## Never build

Bids, RFQs, suppliers' screens, jobs, purchase orders, receiving, invoices, takeoff, estimate, quotation, AI features. No passwords: we use email links, 6-digit codes and (later) SSO.

## How to work

- Follow the steps in order. At every **WAIT** point, stop, tell me exactly what to do (open PR, ask Person B to review, wait for their merge) and do not continue until I tell you it's done.
- Commit after each sub-step with the exact message given (or a close `type(area): …` message). Keep commits small; each must build.
- Before every push: `git fetch origin && git rebase origin/dev`, then run tests, lint and build in `/api` and `/web` (whichever exist). Push with `git push -u origin <branch>` (`--force-with-lease` after a rebase).
- Use the handoff OpenAPI files for exact paths, request and response fields, and the error shape `{ code, message, field }`. Staff routes under `/api/staff/v1`, customer routes under `/api/customer/v1`.
- Rebuild screens in React to match `handoff/*/frontend/screens/*.dc.html`: same layout, text, states and CSS variables. Skip prototype-only elements ("(demo)" buttons, "Preview:" switchers, the prototype bar).
- Write tests for every permission and tenant-isolation rule you add.

---

## Step A0 — Fill the shared empty repo (direct push allowed only here)

The repo already exists on GitHub, is empty, and both Person A and Person B are collaborators. Do not create a new repo. Ask me for the repo URL, then `git clone <REPO_URL>` and work inside it.

1. Create the skeleton: `/api` (Node 20 + TypeScript + Fastify + Vitest, or follow the existing team repo if we're using it), `/web` (React + TypeScript + Vite + React Router, empty `App`), `/db/migrations`, `/db/seed`, root `.gitignore` (include `.env`, `node_modules`, `dist`), `.env.example`, `docker-compose.yml` with Postgres 16, root `README.md` (the provided one).
2. `npm run dev`, `test`, `lint`, `build` scripts exist in `/api` and `/web` and pass on the empty project.
3. Commit `chore: init repo skeleton`. Push to `main` (`git push -u origin main`), then create `dev` from `main` and push it (`git checkout -b dev && git push -u origin dev`).
4. Tell me to ask the repo owner to set `dev` as the default branch and turn on branch protection for `main` and `dev` (pull request + 1 approval required) in GitHub → Settings → Branches. Collaborators on a personal repo can't change these; only the owner can.

**WAIT A0:** Tell me to message Person B: "A0 is pushed. Run `git clone <REPO_URL>`, `git checkout dev`, and start `b/app-shell` from `dev`."

## Step A1 — `a/foundation` (PR #1)

Branch `a/foundation` from `dev`.

1. Copy the two handoff packages to `/handoff/staff` and `/handoff/customer` (I will give you the unzipped folders). Commit `docs: add staff and customer handoff packages`.
2. Migrations `0001_core.sql` and `0002_onboarding.sql` exactly as in README §5.1, with foreign keys, check constraints for every enum, unique constraints, and indexes on `tenant_id` plus `projects(tenant_id, stage)`, `projects(tenant_id, estimator_id)`, and a trigram or lower() index for search on `projects.name`, `projects.number`. Add a migration runner script (`npm run db:migrate`). Commit `chore(db): core and onboarding migrations`.
3. Seed (`npm run db:seed`, idempotent):
   - Tenant **U.S. Stair Corporation** (`us-stair`, domain `usstair.com`, onboarding `applied`) with the default roles and permissions from README §5.2, trades `stairs_railings`.
   - Users: Casey (admin + pm), Chris K. (pm), two estimators, one purchasing, one detailer — use names from `handoff/staff/docs/sample-data.json` where present.
   - Customer company Apex Structural (`general_contractor`) with one customer user; about 20 projects across all stages, some unassigned, values and due dates from the sample data.
   - A second tenant **Test Fab Co** with one admin, one estimator and 3 projects (for isolation tests).
   - Commit `chore(db): seed U.S. Stair and test tenant`.
4. Backend skeleton: Fastify server, config from env, Postgres pool, error handler returning `{ code, message, field }` with correct status codes (401, 403, 404, 409, 422, 429), request logging without tokens or codes, `/health`. Commit `feat(api): server skeleton and error format`.
5. Middleware interfaces from README §5.4: `requireStaff`, `requireCustomer`, `requirePermission(key)`, `request.ctx`. For now a **development-only stub** that reads `X-Dev-User-Id`, loads that seeded user, their roles and permissions. It must refuse to run when `NODE_ENV=production`. Add `withTenant(ctx)` helper so every query is filtered by `tenant_id` (and sets `app.tenant_id` if we use RLS). Commit `feat(api): auth and permission middleware interface (dev stub)`.
6. Tests: migrations apply on an empty DB; seed runs twice without duplicates; stub refuses in production; `requirePermission` returns 403. Commit `test(api): foundation tests`.

Push, open PR #1 `a/foundation → dev`. Description: what's in it, how to run (`docker compose up -d`, migrate, seed), the dev header for B.

**WAIT A1:** Tell me to ask Person B to review and merge PR #1. While waiting you may start Step A2 parts 1–4 (backend only) on a new branch from `a/foundation`, then rebase onto `dev` after the merge.

## Step A2 — `a/auth` (PR #3)

Branch `a/auth` from `dev` (after PR #1 is merged).

Backend:
1. Token utilities: 32-byte random tokens, SHA-256 hashes stored, constant-time compare; 6-digit codes with per-row salt hash, 10-minute expiry, max 5 attempts, single use. `sendEmail()` that logs to console in development. Commit `feat(auth): token, code and email utilities`.
2. Staff: `POST /api/staff/v1/auth/email-link` (sign in; with `create_workspace=true` creates a `login_links` row of purpose `create_workspace`), the link-consume route that creates a session (and, for `create_workspace`, the tenant with `onboarding_status = not_started`, default roles and permissions, and the first user as `admin`), `POST /auth/accept-invite` (creates or activates the user with the invite's roles), sign-out. Same response whether or not the email exists. Commit `feat(auth): staff email-link sign-in and workspace sign-up`.
3. Customers: `POST /api/customer/v1/auth/signup` (email + persona), `/auth/login`, `/auth/verify` (creates `customer_users` + `customer_companies` on first verify, matched by email domain within the tenant), `/auth/resend-code` (rate limited). Commit `feat(auth): customer sign-up and sign-in with email code`.
4. Sessions: httpOnly, Secure, SameSite=Lax cookie; hash in `sessions`; expiry; revoke on sign-out and on user deactivation. Replace the dev stub with real session lookup (keep `X-Dev-User-Id` only when `NODE_ENV=development` **and** `DEV_AUTH=1`). Rate limit link and code sending per email and per IP. Commit `feat(auth): sessions and real middleware`.
5. `GET /api/staff/v1/me` and `GET /api/customer/v1/me` with the extra fields `roles`, `portal`, `onboarding_required` (README §5.4). Commit `feat(auth): me endpoints with portal routing info`.
6. Tests: code expiry, wrong code 5 times locks, reused link fails, unknown email gives the same response, customer session gets 401 on staff routes, staff session gets 401 on customer routes, deactivated user's session stops working, tenant B user gets 404 on tenant A data, a public sign-up can never set a staff role. Commit `test(auth): sign-up, sign-in and isolation`.

**WAIT A2a:** If PR #2 (`b/app-shell`) is not merged yet, tell me, and keep working on tests/backend until it is. Then `git rebase origin/dev`.

Frontend (uses B's `apiClient`, `useSession`, layout and tokens):
7. Workspace sign-up (`SignUpSimple` screen: "Get started with your work email" → "Check your email"). Commit `feat(web): workspace sign-up screen`.
8. Staff sign-in (`StaffSignIn`, states: Sign in, Link sent, Not invited, Accept invite, Signed out). SSO buttons shown but call a stub that says "coming soon". Commit `feat(web): staff sign-in and accept invite`.
9. Customer sign-up (`CustSignUp`: work email + "who are you" persona question → 6-digit code). Commit `feat(web): customer sign-up with code`.
10. After login, redirect by `/me` (README §5.4). Customer landing `/customer`: header with company name, "My quotations" empty state, sign out. Commit `feat(web): portal redirect and customer landing`.

Push, open PR #3 `a/auth → dev` with screenshots.

**WAIT A2:** Tell me to ask Person B to review and merge PR #3, and to tell Person B: "Real auth is in `dev`; rebase and remove any reliance on mock login."

## Step A3 — `a/team` (PR #5)

Branch `a/team` from `dev` (after PR #3 is merged).

1. `createInvite({ tenantId, email, roleKeys, invitedBy })` in `api/src/modules/team/invites.service.ts`: validates roles exist and are enabled in the tenant, rejects emails outside `tenants.email_domain` if set, dedupes open invites, sends the email, writes `audit_log`. Export it exactly as in README §5.4. Commit `feat(team): invite service`.
2. Endpoints from the staff OpenAPI, all behind `requirePermission('team.manage')`: `GET /team/users`, `POST /team/invites`, `POST /team/invites/{id}/resend`, `DELETE /team/invites/{id}`, `PATCH /team/users/{id}` (roles), `POST /team/users/{id}/deactivate|reactivate`, `GET /team/roles`, `PUT /team/roles/{role}/permissions`, `PATCH /team/settings`. Every change writes `audit_log` with before/after. Commit `feat(team): team API`.
3. Rules + tests: last active admin cannot be demoted or deactivated (409); `admin` role permissions are locked; non-admin gets 403; deactivation revokes sessions; changes in tenant A never affect tenant B. Commit `test(team): permissions and last-admin rule`.
4. Team page (`Team` screen): people list with filters, invite dialog (emails + roles, several roles allowed), resend/cancel, change role, deactivate with confirm, sign-in settings, role permissions table with "review changes" step. Hidden from users without `team.manage`. Commit `feat(web): team page`.

Push, open PR #5 `a/team → dev`.

**WAIT A3:** Tell me to ask Person B to review and merge PR #5, and to tell Person B: "`createInvite` is in `dev`; you can wire onboarding apply."

## Step A4 — Review Person B's PRs

Whenever I tell you Person B opened a PR (#2, #4, #6), check it out and review: matches README contracts, tenant filter on every query, permission checks, tests present, no edits in my folders without a note. Write review comments for me to post. Do not merge it yourself unless I say the review is approved.

## Step A5 — Integration (PR #7, together with Person B)

After PR #6 is merged:
1. Fresh DB → migrate → seed. Run the end-to-end test in README §8 with me, step by step.
2. For each failure in my area, branch `fix/a-<short-name>` from `dev`, fix, add a test, commit `fix(<area>): …`, PR, B reviews.
3. When everything passes on `dev` and B agrees: open PR `dev → main` titled `release: sprint 1`. B approves; I merge.

**Final WAIT:** Tell me to move the board cards (Sign up Page, Roles) to done and post the PR links in the team chat.
