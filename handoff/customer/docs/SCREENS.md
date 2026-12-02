# Screens — customer quotation flow

Each section: route · file · purpose · fields · states · actions · API.
"View model" = the keys `renderVals()` returns in the screen file.

---

## 1. Sign up — `#sign-up` · `CustSignUp.dc.html`

**Purpose:** create a customer account with a work email and one question about who they are.

**Fields**
| Field | Type | Rules |
| --- | --- | --- |
| Work email | email | Required. Valid format. Free providers (gmail, yahoo, outlook, hotmail, icloud, aol) are rejected with "Use your company email, so your team can share quotations." |
| Which best describes you? | single choice | Required. General contractor · Steel erector or fabricator · Owner or developer · Architect or engineer · Subcontractor, other trade · Something else |
| Code | 6 digits | Sent by email, valid 10 minutes |

**States:** `email` (step 1 of 2) → `code` (step 2 of 2) → `done` ("Your account for {company} is ready").
Company name is derived from the email domain until the user edits it.

**Actions**
- Sign up → `POST /auth/signup` → sends code.
- Verify email → `POST /auth/verify` → returns session.
- Send a new code → `POST /auth/resend-code`.
- Invite a teammate (done state) → `POST /company/invites`.
- "Already have an account? Sign in" → `POST /auth/login` (same code flow).

---

## 2. Upload plan — `#upload-plan` · `PortalRequest-6ua8.dc.html`

**Purpose:** send full drawing sets for a quotation. "No need to pick out pages."

**Fields**
| Field | Type | Rules |
| --- | --- | --- |
| Drawings | PDF files, multiple | Required. Size limit `[TBD]` each. Plans, specs, addenda. |
| Project name | text | Required |
| Quotation needed by | date | Required |
| Job site | text (address/city) | Required |
| What should we price? | multi-select | Stairs · Guard & handrails · Ladders · Other misc. metals |
| Delegated design? | single choice | Yes · No, fully designed · Not sure |
| Government or restricted project? | single choice | Yes · No · Not sure. If Yes/Not sure: **no automatic AI reading**, staff-only file access |

**States:** empty · files uploading (progress per file) · ready ("2 files ready · 243 pages") · saved draft.

**Actions**
- Choose/drop files → `POST /requests/{id}/files` (pre-signed upload URL), then `PUT` to storage, then `POST /requests/{id}/files/{fileId}/complete`.
- Save for later → `PATCH /requests/{id}` with `status=draft`.
- Upload and continue → `POST /requests/{id}/submit-files` → AI reading job starts (unless restricted) → go to Review & send.
- First visit creates a draft: `POST /requests`.

Note on screen: "Prefer email? Send drawings to [bids inbox]. They land here automatically." → inbound email pipeline (see EVENTS.md).

---

## 3. Review & send — `#review-components` · `PortalUpload-bjzg.dc.html`

**Purpose:** the customer checks what AI found before anything is priced.

**Shows**
- Header: project, files, pages; summary "3 stairs found. Stair 3 needs a sheet."
- Counts: stairs on the plans · rail systems · stair & rail sheets · missing sheets.
- Components found: name, where found ("Section 2 on A-501"), status `AI read` | `Needs review` | `Ours or by others?`.
- Open item card, e.g. "Stair 3 needs a section sheet" with three answers: Upload the sheet · It's coming in an addendum · Price it as an allowance.
- "Something's missing? Tell us" → free-text note.

**States:** `reading` (AI job running — show "We're reading your plans, about [10] minutes"), `review`, `sent` (confirmation).

**Sent confirmation copy:** "Your request has been sent. We'll notify you by email as soon as an estimator is assigned, usually within one business day. You'll get another email when your quotation is ready." Shows project, drawings, notification email, still-open items. Buttons: Go to My quotations · Send another request.

**Actions**
- Load → `GET /requests/{id}/components` (poll or websocket while `reading`).
- Answer an open item → `POST /requests/{id}/open-items/{itemId}/answer`.
- Tell us something's missing → `POST /requests/{id}/notes`.
- Send for quotation → `POST /requests/{id}/send` → status `submitted`, U.S. Stair notified.

---

## 4. (Staff) Scope call & assign estimator — `#scope-call` · `Intake-3nic.dc.html`

Internal U.S. Stair screen, shown only to explain the hand-off. Suggests an estimator by load and history. On assign: request status → `estimator_assigned`, customer gets the "estimator assigned" email. Belongs to the staff app, not the customer API.

---

## 5. Quotation in progress — `#receive-quotation` · `PortalStatus-1r6z.dc.html`

**Purpose:** show where the request is.

**Timeline events** (each with time or estimate): Plans received · Scope confirmed, {estimator} assigned · Takeoff and pricing (in progress) · Quotation v1 sent (est. date) · Your decision.
Marks: done ✓ · in progress ● · estimated ○.

**Actions:** `GET /requests/{id}` (includes `timeline[]`). Questions from the estimator, if any, appear here (`GET /requests/{id}/questions`, `POST …/questions/{qid}/answer`).

---

## 6. My quotations — `#my-quotations` · `CustQuotes.dc.html`

**Purpose:** all of the company's requests, newest first.

**Row:** project name, request id (B-2611), scope ("3 stairs + rails"), sent date, files ("2 files · 243 pages"), status pill, sub-line ("v1 sent Nov 13 · decide by Dec 13"), value, call to action.

**Statuses and CTA**
| Status | Pill | CTA |
| --- | --- | --- |
| Being priced | orange ● | See progress (expands timeline + note) |
| Quotation ready | blue ■ | Review and decide → Decide screen |
| Revision requested | orange ● | See progress |
| Accepted | green ✓ | Details (expands: versions, job number, next step) |
| Declined / Expired | grey | Details |

**Actions:** `GET /requests?scope=company&sort=-sent_at`.

---

## 7. Decide — `#decide` · `CustAccept.dc.html`

**Purpose:** read U.S. Stair's quotation and decide. Works signed in **or** from a guest link (no sign-up).

**Shows:** quotation number and version (Q-2611 v1), valid until, customer and contact, line items (item, description, price), total, assumptions, not included / terms.

**Decision form**
| Field | Rules |
| --- | --- |
| PO or subcontract number | Optional |
| "I accept Quotation v1 for $186,400 with these assumptions and exclusions" | Checkbox, required to accept |

**Actions**
- Accept → `POST /quotations/{id}/decision` `{decision:"accept", po_number}` → "Thank you. The work is awarded to U.S. Stair." with timestamp. U.S. Stair side: estimator notified, project → Awarded, AI drafts the job.
- Request a revision → `{decision:"revise", message}` → "Revision requested. U.S. Stair will send Quotation v2."
- Decline → `{decision:"decline", reason}`.
- Guest link: `GET /q/{token}` returns the same quotation; decisions post with the token.

The "Meanwhile at U.S. Stair" panel and "Undo (demo)" are prototype-only; do not build.
