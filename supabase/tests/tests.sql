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

-- =====================================================================
-- 20261214010000_marketplace_gaps.sql
-- =====================================================================
reset role;  -- helpers are owned by the superuser (mails() reads the outbox past RLS)
create or replace function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAILED: %', label; end if;
  raise notice 'ok (check): %', label;
end $$;
grant execute on function pg_temp.check(boolean,text) to authenticated;
-- outbox counts need the service view; tests read it as the table owner
create or replace function pg_temp.mails(tpl text, addr text) returns int language sql security definer as $$
  select count(*)::int from public.email_outbox where template = tpl and to_email = addr $$;
grant execute on function pg_temp.mails(text,text) to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';

-- ===== e) suspend emails; reactivate (no approved email); set_user_permissions
select pg_temp.check(pg_temp.mails('account_suspended','vendor2@x.com') = 1, 'suspend_user emails account_suspended');
select pg_temp.expect_error($$select public.reactivate_user('00000000-0000-0000-0000-0000000000b2')$$, 'admins only');
select pg_temp.expect_error($$select public.set_user_permissions('00000000-0000-0000-0000-0000000000b2', array['bid.submit'])$$, 'admins only');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select status from public.reactivate_user('00000000-0000-0000-0000-0000000000b2')) = 'approved', 'reactivate_user approves');
select pg_temp.check(pg_temp.mails('account_approved','vendor2@x.com') = 1, 'reactivate sends no second approved email');
select pg_temp.check((select permissions from public.profiles where id='00000000-0000-0000-0000-0000000000b2')
                     = array['proposal.create','bid_request.create','ratecard.manage'], 'reactivate keeps permissions');
select pg_temp.expect_error($$select public.reactivate_user('00000000-0000-0000-0000-0000000000b2')$$, 'only suspended users');
select pg_temp.expect_error($$select public.set_user_permissions('00000000-0000-0000-0000-0000000000c2', array['project.submit','root'])$$, 'unknown permission: root');
select pg_temp.check((select permissions from public.set_user_permissions('00000000-0000-0000-0000-0000000000c2', array['project.submit','project.submit']))
                     = array['project.submit'], 'set_user_permissions dedupes');
select pg_temp.check((select permissions from public.set_user_permissions('00000000-0000-0000-0000-0000000000c2', '{}')) = '{}', 'set_user_permissions can clear');
select pg_temp.check((select status from public.profiles where id='00000000-0000-0000-0000-0000000000c2') = 'approved', 'set_user_permissions keeps status');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
insert into public.projects (id, title, type) values ('66666666-6666-6666-6666-666666666666','No perm','glass');
insert into storage.objects (bucket_id, name) values ('project-documents','66666666-6666-6666-6666-666666666666/a.pdf');
insert into public.project_documents (project_id, name, storage_path) values ('66666666-6666-6666-6666-666666666666','a.pdf','66666666-6666-6666-6666-666666666666/a.pdf');
select pg_temp.expect_error($$select public.submit_project('66666666-6666-6666-6666-666666666666')$$, 'not been approved to submit');

-- ===== client submits project P2 (address, description, private data)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.projects (id, title, type, address, description, data) values
 ('55555555-5555-5555-5555-555555555555','Stair rail','stairs','1 Main St','Two flights','{"gate_code":"1234"}');
insert into storage.objects (bucket_id, name) values ('project-documents','55555555-5555-5555-5555-555555555555/rail.pdf');
insert into public.project_documents (id, project_id, name, storage_path, kind) values
 ('77777777-7777-7777-7777-777777777777','55555555-5555-5555-5555-555555555555','rail.pdf','55555555-5555-5555-5555-555555555555/rail.pdf','required');
select public.submit_project('55555555-5555-5555-5555-555555555555') is not null;
select pg_temp.check((select extraction_started_at is null from public.project_documents where id='77777777-7777-7777-7777-777777777777'), 'extraction_started_at starts empty');

