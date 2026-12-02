# PLAN N BID · Customer quotation flow — engineering handoff

This package is the clickable front-end prototype of the **customer side** of PLAN N BID (U.S. Stair), plus what the backend team needs to make it real.

Prototype live: https://claude.ai/artifact/RrTYUEffJigfEMKUhSK3HU
Package date: Nov 25, 2026 · Owner: TJ (product/design)

## What's in the package

| Path | What it is |
| --- | --- |
| `frontend/index.html` | Prototype shell: screen router, prev/next bar, light/dark toggle, and the small runtime that renders the screen files |
| `frontend/screens/*.dc.html` | One file per screen: markup, styles, and a `renderVals()` script with the screen's state and **hard-coded sample data** |
| `docs/SCREENS.md` | Screen-by-screen spec: purpose, fields, states, actions, the API calls each one needs |
| `docs/DATA-MODEL.md` | Tables and fields, status values, relationships |
| `docs/openapi.yaml` | API contract (OpenAPI 3.1) for every customer-facing call |
| `docs/sample-data.json` | The sample data the screens show today, as JSON fixtures shaped like the API responses |
| `docs/EVENTS.md` | Emails and notifications, background jobs, and what happens on the U.S. Stair side after each customer action |

## Run the prototype locally

Any static server works. From this folder:

```
cd frontend
python3 -m http.server 8080
# open http://localhost:8080/index.html#upload-plan
```

Routes (hash): `#sign-up`, `#upload-plan`, `#review-components`, `#scope-call`, `#receive-quotation`, `#my-quotations`, `#decide`.

## How the prototype is built (read before reusing code)

- **It is a design prototype, not production code.** Use it as the visual and behavioural spec. The production front end should be rebuilt in the team's framework (e.g. React/Next.js) using the same layout, copy, states and design tokens.
- Each `.dc.html` has three parts: `<helmet>` (styles), the markup with `{{placeholders}}`, `<sc-for>` loops and `<sc-if>` conditions, and a `<script type="text/x-dc">` with `renderVals()`. `renderVals()` returns every value the markup uses. **That return object is the screen's view model**: every key in it is something the API must supply or the UI must compute.
- All data is sample data hard-coded in `renderVals()`. Values in `[brackets]` are unconfirmed with U.S. Stair.
- Design tokens (colours, type) are CSS variables at the top of each screen (`--ink`, `--paper`, `--green`, `--orange`, `--sel`, …). Dark theme by default; `.light` switches.
- `Intake-3nic` ("Scope call & assign estimator") is a **U.S. Stair staff** screen included to show the hand-off; it is not shown to customers.

## The flow

1. **Sign up** (`CustSignUp`): work email + one "who are you" question → 6-digit email code → account created.
2. **Upload plan** (`PortalRequest-6ua8`): drop full drawing sets, project name, date needed, job site, what to price, delegated design, restricted-project flag.
3. **Review & send** (`PortalUpload-bjzg`): customer sees what AI found (stairs, rails, missing sheets), answers open items, sends. Confirmation: "Your request has been sent… we'll notify you when an estimator is assigned."
4. *(staff)* **Scope call & assign estimator** (`Intake-3nic`).
5. **Quotation in progress** (`PortalStatus-1r6z`): timeline of the request.
6. **My quotations** (`CustQuotes`): every request with status; open one to decide.
7. **Decide** (`CustAccept`): read the quotation, accept (with optional PO number), request a revision, or decline. Also works from a guest link without an account.

## Suggested build order (customer side)

1. Auth (email code), companies, users → **Sign up**
2. Projects/requests + file upload to object storage → **Upload plan**
3. Status timeline + list → **My quotations**, **Quotation in progress**
4. Quotation read + decision → **Decide** (incl. guest link)
5. AI "components found" → **Review & send** (can ship first as "files received", AI later)

## Open questions (confirm with U.S. Stair)

- File size limit per upload and the `[bids inbox]` email address for drawings sent by email.
- Whether erection is included, escalation threshold `[5%]`, quotation validity period.
- Who is notified on accept/decline (Chris K. and who else).
- Restricted/government projects: storage location and who may open files.
