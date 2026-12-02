# Data model — U.S. Stair end-to-end (staff side)

Postgres. Every table: `id` uuid, `created_at`, `updated_at`, and `tenant_id` (the fabricator) unless noted. Every query is filtered by the caller's tenant. Customer-side tables (customer users, decisions, guest links) are in the customer package and share `customer_companies`, `projects`/`requests` and `quotations`.

## 1. Tenant, users, access

| Table | Key fields |
| --- | --- |
| tenants | name, slug, email_domain, sso_provider (`microsoft`/`google`), email_link_enabled, session_office_days (14), session_tablet_idle_min (30), settings jsonb (PO approval limit, quotation validity, upload limit, bids inbox) |
| users | email, name, role (`admin`, `pm`, `purchasing`, `detailer`), sign_in_method (`sso`/`email_link`), status (`invited`, `active`, `deactivated`), last_sign_in_at |
| role_permissions | role, permission, allowed (bool). Permissions: `projects.manage`, `takeoff_estimate`, `quotations.send`, `bids_pos`, `detailing_receiving`, `prices.view`, `team.manage` |
| invites | email, role, invited_by, token_hash, expires_at, accepted_at, cancelled_at |
| audit_log | actor_id, action, entity_type, entity_id, before jsonb, after jsonb, at |

## 2. Customers and projects

| Table | Key fields |
| --- | --- |
| customer_companies | name, email_domain, contacts (or `customer_contacts` table) |
| projects | number (B-2611), name, customer_company_id, contact, job_site, due_at, trade (`stairs_railings`, `windows`…), price_scope[], delegated_design, restricted (`yes/no/not_sure`), source (`portal`, `email`, `staff`), stage (see enums), estimator_id, received_at, quoted_value, awarded_at |
| project_files | project_id, kind (`drawings`, `spec`, `addendum`), file_name, size, page_count, storage_key, version, status |
| sheets | file_id, page_no, sheet_number (A-501), title, revision, trade_relevant (bool), kind (`plan`, `section`, `detail`, `schedule`, `spec`), thumbnail_key |
| activity | project_id, actor_id, verb, detail, at |

## 3. Takeoff

| Table | Key fields |
| --- | --- |
| takeoff_items | project_id, number (01…), title ("Stringers, Stair 2"), item_type (`flight`, `stringer`, `tread`, `landing`, `guard`, `handrail`, `embed`, …), values jsonb (risers, height, shape, length, count…), sheet_id, x_pct, y_pct (pin position), source_sheet_id (when read on another sheet), ai_state (`ai_read`, `needs_review`, `read_cleanly`), status (`open`, `verified`, `edited`, `assumption`, `allowance`), verified_by, verified_at |
| item_edits | item_id, field, ai_value, new_value, by, at |
| flags | project_id, item_id, kind (`code_limit`, `missing_sheet`, `missing_value`, `new_type`, `mismatch`), message, suggested_fix, status (`open`, `fixed`, `dismissed`), dismiss_reason |
| takeoff_lines | project_id, number, name, configuration, quantity, unit, weight_lb, used_on[], tags[], status, included (bool) |
| takeoff_line_items | line_id, item_id (which items roll into a line) |
| estimate_scope_rules | project_id, mode (`line`, `tag`, `sheet`), key, included |
| scope_items | project_id, name, note, source, who (`ours`, `by_others`, `excluded`), zone (sheet_id, x, y, w, h), ai_suggested (bool) |
| scope_standards | tenant-level reusable scope lines |
| spec_notes | project_id, field (`grade`, `finish`, `railing_loads`, `engineering`, `treads`, `welding`, `submittals`), value, section, page, conflict (text, nullable) |
| customer_questions | project_id, number (Q1…), text, source, sheet_id + zone, status (`draft`, `sent`, `answered`), answer, sent_at, answered_at |

## 4. Estimate and pricing