-- ===== d) create_bid_request: checks, atomic, emails
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.expect_error($$select public.create_bid_request('55555555-5555-5555-5555-555555555555','x','[{"item":"a","quantity":1}]',null,array['00000000-0000-0000-0000-00000000000d']::uuid[])$$, 'not allowed to create bid requests');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.expect_error($$select public.create_bid_request('55555555-5555-5555-5555-555555555555','Steel','[{"item":"stringer","quantity":2}]',null,array['00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000c']::uuid[])$$, 'not an approved supplier');
select pg_temp.check((select count(*) from public.bid_requests where title='Steel') = 0, 'failed create_bid_request leaves nothing behind');
select pg_temp.expect_error($$select public.create_bid_request('55555555-5555-5555-5555-555555555555','Steel','[{"item":"stringer","quantity":2}]',null,'{}')$$, 'at least one supplier');
select pg_temp.expect_error($$select public.create_bid_request('55555555-5555-5555-5555-555555555555','Steel','[]',null,array['00000000-0000-0000-0000-00000000000d']::uuid[])$$, 'at least one item');
select pg_temp.expect_error($$select public.create_bid_request('55555555-5555-5555-5555-555555555555',' ','[{"item":"a","quantity":1}]',null,array['00000000-0000-0000-0000-00000000000d']::uuid[])$$, 'title');
select pg_temp.expect_error($$select public.create_bid_request('66666666-6666-6666-6666-666666666666','Draft','[{"item":"a","quantity":1}]',null,array['00000000-0000-0000-0000-00000000000d']::uuid[])$$, 'project not found');
select pg_temp.check(pg_temp.mails('bid_request_invited','supplier@x.com') = 1, 'one invite email so far');
select pg_temp.check((select status from public.create_bid_request('55555555-5555-5555-5555-555555555555','Steel',
  '[{"item":"stringer","quantity":2}]','2027-01-31',
  array['00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000d']::uuid[])) = 'open', 'create_bid_request works');
select pg_temp.check((select count(*) from public.bid_request_suppliers s join public.bid_requests b on b.id=s.bid_request_id where b.title='Steel') = 1, 'duplicate supplier ids invited once');
select pg_temp.check(pg_temp.mails('bid_request_invited','supplier@x.com') = 2, 'create_bid_request emails the supplier');

-- ===== a) invited supplier sees limited project + plans; nothing else
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from public.supplier_projects() where id='55555555-5555-5555-5555-555555555555' and title='Stair rail'
                      and address='1 Main St' and description='Two flights' and type='stairs') = 1, 'supplier_projects returns invited project');
select pg_temp.check((select count(*) from public.projects where id='55555555-5555-5555-5555-555555555555') = 0, 'supplier has no row access to projects');
select pg_temp.check((select count(*) from public.project_documents where project_id='55555555-5555-5555-5555-555555555555') = 1, 'supplier sees plan document rows');
select pg_temp.check((select count(*) from storage.objects where name like '55555555-5555-5555-5555-555555555555/%') = 1, 'supplier can read plan files');
select pg_temp.check((select count(*) from storage.objects where name like '66666666%') = 0, 'supplier cannot read other projects files');
select pg_temp.check((select count(*) from public.profiles where id='00000000-0000-0000-0000-00000000000c') = 0, 'supplier cannot see client profile');
select pg_temp.check((select count(*) from public.proposals where project_id='55555555-5555-5555-5555-555555555555') = 0, 'supplier sees no proposals');
select pg_temp.expect_error($$insert into public.project_documents (project_id, name, storage_path) values ('55555555-5555-5555-5555-555555555555','x.pdf','55555555-5555-5555-5555-555555555555/x.pdf')$$, 'row-level security');
select pg_temp.expect_error($$insert into storage.objects (bucket_id,name) values ('project-documents','55555555-5555-5555-5555-555555555555/x.pdf')$$, 'row-level security');
update public.project_documents set name='hacked' where project_id='55555555-5555-5555-5555-555555555555';  -- 0 rows
select pg_temp.check((select name from public.project_documents where id='77777777-7777-7777-7777-777777777777') = 'rail.pdf', 'supplier cannot edit documents');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select pg_temp.check((select count(*) from public.supplier_projects()) = 0, 'uninvited supplier: no projects');
select pg_temp.check((select count(*) from public.project_documents) = 0, 'uninvited supplier: no documents');
select pg_temp.check((select count(*) from storage.objects) = 0, 'uninvited supplier: no files');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.supplier_projects()) = 0, 'supplier_projects is empty for vendors');

-- ===== d) items locked once a bid exists
update public.bid_requests set items='[{"item":"stringer","quantity":3}]' where title='Steel';
select pg_temp.check((select items->0->>'quantity' from public.bid_requests where title='Steel') = '3', 'items editable before any bid');
insert into public.bid_request_suppliers (bid_request_id, supplier_id)
  select id, '00000000-0000-0000-0000-0000000000d2' from public.bid_requests where title='Steel';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
