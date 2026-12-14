\set ON_ERROR_STOP on
-- helper: run as a user
create or replace function pg_temp.expect_error(sql text, needle text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'EXPECTED ERROR (%) but statement succeeded: %', needle, sql;
exception when others then
  if sqlerrm like 'EXPECTED ERROR%' then raise; end if;
  if position(needle in sqlerrm) = 0 then raise exception 'wrong error for %: got "%", wanted "%"', sql, sqlerrm, needle; end if;
  raise notice 'ok (blocked): %', needle;
end $$;
grant execute on function pg_temp.expect_error(text,text) to authenticated;

-- users sign up (client, vendor x2, supplier x2, attacker tries admin)
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','admin@x.com','{"role":"client"}'),
 ('00000000-0000-0000-0000-00000000000c','client@x.com','{"role":"client","full_name":"Cara"}'),
 ('00000000-0000-0000-0000-0000000000c2','client2@x.com','{"role":"client"}'),
 ('00000000-0000-0000-0000-00000000000b','vendor@x.com','{"role":"vendor"}'),
 ('00000000-0000-0000-0000-0000000000b2','vendor2@x.com','{"role":"vendor"}'),
 ('00000000-0000-0000-0000-00000000000d','supplier@x.com','{"role":"supplier"}'),
 ('00000000-0000-0000-0000-0000000000d2','supplier2@x.com','{"role":"supplier"}'),
 ('00000000-0000-0000-0000-0000000000ee','evil@x.com','{"role":"admin"}');
select email, role, status from public.profiles order by email;
-- bootstrap admin (SQL editor, no JWT)
update public.profiles set role='admin', status='approved' where email='admin@x.com';

set role authenticated;
-- ===== attacker: admin role at signup became client; cannot self-promote
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ee';
select pg_temp.expect_error($$update public.profiles set role='admin' where id=auth.uid()$$, 'only an admin');
select pg_temp.expect_error($$update public.profiles set status='approved' where id=auth.uid()$$, 'only an admin');
select pg_temp.expect_error($$select public.approve_user('00000000-0000-0000-0000-0000000000ee')$$, 'admins only');
select count(*) as evil_sees_profiles from public.profiles;   -- 1 (self)

-- ===== client onboards, creates draft, cannot submit until approved
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update public.profiles set full_name='Cara C', phone='555', data='{"company":"Home"}', onboarded=true where id=auth.uid();
insert into public.projects (id, title, type) values ('11111111-1111-1111-1111-111111111111','Kitchen windows','window');
insert into storage.objects (bucket_id, name) values ('project-documents','11111111-1111-1111-1111-111111111111/plan.pdf');
insert into public.project_documents (project_id, name, storage_path, kind) values
  ('11111111-1111-1111-1111-111111111111','plan.pdf','11111111-1111-1111-1111-111111111111/plan.pdf','required');
select pg_temp.expect_error($$select public.submit_project('11111111-1111-1111-1111-111111111111')$$, 'not been approved');
select pg_temp.expect_error($$update public.projects set status='accepted' where id='11111111-1111-1111-1111-111111111111'$$, 'status changes');
select pg_temp.expect_error($$insert into public.projects (title,type,status) values ('x','glass','submitted')$$, 'row-level security');

-- ===== admin gets email about onboarding, approves everyone
reset role; select template, to_email from public.email_outbox; set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select status, permissions from public.approve_user('00000000-0000-0000-0000-00000000000c');
select public.approve_user('00000000-0000-0000-0000-0000000000c2') is not null;
select public.approve_user('00000000-0000-0000-0000-00000000000b') is not null;
select public.approve_user('00000000-0000-0000-0000-0000000000b2') is not null;
select public.approve_user('00000000-0000-0000-0000-00000000000d') is not null;
select public.approve_user('00000000-0000-0000-0000-0000000000d2') is not null;

-- ===== vendor cannot see draft project
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select count(*) as vendor_sees_draft from public.projects;  -- 0
select count(*) as vendor_sees_draft_files from storage.objects;  -- 0

-- ===== client2 cannot touch client1's project or files
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select count(*) as other_client_sees from public.projects;  -- 0
select pg_temp.expect_error($$insert into storage.objects (bucket_id,name) values ('project-documents','11111111-1111-1111-1111-111111111111/evil.pdf')$$, 'row-level security');
select pg_temp.expect_error($$insert into storage.objects (bucket_id,name) values ('project-documents','not-a-uuid/evil.pdf')$$, 'row-level security');

-- ===== client submits
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select status from public.submit_project('11111111-1111-1111-1111-111111111111');
update public.projects set title='changed' where id='11111111-1111-1111-1111-111111111111';  -- 0 rows after submit
select title from public.projects;  -- unchanged

-- ===== vendor: rate card, proposal v1 (draft invisible to client), send
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select count(*) as vendor_sees_submitted from public.projects;  -- 1
select count(*) as vendor_sees_files from storage.objects;      -- 1
select count(*) as vendor_sees_client_profile from public.profiles where id='00000000-0000-0000-0000-00000000000c'; -- 1
insert into public.rate_cards (name, project_type, items) values ('Std windows','window','[{"item":"double hung","unit":"ea","price":420}]');
insert into public.proposals (id, project_id, amount, data) values ('22222222-2222-2222-2222-222222222221','11111111-1111-1111-1111-111111111111', 9800, '{"lines":[]}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select count(*) as client_sees_draft_proposal from public.proposals;  -- 0
select pg_temp.expect_error($$select public.decide_proposal('22222222-2222-2222-2222-222222222221','accepted')$$, 'cannot be decided');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select count(*) as vendor2_sees_rate_cards from public.rate_cards;  -- 0
select count(*) as vendor2_sees_vendor1_proposals from public.proposals;  -- 0
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select status, version_number from public.send_proposal('22222222-2222-2222-2222-222222222221');
update public.proposals set amount=1 where id='22222222-2222-2222-2222-222222222221';  -- 0 rows: sent is frozen
select amount from public.proposals where id='22222222-2222-2222-2222-222222222221'; -- still 9800
-- revision v2 supersedes v1
insert into public.proposals (id, project_id, amount) values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111', 9500);
select version_number, status from public.send_proposal('22222222-2222-2222-2222-222222222222');
select version_number, status from public.proposals order by version_number;

-- ===== vendor -> suppliers bid request
insert into public.bid_requests (id, project_id, title, items) values
 ('33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111','Glass + frames','[{"item":"IGU 36x48","quantity":12}]');
insert into public.bid_request_suppliers (bid_request_id, supplier_id) values ('33333333-3333-3333-3333-333333333333','00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error($$insert into public.bid_request_suppliers values ('33333333-3333-3333-3333-333333333333','00000000-0000-0000-0000-00000000000c')$$, 'row-level security');

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select count(*) as uninvited_supplier_sees from public.bid_requests;  -- 0
select pg_temp.expect_error($$insert into public.bids (bid_request_id, amount) values ('33333333-3333-3333-3333-333333333333', 1)$$, 'row-level security');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select count(*) as supplier_sees_request from public.bid_requests;  -- 1
select count(*) as supplier_sees_projects from public.projects;     -- 0
select count(*) as supplier_sees_proposals from public.proposals;   -- 0
insert into public.bids (bid_request_id, amount) values ('33333333-3333-3333-3333-333333333333', 4100);
insert into public.bids (id, bid_request_id, amount) values ('44444444-4444-4444-4444-444444444444','33333333-3333-3333-3333-333333333333', 3900);
select version_number, status, amount from public.bids order by version_number;
update public.bids set amount = 1;
select min(amount) as bid_amount_unchanged from public.bids;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select status from public.award_bid('44444444-4444-4444-4444-444444444444');
select pg_temp.expect_error($$insert into public.bid_request_suppliers values ('33333333-3333-3333-3333-333333333333','00000000-0000-0000-0000-0000000000d2')$$, 'row-level security');

-- ===== client accepts v2; v1 cannot be accepted; other vendor locked out
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select count(*) as client_sees_proposals from public.proposals;  -- 2 (v1 superseded, v2 sent)
select count(*) as client_sees_vendor_profile from public.profiles where id='00000000-0000-0000-0000-00000000000b'; -- 1
select pg_temp.expect_error($$select public.decide_proposal('22222222-2222-2222-2222-222222222221','accepted')$$, 'cannot be decided');
select status from public.decide_proposal('22222222-2222-2222-2222-222222222222','accepted');
select status from public.projects;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
insert into public.proposals (id, project_id, amount) values ('22222222-2222-2222-2222-222222222229','11111111-1111-1111-1111-111111111111', 100);
select pg_temp.expect_error($$select public.send_proposal('22222222-2222-2222-2222-222222222229')$$, 'no longer takes proposals');

-- ===== suspension cuts vendor access immediately
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select status from public.suspend_user('00000000-0000-0000-0000-0000000000b2');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select count(*) as suspended_vendor_sees_projects from public.projects;  -- 0

-- ===== anon can do nothing
reset role; set role anon;
select pg_temp.expect_error($$select * from public.projects$$, 'permission denied');
select pg_temp.expect_error($$select public.submit_project('11111111-1111-1111-1111-111111111111')$$, 'permission denied');
reset role;
select template, to_email from public.email_outbox order by id;
\echo ALL TESTS PASSED
