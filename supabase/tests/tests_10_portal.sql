-- ===== Phase 10: customer portal
-- Cast: client c (Cara), Northgate team (owner9 admin, pm9 pm), vendor b (another company).
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.projects (id, title, type, due_date, scope, restricted)
values ('11111111-1111-1111-1111-111111110a00', 'Sun Valley Clinic', 'stairs', current_date + 20, '{Stairs,"Guard & handrails"}', 'unsure');
select pg_temp.check((select restricted from public.projects where id = '11111111-1111-1111-1111-111111110a00') = 'unsure', 'drafts keep request details');
select pg_temp.expect_error($$update public.projects set restricted = 'maybe' where id = '11111111-1111-1111-1111-111111110a00'$$, 'check constraint');
select pg_temp.expect_error($$select public.post_project_message('11111111-1111-1111-1111-111111110a00', 'hi')$$, 'send the request');
insert into storage.objects (bucket_id, name) values ('project-documents', '11111111-1111-1111-1111-111111110a00/set.pdf');
insert into public.project_documents (project_id, name, storage_path) values ('11111111-1111-1111-1111-111111110a00', 'set.pdf', '11111111-1111-1111-1111-111111110a00/set.pdf');
select public.submit_project('11111111-1111-1111-1111-111111110a00') is not null;
-- customers can still add files after sending
insert into storage.objects (bucket_id, name) values ('project-documents', '11111111-1111-1111-1111-111111110a00/addendum.pdf');
insert into public.project_documents (project_id, name, storage_path) values ('11111111-1111-1111-1111-111111110a00', 'addendum.pdf', '11111111-1111-1111-1111-111111110a00/addendum.pdf');
select pg_temp.check((select count(*) from public.project_documents where project_id = '11111111-1111-1111-1111-111111110a00') = 2, 'customer adds files to a sent request');
-- a note before anyone accepted: stored, nobody to email yet
select public.post_project_message('11111111-1111-1111-1111-111111110a00', '  Bid date moved up to Dec 9.  ') is not null;
select pg_temp.check((select body from public.project_messages where project_id = '11111111-1111-1111-1111-111111110a00') = 'Bid date moved up to Dec 9.', 'notes are trimmed');

-- vendors: only people with project.assign respond
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.check((select count(*) from public.project_messages where project_id = '11111111-1111-1111-1111-111111110a00') = 1, 'vendors read customer notes');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select pg_temp.expect_error($$select public.respond_to_request('11111111-1111-1111-1111-111111110a00', true, '00000000-0000-0000-0000-00000000000b')$$, 'active member of your team');
select pg_temp.expect_error($$select public.respond_to_request('11111111-1111-1111-1111-111111110a00', false)$$, 'say why');
select pg_temp.expect_error($$select public.respond_to_request('11111111-1111-1111-1111-111111110a00', true, null, current_date - 1)$$, 'in the past');
select (public.respond_to_request('11111111-1111-1111-1111-111111110a00', true, '00000000-0000-0000-0000-0000000009b0', current_date + 7)).status = 'accepted';
reset role;
select pg_temp.check(pg_temp.mails('request_accepted', 'client@x.com') = 1, 'customer hears the request was accepted');
select pg_temp.check(pg_temp.mails('estimator_assigned', 'pm9@x.com') = 1, 'estimator hears they were assigned');
set role authenticated;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select (public.respond_to_request('11111111-1111-1111-1111-111111110a00', false, null, null, 'Outside our service area.')).status = 'declined';
select pg_temp.check((select count(*) from public.project_vendors where project_id = '11111111-1111-1111-1111-111111110a00') = 1, 'vendors see only their own response');
reset role;
select pg_temp.check(pg_temp.mails('request_declined', 'client@x.com') = 1, 'customer hears the decline');
set role authenticated;

-- customer sees both responses and the estimator's name
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.project_vendors where project_id = '11111111-1111-1111-1111-111111110a00') = 2, 'customer sees every response');
select pg_temp.check((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000009b0') = 1, 'customer can read the estimator profile');
select pg_temp.expect_error($$insert into public.project_vendors (project_id, org_id, status, decided_by) values ('11111111-1111-1111-1111-111111110a00', (select org_id from public.project_vendors limit 1), 'accepted', auth.uid())$$, 'permission denied');

-- estimator asks, customer answers (thread per company)
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select public.post_project_message('11111111-1111-1111-1111-111111110a00', 'Is the mezzanine guard in our scope?') is not null;
reset role;
select pg_temp.check(pg_temp.mails('project_message', 'client@x.com') = 1, 'customer emailed the question');
select set_config('t.ng', (select org_id::text from public.profiles where id = '00000000-0000-0000-0000-0000000009a0'), false) is not null;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.project_messages where project_id = '11111111-1111-1111-1111-111111110a00') = 1, 'other companies see notes, not other threads');
select pg_temp.expect_error($$select public.post_project_message('11111111-1111-1111-1111-111111110a00', 'x', current_setting('t.ng')::uuid)$$, 'project not found');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.post_project_message('11111111-1111-1111-1111-111111110a00', 'By others.',
       (select org_id from public.profiles where id = '00000000-0000-0000-0000-0000000009a0')) is not null;
