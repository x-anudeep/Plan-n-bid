# Mega prompt — Person B (Business-driven data modeling + Projects page + frontend shell)

> Paste everything below the line into your AI coding assistant (Claude Code or similar) inside your clone of the shared repo. `README.md` is at the repo root after Person A's first push; the assistant must read it.

---

You are my pair programmer on PLAN-N-BID. I am **Person B**. My teammate is **Person A**. We share one GitHub repo (it already exists and we're both collaborators). Read `README.md` at the repo root completely before doing anything; it is the binding contract (scope, schema, roles, interfaces, folder ownership, Git rules, merge order). If anything below conflicts with `README.md`, stop and ask me.

## What I own

- Frontend app shell: router, layout and navigation, theme tokens, API client with mock mode, `useSession`, `RequirePermission`
- Card "Business-Driven Software Data Modeling": an onboarding questionnaire that asks about the company and then generates that company's roles, permissions, planned logins, trades, settings and custom fields
- Card "Backend Projects page": list, search, filters, assigning projects (natural-language search later), plus Home, All projects, My projects, New project screens

Folders I may edit: `/web/src/app/*`, `/web/src/features/onboarding/*`, `/web/src/features/projects/*`, `/api/src/modules/onboarding/*`, `/api/src/modules/projects/*`. Do not edit Person A's folders (`/db/*`, `/api/src/middleware/*`, `/api/src/modules/auth|team|customer-auth/*`, `/web/src/features/auth|team|customer/*`). If I need a schema change, add a **new** numbered migration file in my PR and say so in the PR description; never edit a merged migration.

## Never build

Bids, RFQs, suppliers, jobs, purchase orders, receiving, invoices, takeoff, estimate, quotation, AI features, natural-language search. Hide the "Open job" button on the projects list.

## How to work

- Follow the steps in order. At every **WAIT** point, stop, tell me exactly what to do (open PR, ask Person A to review, wait for their merge) and do not continue until I tell you it's done.
- Commit after each sub-step with the given message (or a close `type(area): …` message). Small commits; each must build.
- Before every push: `git fetch origin && git rebase origin/dev`, then tests, lint and build in `/api` and `/web`. Push with `git push -u origin <branch>` (`--force-with-lease` after a rebase).
- Use `handoff/staff/docs/openapi.yaml` for exact paths and fields, staff routes under `/api/staff/v1`, error shape `{ code, message, field }`.
- Rebuild screens in React to match `handoff/staff/frontend/screens/*.dc.html` (layout, text, states, CSS variables). The object returned by `renderVals()` in each file is what the screen needs from the API. Skip prototype-only elements.
- Every backend query must filter by `request.ctx.tenantId` (use A's `withTenant` helper). Write tests for every permission and tenant-isolation rule.

---

## Step B0 — Get the repo

**WAIT B0:** Wait until Person A says A0 is pushed. Then `git clone <REPO_URL>`, `git checkout dev`, read `README.md`.

## Step B1 — `b/app-shell` (PR #2) — runs in parallel with A's PR #1

Branch `b/app-shell` from `dev`. Frontend only, so it doesn't depend on A's backend.

1. Theme: copy the CSS variables (`--ink`, `--paper`, `--green`, `--orange`, `--sel`, …) and fonts from the handoff screens into `web/src/app/theme.css`; dark by default, `.light` toggle. Commit `feat(web): theme tokens from handoff`.
2. Layout: app frame and navigation matching the staff screens (Home, Projects, My projects, Team; Team only with `team.manage`), signed-in user menu with sign out, a separate minimal layout for auth pages and the customer portal. Commit `feat(web): app layout and navigation`.
3. API client: `apiClient.staff` and `apiClient.customer` (base URLs `/api/staff/v1`, `/api/customer/v1`, cookies included, JSON, maps `{ code, message, field }` errors to a typed error, 401 → redirect to sign-in). Mock mode `VITE_MOCK=1` answers from `handoff/*/docs/sample-data.json`. Commit `feat(web): API client with mock mode`.
4. Session: `useSession()` from `GET /me` (`user`, `roles`, `permissions`, `tenant`, `portal`, `onboardingRequired`), `<RequirePermission perm>`, `<RequireStaff>`, `<RequireCustomer>`, and the post-login redirect rules from README §5.4. In mock mode let me pick a seeded user from a dev-only menu. Commit `feat(web): session hook and route guards`.
5. Routes from README §5.4 with placeholder pages for A's screens (`/signup`, `/signin`, `/accept-invite`, `/customer/signup`, `/customer`, `/team`) and mine. Commit `feat(web): routes`.
6. Tests: guards redirect correctly; error mapping; mock mode loads sample data. Commit `test(web): shell tests`.

Push, open PR #2 `b/app-shell → dev` with screenshots.

**WAIT B1:** Tell me to ask Person A to review and merge PR #2. Also wait until A's PR #1 (`a/foundation`) is merged before Step B2.

## Step B2 — `b/projects` (PR #4)

Branch `b/projects` from `dev` (after PR #1 and PR #2 are merged). Until A's PR #3 is merged, test the backend with the dev header `X-Dev-User-Id` (seeded users) as README §5.4 describes.

Backend (`api/src/modules/projects`):
1. `GET /projects` with `q` (search number, name, customer company name; case-insensitive), `stage`, `estimator` (`me`, a user id, or `unassigned`), cursor pagination (stable sort: `due_at`, then `id`), `limit` (default 25, max 100). Users with `projects.manage` see all; others only `estimator_id = me`. Response items shaped like `Project` in the OpenAPI (`value`, `value_is_estimate`, `open_items`, `next_step`, estimator name). Commit `feat(projects): list with search, filters and paging`.
2. `PATCH /projects/{id}` for `{ estimator_id }` (and editable fields in `ProjectInput`): requires `projects.manage`; the estimator must be an active user in the same tenant with the `estimator` or `pm` role; writes `activity` and `audit_log`; `null` unassigns. Project in another tenant → 404. Commit `feat(projects): assign and update`.
3. `GET /home`: counts (new unassigned, due this week, waiting on customer, quoted value awaiting decision, accepted last 30 days), the "Assign new projects" list, each estimator's open-project count. Commit `feat(projects): home endpoint`.
4. `POST /projects` (number generated per tenant, e.g. next `B-####`, safe under concurrent inserts), customer search/create via `GET/POST /customers`, file metadata via `POST /projects/{id}/files` (store files on local disk in dev behind one storage function; size limit from `tenants.settings`). `POST /projects/{id}/notify-customer` just calls the email function. Commit `feat(projects): create project, customers, files`.
5. `GET /projects/export` (CSV, same filters as the list, same visibility rules). Commit `feat(projects): CSV export`.
6. Keep search behind `q` in one function `searchProjects(ctx, filters)` so natural-language search can replace it later. Add a code comment saying so.
7. Tests: filters combine; paging returns no duplicates or gaps; estimator without `projects.manage` sees only own projects and gets 403 on assign; can't assign a user from another tenant or a deactivated user; tenant B gets 404 on tenant A's project; CSV respects visibility. Commit `test(projects): visibility, filters, assignment`.

Frontend (`web/src/features/projects`):
8. Home (`Home-ba9t`): counts, "Assign new projects" list with Assign… dropdown showing each estimator's open count, Undo. Commit `feat(web): home screen`.
9. All projects (`Projects-d4en-6x75-v5dy`): counts, search box (debounced, in the URL query), estimator and stage filters, table, Assign… dropdown for users with `projects.manage`, Export CSV, "+ New project". No "Open job" button. Commit `feat(web): all projects screen`.
10. My projects (`MyProjects-862u`): `GET /projects?estimator=me`, counts by step. Commit `feat(web): my projects screen`.
11. New project (`NewProject`): Customer, Drawings, Project, Estimator, Let the customer know, Created summary. Skip the "paste email → AI fills fields" part (leave a disabled section "coming later"). Commit `feat(web): new project screen`.

**WAIT B2a:** If A's PR #3 (`a/auth`) has been merged, rebase on `dev`, switch the screens from mock login to real login, and re-test. If not, open PR #4 anyway with mocks and note it.

Push, open PR #4 `b/projects → dev` with screenshots.

**WAIT B2:** Tell me to ask Person A to review and merge PR #4.

## Step B3 — `b/onboarding` (PR #6)

Branch `b/onboarding` from `dev` (after PR #4 is merged).

**Principle:** every company uses the same tables. Onboarding writes config rows only (`tenant_roles`, `role_permissions`, `tenant_trades`, `planned_seats`, `custom_field_definitions`, `tenants.settings`). Never create tables per company.

Questions (keys in brackets; store each answer in `onboarding_answers`):

| # | Question | Key | Generates |
|---|---|---|---|
| 1 | Company name and email domain | `company` | `tenants.name`, `email_domain` |
| 2 | Do your staff use Microsoft 365 or Google Workspace? | `sign_in` | `sso_provider`, `email_link_enabled` |
| 3 | Which trades do you price? (stairs & railings, windows, ladders, misc metals, other) | `trades` | `tenant_trades`, price-scope options |
| 4 | Which jobs exist in your company, and how many people do each? (estimating, project management, purchasing, detailing, sales) | `team_size` | enabled `tenant_roles`, number of `planned_seats` per role |
| 5 | Names and work emails for each person (optional now) | `people` | `planned_seats` name/email |
| 6 | Does anyone do more than one job? Who? | `multi_role` | several `role_keys` on a seat |
| 7 | Who approves quotations before they're sent? | `quote_approver` | `quotations.send` only on that role (or admin) |
| 8 | Who approves purchase orders, and above what amount? | `po_approval` | `settings.po_approval_limit`, approver role |
| 9 | Is detailing done in-house or by an outside firm? | `detailing` | `detailer` role enabled or disabled |
| 10 | Who are your customers? (GCs, erectors, owners, architects/engineers, other) | `customer_types` | customer persona options |
| 11 | How long is a quotation valid? Max upload size? | `policies` | `settings.quotation_validity_days`, `settings.upload_limit_mb` |
| 12 | Do you take restricted or government projects? Who may open their files? | `restricted` | `settings.restricted_projects`, allowed roles |
| 13 | Any extra fields you track on every project? (name + type) | `custom_fields` | `custom_field_definitions` |

Backend (`api/src/modules/onboarding`), all behind `requirePermission('team.manage')`:
1. `GET /onboarding` (questions with current answers, status), `PUT /onboarding/answers/{key}` (validate each answer with a schema; save; set `onboarding_status = in_progress`). Keep the question list in code as versioned data (`questions.v1.ts`). Commit `feat(onboarding): questions and answers API`.
2. `buildTenantConfig(answers) → TenantConfig`: a **pure function** (no database) returning roles, permissions per role, trades, planned seats, settings and custom fields. Start from the defaults in README §5.2 and apply the answers. Commit `feat(onboarding): config generator`.
3. Unit tests for the generator: 2 estimators + 1 PM → 3 seats; one person PM + estimator → one seat with two roles; outside detailing → no detailer role; PO limit lands in settings; admin always keeps every permission; same answers → same output. Commit `test(onboarding): generator rules`.
4. `GET /onboarding/preview`: the generated config plus a diff against the current config (roles added/removed, permission changes, seats new/unchanged). Commit `feat(onboarding): preview with diff`.

**WAIT B3a:** Before the apply step, A's PR #5 (`a/team` with `createInvite`) must be merged. If not, keep working on the wizard screen (steps 7–8) and come back.

5. `POST /onboarding/apply`: in **one transaction**: upsert roles, permissions, trades, custom fields, settings; create `planned_seats`; call A's `createInvite` for each seat with an email (after commit, so a failed email doesn't roll back the config); save `onboarding_applies`; set `onboarding_status = applied`. Re-applying is safe: never deletes or deactivates existing users, never removes the last admin, doesn't duplicate invites. Commit `feat(onboarding): apply config`.
6. Tests: apply twice → no duplicates; changed answers → only the diff is applied; non-admin gets 403; tenant isolation. Commit `test(onboarding): apply is idempotent and safe`.

Frontend (`web/src/features/onboarding`; there's no handoff screen for this, so follow the handoff's look: same tokens, type, one green primary action per screen):
7. Wizard: one step per question group (Company · Sign-in · Trades · Team · People · Approvals · Customers · Policies · Custom fields), progress bar, back/next, autosave each answer, resume where you left off. Commit `feat(web): onboarding wizard`.
8. Review screen: the generated setup in plain words ("You'll have 3 logins: …", roles and what each can do, settings), the diff when re-running, "Apply and send invites" (the green action). After apply → `/home`. Commit `feat(web): onboarding review and apply`.

Push, open PR #6 `b/onboarding → dev` with screenshots.

**WAIT B3:** Tell me to ask Person A to review and merge PR #6.

## Step B4 — Review Person A's PRs

Whenever I tell you Person A opened a PR (#1, #3, #5), check it out and review: matches README contracts, codes and tokens only stored as hashes, tenant filter everywhere, permission checks, tests present, no edits in my folders without a note. Write review comments for me to post. Do not merge it unless I say the review is approved.

## Step B5 — Integration (PR #7, together with Person A)

After PR #6 is merged:
1. Fresh DB → migrate → seed. Run the end-to-end test in README §8 with me, step by step.
2. For each failure in my area, branch `fix/b-<short-name>` from `dev`, fix, add a test, commit `fix(<area>): …`, PR, A reviews.
3. When everything passes, A opens `dev → main` (`release: sprint 1`); I review and approve.

**Final WAIT:** Tell me to move the board cards (Business-Driven Software Data Modeling, Backend Projects page) to done and post the PR links in the team chat.