insert into public.bids (id, bid_request_id, amount) select '88888888-8888-8888-8888-888888888881', id, 700 from public.bid_requests where title='Steel';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
insert into public.bids (id, bid_request_id, amount) select '88888888-8888-8888-8888-888888888882', id, 650 from public.bid_requests where title='Steel';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.expect_error($$update public.bid_requests set items='[{"item":"stringer","quantity":9}]' where title='Steel'$$, 'items are locked');
update public.bid_requests set due_date='2027-02-15' where title='Steel';
select pg_temp.check((select due_date from public.bid_requests where title='Steel') = '2027-02-15', 'other fields stay editable');

-- ===== g) award -> loser gets bid_rejected; close -> invited suppliers get bid_request_closed
select public.award_bid('88888888-8888-8888-8888-888888888881') is not null;
select pg_temp.check(pg_temp.mails('bid_rejected','supplier2@x.com') = 1, 'losing supplier gets bid_rejected');
select pg_temp.check(pg_temp.mails('bid_rejected','supplier@x.com') = 0, 'winner gets no bid_rejected');
select public.create_bid_request('55555555-5555-5555-5555-555555555555','Paint','[{"item":"primer","quantity":1}]',null,
  array['00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-0000000000d2']::uuid[]) is not null;
select public.close_bid_request(id) is not null from public.bid_requests where title='Paint';
select pg_temp.check(pg_temp.mails('bid_request_closed','supplier@x.com') = 1 and pg_temp.mails('bid_request_closed','supplier2@x.com') = 1,
                     'close_bid_request emails every invited supplier');

-- ===== c) revision requested (with note), then a new version supersedes it
insert into public.proposals (id, project_id, amount) values ('99999999-9999-9999-9999-999999999991','55555555-5555-5555-5555-555555555555', 5000);
select public.send_proposal('99999999-9999-9999-9999-999999999991') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.expect_error($$select public.decide_proposal('99999999-9999-9999-9999-999999999991','maybe')$$, 'decision must be');
select pg_temp.check((select status::text from public.decide_proposal('99999999-9999-9999-9999-999999999991','revision_requested','  Powder coat, please  '))
                     = 'revision_requested', 'client requests a revision');
select pg_temp.check((select decision_note from public.proposals where id='99999999-9999-9999-9999-999999999991') = 'Powder coat, please', 'note stored (trimmed)');
select pg_temp.check((select status from public.projects where id='55555555-5555-5555-5555-555555555555') = 'quoted', 'project stays quoted');
select pg_temp.expect_error($$select public.decide_proposal('99999999-9999-9999-9999-999999999991','accepted')$$, 'cannot be decided');
select pg_temp.check(pg_temp.mails('revision_requested','vendor@x.com') = 1, 'vendor gets revision_requested');
reset role;
select pg_temp.check((select payload->>'note' from public.email_outbox where template='revision_requested') = 'Powder coat, please', 'revision email carries the note');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.proposals (id, project_id, amount) values ('99999999-9999-9999-9999-999999999992','55555555-5555-5555-5555-555555555555', 5400);
select pg_temp.check((select version_number from public.send_proposal('99999999-9999-9999-9999-999999999992')) = 2, 'v2 sent');
select pg_temp.check((select status from public.proposals where id='99999999-9999-9999-9999-999999999991') = 'superseded', 'new version supersedes the revision request');

-- ===== b) withdraw
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.expect_error($$select public.withdraw_proposal('99999999-9999-9999-9999-999999999992')$$, 'proposal not found');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.expect_error($$select public.withdraw_proposal('99999999-9999-9999-9999-999999999992')$$, 'proposal not found');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.expect_error($$select public.withdraw_proposal('99999999-9999-9999-9999-999999999991')$$, 'only sent proposals');
select pg_temp.check((select status from public.withdraw_proposal('99999999-9999-9999-9999-999999999992')) = 'withdrawn', 'vendor withdraws v2');
select pg_temp.check((select status from public.projects where id='55555555-5555-5555-5555-555555555555') = 'submitted', 'project reopens when nothing is on the table');
select pg_temp.check(pg_temp.mails('proposal_withdrawn','client@x.com') = 1, 'client gets proposal_withdrawn');
update public.proposals set amount=1 where id='99999999-9999-9999-9999-999999999992';  -- 0 rows: frozen
select pg_temp.check((select amount from public.proposals where id='99999999-9999-9999-9999-999999999992') = 5400, 'withdrawn proposal stays frozen');