reset role;
select pg_temp.check(pg_temp.mails('project_message', 'pm9@x.com') = 1, 'the estimator gets the answer');
select pg_temp.check(pg_temp.mails('project_message', 'owner9@x.com') = 0, 'not the team admin when an estimator is named');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select pg_temp.expect_error($$select public.post_project_message('11111111-1111-1111-1111-111111110a00', 'hi')$$, 'project not found');
select pg_temp.check((select count(*) from public.project_messages) = 0, 'other customers see no messages');

-- customer changes the request; vendors see what changed
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update public.projects set due_date = current_date where id = '11111111-1111-1111-1111-111111110a00';
select pg_temp.check((select due_date from public.projects where id = '11111111-1111-1111-1111-111111110a00') = current_date + 20, 'sent requests change only through update_request');
select pg_temp.expect_error($$select public.update_request('11111111-1111-1111-1111-111111110a00', '', null, null, null, '{}', 'no')$$, 'give the project a name');
select (public.update_request('11111111-1111-1111-1111-111111110a00', 'Sun Valley Clinic', current_date + 10, '12 Elm St', null,
        '{Stairs," Stairs ",Ladders}', 'no')).scope = '{Stairs,Ladders}';
select pg_temp.check((select body like 'Changed quotation date to %job site to 12 Elm St; what to price to Stairs, Ladders; restricted project to no.'
                      from public.project_messages where kind = 'change'), 'change summary lists what changed');
reset role;
select pg_temp.check(pg_temp.mails('request_updated', 'pm9@x.com') = 1, 'accepted vendors hear about changes');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.update_request('11111111-1111-1111-1111-111111110a00', 'Sun Valley Clinic', current_date + 10, '12 Elm St', null, '{Stairs,Ladders}', 'no') is not null;
select pg_temp.check((select count(*) from public.project_messages where kind = 'change') = 1, 'saving without changes writes nothing');

-- the estimator sends a quotation; the customer accepts with a PO number
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
insert into public.proposals (id, project_id, amount) values ('99999999-9999-9999-9999-999999990a01', '11111111-1111-1111-1111-111111110a00', 186400);
select public.send_proposal('99999999-9999-9999-9999-999999990a01') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select pg_temp.expect_error($$select public.respond_to_request('11111111-1111-1111-1111-111111110a00', false, null, null, 'Too busy')$$, 'withdraw it first');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.expect_error($$select public.decide_proposal('99999999-9999-9999-9999-999999990a01', 'accepted', null, repeat('x', 101))$$, 'reference is too long');
select (public.decide_proposal('99999999-9999-9999-9999-999999990a01', 'accepted', null, ' APX-4471 ')).client_reference = 'APX-4471';
reset role;
select pg_temp.check(pg_temp.mails('proposal_accepted', 'pm9@x.com') = 1, 'estimator hears of the acceptance once');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.expect_error($$select public.update_request('11111111-1111-1111-1111-111111110a00', 'x', null, null, null, '{}', 'no')$$, 'only sent requests');

-- withdrawing tells the estimators who accepted
insert into public.projects (id, title, type) values ('11111111-1111-1111-1111-111111110a10', 'Canyon Ridge', 'door');
insert into storage.objects (bucket_id, name) values ('project-documents', '11111111-1111-1111-1111-111111110a10/set.pdf');
insert into public.project_documents (project_id, name, storage_path) values ('11111111-1111-1111-1111-111111110a10', 'set.pdf', '11111111-1111-1111-1111-111111110a10/set.pdf');
select public.submit_project('11111111-1111-1111-1111-111111110a10') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select public.respond_to_request('11111111-1111-1111-1111-111111110a10', true) is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select public.close_project('11111111-1111-1111-1111-111111110a10') is not null;
reset role;
select pg_temp.check((select count(*) from public.email_outbox where template = 'project_closed' and to_email = 'owner9@x.com'
                       and payload->>'project_id' = '11111111-1111-1111-1111-111111110a10') = 1, 'withdrawal emails the estimator');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select pg_temp.expect_error($$select public.respond_to_request('11111111-1111-1111-1111-111111110a10', true)$$, 'no longer takes quotations');
select pg_temp.expect_error($$select public.post_project_message('11111111-1111-1111-1111-111111110a10', 'hi')$$, 'closed');
reset role;

set role anon;
select pg_temp.expect_error($$select * from public.project_messages$$, 'permission denied');
select pg_temp.expect_error($$select public.respond_to_request('11111111-1111-1111-1111-111111110a10', true)$$, 'permission denied');
reset role;
