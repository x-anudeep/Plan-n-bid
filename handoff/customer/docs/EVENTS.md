# Events, emails and background jobs

## Emails to the customer

| Trigger | Template | Copy (from the prototype) |
| --- | --- | --- |
| Sign up / sign in | `auth_code` | 6-digit code, valid 10 minutes |
| Teammate invited | `customer_invite` | "{name} invited you to see {company}'s quotations from U.S. Stair" |
| Request sent | `request_received` | "Your request has been sent. We'll notify you by email as soon as an estimator is assigned, usually within one business day." |
| Estimator assigned | `estimator_assigned` | "{estimator} at U.S. Stair is pricing {project}." |
| Estimator asks a question | `question_for_you` | Link to the request |
| Quotation sent | `quotation_ready` | Link to Decide (account) **and** guest link |
| Quotation about to expire | `quotation_expiring` | [N] days before `valid_until` |
| Decision confirmed | `decision_receipt` | Accept / revision / decline receipt with timestamp and PO number |

## Notifications to U.S. Stair

| Trigger | Who | Channel |
| --- | --- | --- |
| Request sent | PM / intake ([Chris K.]) | Home "needs you" + email |
| Customer answered an open item or note | Assigned estimator | In-app + email |
| Accept | Estimator + [others TBD] | In-app + email; project → Awarded; job draft created |
| Revision requested | Estimator | In-app + email |
| Decline | Estimator | In-app |

## Background jobs

| Job | Input | Output |
| --- | --- | --- |
| `file.process` | uploaded PDF | page count, thumbnails, sheet index (sheet number + title per page) |
| `request.read` | all files of a request (skipped if restricted) | components, open items, counts; status `reading` → `review` |
| `email.inbound` | email to `[bids inbox]` | match or create customer + draft request, attach files, notify staff |
| `quotation.expire` | daily | mark expired, notify |

## Status changes

```
draft ──upload & continue──▶ reading ──AI done──▶ review ──send──▶ submitted
submitted ──staff assigns──▶ estimator_assigned ──▶ pricing ──quotation sent──▶ quotation_ready
quotation_ready ──accept──▶ accepted
quotation_ready ──revise──▶ revision_requested ──new version sent──▶ quotation_ready
quotation_ready ──decline──▶ declined
quotation_ready ──valid_until passes──▶ expired
```
Restricted requests skip `reading`: `draft → submitted` and staff handle files.