| Table | Key fields |
| --- | --- |
| assemblies | tenant, item_type, name, version, components jsonb: [{component, cost_type (`material`, `labor_shop`, `labor_field`, `subcontract`, `equipment`), formula (e.g. `length_lf * 20.7 * (1 + waste)`), unit}] |
| price_book | tenant, item_key (shape/size/grade or service), unit, rate, source (`quote`, `po`, `manual`, `import`), source_ref, supplier_id, effective_at |
| labor_rates | tenant, kind (`shop`, `field`), rate_per_hour, effective_at |
| estimates | project_id, version, overhead_pct, margin_pct, direct_cost, price, status |
| estimate_lines | estimate_id, takeoff_line_id, assembly_id |
| estimate_components | estimate_line_id, component, cost_type, quantity, unit, unit_cost, rate_source (text, e.g. "Desert Steel quote, Nov 18"), extended_cost, overridden_by |
| estimate_imports | estimate_id, file_key, diff jsonb, status (`pending`, `applied`, `cancelled`) |

## 5. Quotations

| Table | Key fields |
| --- | --- |
| quotations | project_id, number (Q-2611), version, status, total, valid_until, assumptions[], exclusions[], terms[], sent_at, guest_token_hash |
| quotation_lines | quotation_id, item, description, price |
| decisions | (customer package) quotation_id, decision, po_number, decided_by, at |

## 6. Bids (supplier pricing)

| Table | Key fields |
| --- | --- |
| suppliers | name, emails, sells_groups[] (`chan`, `plate`, `pipe`, `bar`, `tread`, `galv`, `other`), reply_time_note |
| bids | number, title, source (`projects`, `upload`, `paste`, `copy`), price_type (`budget`, `firm`), due_at, status (`draft`, `sent`, `comparing`, `awarded`, `closed`) |
| bid_projects | bid_id, project_id (0..n — linking is optional) |
| bid_lines | bid_id, name, quantity, unit, group, in_stock (bool), flag, job_split jsonb ({project_id: qty}) |
| rfqs | bid_id, supplier_id, number (RFQ-3007-A), guest_token_hash, sent_at, reply_status (`waiting`, `form`, `pdf_ai_read`, `email_pdf`), reminder_at |
| supplier_quotes | rfq_id, bid_line_id, unit_price, total, valid_until, note, source (`form`, `ai_read`) |
| awards | bid_line_id, supplier_id, supplier_quote_id |

## 7. Jobs (after award)

| Table | Key fields |
| --- | --- |
| jobs | number (J-2611), project_id, quotation_id, contract_value, material_budget, need_date, pm_id, detailer_id (or outside firm), purchasing_id, step (`opened`, `detailing`, `purchasing`, `receiving`, `invoicing`, `closed`), waiting_on |
| schedule_of_values | job_id, line, description, value |
| rfis | job_id, number, question, to, status, answer, asked_at, answered_at |
| material_releases | job_id, stairs[], released_at, lines jsonb, diff_vs_takeoff jsonb, sent_to_purchasing_at |
| purchase_orders | number (PO-4471), job_id, supplier_id, status (`draft`, `needs_approval`, `approved`, `issued`, `acknowledged`, `partially_received`, `received`, `closed`), total, freight, terms, approved_by, issued_at, promised_ship_at |
| po_lines | po_id, material, qty, unit, unit_price, vendor_qty, vendor_ship_at |
| po_changes | po_id, line_id, description, amount, status (`open`, `accepted`, `rejected`) |
| receipts | po_id, received_at, received_by, packing_slip_key, status (`open`, `exceptions`, `released`) |
| receipt_lines | receipt_id, po_line_id, qty_received, heat_number, grade, mill, cert_key, cert_status (`matched`, `unreadable`, `missing`) |
| invoices | po_id, number (INV-88213), total, file_key, status (`received`, `matched`, `approved`, `partially_held`, `paid`) |
| invoice_lines | invoice_id, po_line_id, amount, match (`match`, `not_received`, `price_diff`) |
| invoice_approvals | invoice_id, approved_amount, hold_amount, hold_reason, approved_by |

## Enums

- **project.stage:** `new` → `takeoff` → `estimate` → `quotation_sent` → `awarded` | `lost` | `revision_requested`.
- **AI pin colours:** `needs_review` orange, `ai_read` blue/neutral, `verified` green, `edited` green.

## Rules

- Restricted projects: files never sent to AI; staff-only access; the UI shows "Restricted · manual".
- Every AI value stores its source (sheet + position, spec section + page) and confidence; edits keep the original AI value.
- Estimate edits apply to that estimate only; "Save to library" updates the assembly or price book (versioned).
- Costs split back to jobs from multi-project bids by quantity share (`job_split`).
- PO approval: total over tenant limit requires an approver with permission.
