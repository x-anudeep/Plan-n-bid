# Events, notifications and background jobs

## Background and AI jobs

| Job | Trigger | Does | Writes |
| --- | --- | --- | --- |
| `file.process` | upload complete | page count, thumbnails | project_files |
| `sheets.index` | file processed | read title blocks → sheet number, title, revision, kind; pick trade-relevant sheets | sheets |
| `takeoff.read` | project assigned or created (not restricted) | read items on relevant sheets, compute derived values, confidence | takeoff_items |
| `takeoff.flags` | after read | code limits, missing sheets/values, new types, mismatches; suggested fixes | flags |
| `spec.read` | spec file present | fill spec fields with section/page; conflicts vs drawings | spec_notes |
| `scope.suggest` | after spec read | propose Ours / By others / Excluded with sources | scope_items |
| `questions.draft` | after flags | draft customer questions from flags needing the customer | customer_questions |
| `takeoff.summarize` | items verified / on demand | group items into lines, weights from shape tables | takeoff_lines |
| `estimate.build` | Ready to estimate | apply assemblies + rate priority → components | estimates, estimate_components |
| `estimate.import` | Excel uploaded | parse, diff vs current | estimate_imports |
| `quotation.generate` | from estimate | lines, assumptions, exclusions, terms | quotations |
| `email.parse` | New project paste / bids inbox | extract customer, project fields, attachments | draft project |
| `bid.parse` | upload/paste in New bid | extract lines, guess material group | bid_lines |
| `rfq.reply.read` | supplier uploads/replies with PDF | read prices per line | supplier_quotes (`ai_read`) |
| `rfq.chase` | 48 h no reply | reminder email | rfqs.reminder_at |
| `job.open` | customer accepts | create job, schedule of values from quotation, carry over open items | jobs |
| `release.read` | detailer releases material | read list, diff vs takeoff | material_releases |
| `po.ack.read` | vendor acknowledgement | read and list changes | po_changes |
| `receipt.read` | packing slip / mill certs uploaded | match lines, read heat number/grade/mill | receipt_lines |
| `invoice.read` | invoice uploaded | 3-way match by line, suggest pay/hold | invoice_lines |

All AI jobs skip restricted projects and record the model/version and source refs on every value.

## Notifications (staff)

| Event | To | Channel |
| --- | --- | --- |
| New project from portal or email | PM / intake | Home + email |
| Project assigned | Estimator | Email + Home |
| Customer answered a question / added a note | Estimator | In-app + email |
| Quotation accepted | Estimator, PM, [others TBD] | In-app + email; job draft created |
| Revision requested / declined | Estimator | In-app |
| All supplier replies in / supplier silent 48 h | Bid owner | In-app |
| PO needs approval | Approver `[Casey]` | In-app + email |
| Vendor acknowledgement with changes | Purchasing | In-app |
| Receiving exception | Purchasing, receiving owner | In-app |
| Invoice partially held | Purchasing, office | In-app |
| Invite sent / role changed / user deactivated | The user | Email |

## Status flows

```
Project:  new → takeoff → estimate → quotation_sent → awarded | lost
                                        ↘ revision_requested → quotation_sent (v2)
Takeoff item: open → verified | edited | assumption | allowance
Bid:      draft → sent → comparing → awarded → closed
RFQ:      sent → waiting → replied (form | pdf_ai_read) | chased
Job:      opened → detailing → purchasing → receiving → invoicing → closed
PO:       draft → needs_approval → approved → issued → acknowledged → partially_received → received → closed
Invoice:  received → matched → approved | partially_held → paid
```
