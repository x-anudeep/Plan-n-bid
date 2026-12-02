# Data model — customer quotation flow

Postgres. Every table has `id` (uuid), `created_at`, `updated_at`. Every row that belongs to a fabricator carries `tenant_id` (the fabricator, e.g. U.S. Stair) so the product can serve more than one fabricator. Customers belong to a **customer company** inside a tenant.

## Tables

### tenants
The fabricator using PLAN N BID. `name` (U.S. Stair Corporation), `slug`, `bids_inbox_email`, `settings` (jsonb: upload limit, quotation validity days, notification recipients).

### customer_companies
`tenant_id`, `name` (Apex Structural), `email_domain` (apexstructural.com), `persona` (enum below).

### customer_users
`tenant_id`, `customer_company_id`, `email` (unique per tenant), `name`, `persona`, `status` (`invited` | `active` | `disabled`), `last_login_at`.

### auth_codes
`email`, `code_hash`, `expires_at` (10 min), `attempts`, `used_at`.

### invites
`customer_company_id`, `email`, `invited_by`, `token_hash`, `expires_at`, `accepted_at`.

### requests  (a quotation request = a project from the customer's view)
| Field | Type | Notes |
| --- | --- | --- |
| tenant_id, customer_company_id, created_by | fk | |
| number | text | Human id, e.g. `B-2611`, sequential per tenant |
| project_name | text | |
| needed_by | date | |
| job_site | text | |
| price_scope | text[] | `stairs`, `guards_handrails`, `ladders`, `misc_metals` |
| delegated_design | enum | `yes`, `no`, `not_sure` |
| restricted | enum | `yes`, `no`, `not_sure` — if not `no`, AI reading is skipped and files are staff-only |
| status | enum | see below |
| estimator_id | fk → staff user | set by U.S. Stair |
| source | enum | `portal`, `email`, `staff` |
| submitted_at | timestamptz | |

### request_files
`request_id`, `kind` (`drawings`, `spec`, `addendum`, `other`), `file_name`, `size_bytes`, `page_count`, `storage_key`, `version`, `uploaded_by`, `status` (`uploading`, `processing`, `ready`, `failed`).

### components  (what AI found, shown on Review & send)
`request_id`, `kind` (`stair`, `rail_system`, `ladder`, `other`), `name` ("Stair 1 · egress, 4 flights"), `found_in` ("Section 2 on A-501"), `status` (`ai_read`, `needs_review`, `scope_question`), `sheet_refs` (text[]).

### open_items
`request_id`, `component_id` (nullable), `title` ("Stair 3 needs a section sheet"), `detail`, `options` (jsonb list), `answer` (`upload`, `addendum`, `allowance`, free text), `answered_by`, `answered_at`, `status` (`open`, `answered`, `closed`).

### request_notes
`request_id`, `author_type` (`customer`, `staff`), `author_id`, `body`.

### timeline_events
`request_id`, `type` (`plans_received`, `estimator_assigned`, `pricing_started`, `quotation_sent`, `revision_requested`, `decision`), `occurred_at` or `expected_at`, `label`, `visible_to_customer` (bool).

### quotations
`request_id`, `number` (Q-2611), `version` (1, 2…), `status` (`draft`, `sent`, `accepted`, `revision_requested`, `declined`, `expired`, `superseded`), `total` (numeric), `valid_until`, `assumptions` (text[]), `exclusions` (text[]), `terms` (text[]), `sent_at`, `guest_token_hash`.

### quotation_lines
`quotation_id`, `sort`, `item` ("Stair 1"), `description`, `price`.

### decisions
`quotation_id`, `decision` (`accept`, `revise`, `decline`), `po_number`, `message`, `decided_by` (customer user or guest email), `via` (`account`, `guest_link`), `ip`, `decided_at`.

### notifications
`recipient` (email / user id), `template`, `request_id`, `sent_at`, `status`.

## Enums

- **persona:** `general_contractor`, `erector_fabricator`, `owner_developer`, `architect_engineer`, `subcontractor_other`, `other`.
- **request.status:** `draft` → `reading` (AI) → `review` (customer checks) → `submitted` → `estimator_assigned` → `pricing` → `quotation_ready` → `accepted` | `revision_requested` → (`quotation_ready` again) | `declined` | `expired`.

## Customer-visible status labels

| status | Label on My quotations |
| --- | --- |
| draft | Draft |
| reading, review | Waiting for you to check |
| submitted, estimator_assigned, pricing | Being priced |
| quotation_ready | Quotation ready |
| revision_requested | Revision requested |
| accepted | Accepted |
| declined | Declined |
| expired | Expired |

## Access rules

- A customer user sees only requests of their own `customer_company_id`.
- Teammates in the same customer company see the same requests.
- Guest link tokens give read + decide on one quotation version only; they expire with `valid_until`.
- Restricted requests: files readable by staff only, never sent to AI services.