-- ===== c) decline with a note
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
insert into public.proposals (id, project_id, amount) values ('99999999-9999-9999-9999-999999999993','55555555-5555-5555-5555-555555555555', 4800);
select public.send_proposal('99999999-9999-9999-9999-999999999993') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select decision_note from public.decide_proposal('99999999-9999-9999-9999-999999999993','rejected','Too pricey')) = 'Too pricey', 'decline stores the note');
select pg_temp.check(pg_temp.mails('proposal_rejected','vendor2@x.com') = 1, 'vendor2 gets proposal_rejected');

-- ===== g) close -> vendors who quoted get project_closed (once each)
select pg_temp.check((select status from public.close_project('55555555-5555-5555-5555-555555555555')) = 'closed', 'client closes P2');
select pg_temp.check(pg_temp.mails('project_closed','vendor@x.com') = 1 and pg_temp.mails('project_closed','vendor2@x.com') = 1, 'vendors who quoted get project_closed');

-- ===== f/g) extraction finished -> uploader gets extraction_done (service role writes it)
reset role;
update public.project_documents set extraction_status='processing', extraction_started_at=now() where id='77777777-7777-7777-7777-777777777777';
select pg_temp.check(pg_temp.mails('extraction_done','client@x.com') = 0, 'no email while processing');
update public.project_documents set extraction_status='done', extraction_started_at=null,
  extracted_data='{"project_type":"stairs","items":[{"tag":"S1"},{"tag":"S2"}],"notes":[]}' where id='77777777-7777-7777-7777-777777777777';
select pg_temp.check(pg_temp.mails('extraction_done','client@x.com') = 1, 'uploader gets extraction_done');
select pg_temp.check((select (payload->>'items')::int from public.email_outbox where template='extraction_done') = 2, 'extraction email counts items');
update public.project_documents set name='renamed.pdf' where id='77777777-7777-7777-7777-777777777777';
select pg_temp.check(pg_temp.mails('extraction_done','client@x.com') = 1, 'no repeat email on later updates');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update public.project_documents set extraction_status='pending' where id='77777777-7777-7777-7777-777777777777';  -- 0 rows: no update policy
reset role;
select pg_temp.check((select extraction_status from public.project_documents where id='77777777-7777-7777-7777-777777777777') = 'done', 'clients cannot change extraction status');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';

-- ===== email retry (admin dashboard)
reset role;
update public.email_outbox set status='sent', attempts=1;
insert into public.email_outbox (to_email, template, status, attempts, last_error) values
  ('f1@x.com','account_approved','failed',5,'resend 403'),
  ('f2@x.com','account_approved','failed',2,'resend 500'),
  ('s1@x.com','account_approved','sending',1,null);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.expect_error($$select public.retry_failed_emails()$$, 'admins only');
select pg_temp.expect_error($$update public.email_outbox set status='pending'$$, 'permission denied');
select pg_temp.check((select count(*) from public.email_outbox) = 0, 'non-admins cannot read the outbox');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select count(*) from public.email_outbox where status='failed') = 2, 'admin reads the outbox');
select pg_temp.check(public.retry_failed_emails() = 2, 'retry_failed_emails resets every failed row');
reset role;
select pg_temp.check((select count(*) from public.email_outbox where status='pending' and attempts=0) = 2, 'failed rows are pending with attempts 0');
select pg_temp.check((select count(*) from public.email_outbox where status='sending') = 1, 'sending rows untouched');
select pg_temp.check((select count(*) from public.email_outbox where status='sent' and attempts=1) = (select count(*) from public.email_outbox) - 3, 'sent rows untouched');
select pg_temp.check((select count(*) from public.claim_emails(10) where to_email in ('f1@x.com','f2@x.com')) = 2, 'claim_emails picks retried rows (even after 5 attempts)');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check(public.retry_failed_emails() = 0, 'retry with nothing failed returns 0');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';

-- ===== anon can do nothing
reset role; set role anon;
select pg_temp.expect_error($$select * from public.projects$$, 'permission denied');
select pg_temp.expect_error($$select public.submit_project('11111111-1111-1111-1111-111111111111')$$, 'permission denied');
select pg_temp.expect_error($$select * from public.supplier_projects()$$, 'permission denied');
select pg_temp.expect_error($$select public.withdraw_proposal('99999999-9999-9999-9999-999999999992')$$, 'permission denied');
select pg_temp.expect_error($$select public.create_bid_request('55555555-5555-5555-5555-555555555555','x','[]',null,'{}')$$, 'permission denied');
select pg_temp.expect_error($$select public.retry_failed_emails()$$, 'permission denied');
reset role;
select template, to_email from public.email_outbox order by id;
\echo ALL TESTS PASSED
