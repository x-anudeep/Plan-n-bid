-- ===== Phase 9: vendor teams
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000009a0','owner9@x.com','{"role":"vendor","full_name":"Olga Owner"}');
update public.profiles set company_name = 'Northgate Window & Door', onboarded = true where id = '00000000-0000-0000-0000-0000000009a0';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select org_id from public.approve_user('00000000-0000-0000-0000-0000000009a0')) is not null, 'approving a vendor creates their company');
reset role;
select pg_temp.check((select name from public.orgs o join public.profiles p on p.org_id = o.id where p.id = '00000000-0000-0000-0000-0000000009a0') = 'Northgate Window & Door', 'company named after the vendor');
select pg_temp.check((select org_role = 'admin' and 'team.manage' = any(permissions) from public.profiles where id = '00000000-0000-0000-0000-0000000009a0'), 'the vendor is the team admin');
select pg_temp.check((select count(*) from public.profiles where role = 'vendor' and status = 'approved' and org_id is null) = 0, 'every approved vendor has a company (backfill)');

-- owner invites a PM and a buyer
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select pg_temp.check((select count(*) from public.invite_team_members(array['pm9@x.com', ' PM9@x.com', 'buy9@x.com'], 'pm')) = 2, 'invites are de-duplicated by email');
select pg_temp.expect_error($$select public.invite_team_members(array['not-an-email'], 'pm')$$, 'is not an email');
select pg_temp.expect_error($$select public.invite_team_members(array['x9@x.com'], 'boss')$$, 'unknown role');
select pg_temp.expect_error($$select public.invite_team_members(array['owner9@x.com'], 'pm')$$, 'already on the team');
select pg_temp.check((select count(*) from public.org_invites where accepted_at is null and revoked_at is null) = 2, 'team admin sees open invites');
reset role;
select pg_temp.check(pg_temp.mails('team_invite', 'pm9@x.com') = 1, 'invite emailed');

-- buyer's invite is re-sent as purchasing (old one revoked), pm9 signs up and is in, approved
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select public.invite_team_members(array['buy9@x.com'], 'purchasing') is not null;
reset role;
select pg_temp.check((select count(*) from public.org_invites where email = 'buy9@x.com' and revoked_at is null) = 1, 're-inviting revokes the older invite');
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000009b0','pm9@x.com','{"role":"client"}'),
 ('00000000-0000-0000-0000-0000000009c0','buy9@x.com','{"role":"supplier"}');
select pg_temp.check((select role::text || status::text || org_role || cardinality(permissions) from public.profiles where id = '00000000-0000-0000-0000-0000000009b0') = 'vendorpendingpm0', 'invited sign-up joins the team with the invited role, but waits for an admin (no permissions yet)');
select pg_temp.check((select org_role from public.profiles where id = '00000000-0000-0000-0000-0000000009c0') = 'purchasing', 'latest invite wins');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.check((select count(*) from public.rate_cards) = 0, 'pending invitees see nothing of the company');
update public.profiles set full_name = 'Paula Pm', onboarded = true where id = auth.uid();
reset role;
select pg_temp.check(pg_temp.mails('user_awaiting_approval', 'admin@x.com') >= 1
  and exists (select 1 from public.email_outbox where template = 'user_awaiting_approval' and payload->>'email' = 'pm9@x.com'), 'finishing onboarding asks the admins to approve');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select (public.approve_user('00000000-0000-0000-0000-0000000009b0')).org_role = 'pm';
select (public.approve_user('00000000-0000-0000-0000-0000000009c0')).org_role = 'purchasing';
reset role;
select pg_temp.check((select org_id from public.profiles where id = '00000000-0000-0000-0000-0000000009b0')
                     = (select org_id from public.profiles where id = '00000000-0000-0000-0000-0000000009a0'), 'approval keeps the company they joined');
select pg_temp.check((select not ('team.manage' = any(permissions)) and 'proposal.create' = any(permissions) from public.profiles where id = '00000000-0000-0000-0000-0000000009b0'), 'pm gets pm permissions');
select pg_temp.check((select not ('proposal.create' = any(permissions)) and 'po.manage' = any(permissions) from public.profiles where id = '00000000-0000-0000-0000-0000000009c0'), 'purchasing gets purchasing permissions');
select pg_temp.check(pg_temp.mails('team_invite_accepted', 'owner9@x.com') = 2
  and (select bool_and((payload->>'pending')::boolean) from public.email_outbox where template = 'team_invite_accepted'), 'inviter hears when people join (waiting for approval)');

-- teammates see each other; other vendors don't
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.check((select count(*) from public.team_members()) = 3, 'members list the whole team');
select pg_temp.check((select count(*) from public.profiles where org_id is not null and org_id = public.my_org()) = 3, 'teammates can read each other');
select pg_temp.expect_error($$select public.invite_team_members(array['z9@x.com'], 'pm')$$, 'only your team admin');
select pg_temp.expect_error($$update public.profiles set org_role = 'admin' where id = auth.uid()$$, 'only an admin');
update public.orgs set name = 'Hijacked' where id = public.my_org();
select pg_temp.check((select name from public.orgs where id = public.my_org()) = 'Northgate Window & Door', 'only team admins edit the company');

-- shared rate cards and proposals inside the company
insert into public.rate_cards (name, items) values ('NG windows', '[{"item":"Fixed window","unit":"ea","price":780}]');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select pg_temp.check((select count(*) from public.rate_cards where name = 'NG windows') = 1, 'rate cards are shared with the team');
update public.orgs set city = 'Phoenix, Arizona', profile = '{"about":"We supply and install windows."}' where id = public.my_org();
select pg_temp.check((select city from public.orgs where id = public.my_org()) = 'Phoenix, Arizona', 'team admin edits the company profile');
select pg_temp.expect_error($$update public.orgs set role_permissions = '{"pm":[]}' where id = public.my_org()$$, 'Team page');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.rate_cards where name = 'NG windows') = 0, 'other companies do not see them');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.projects (id, title, type) values ('11111111-1111-1111-1111-1111111109a0', 'Ridgeline Medical Office', 'window');
insert into storage.objects (bucket_id, name) values ('project-documents', '11111111-1111-1111-1111-1111111109a0/set.pdf');
insert into public.project_documents (project_id, name, storage_path) values ('11111111-1111-1111-1111-1111111109a0', 'set.pdf', '11111111-1111-1111-1111-1111111109a0/set.pdf');
select public.submit_project('11111111-1111-1111-1111-1111111109a0') is not null;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
insert into public.proposals (id, project_id, amount) values ('99999999-9999-9999-9999-9999999909a1', '11111111-1111-1111-1111-1111111109a0', 186400);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
update public.proposals set amount = 186500 where id = '99999999-9999-9999-9999-9999999909a1';
select pg_temp.check((select amount from public.proposals where id = '99999999-9999-9999-9999-9999999909a1') = 186500, 'teammates edit each other''s drafts');
select public.send_proposal('99999999-9999-9999-9999-9999999909a1') is not null;
insert into public.proposals (id, project_id, amount) values ('99999999-9999-9999-9999-9999999909a2', '11111111-1111-1111-1111-1111111109a0', 180000);
select pg_temp.check((select version_number from public.proposals where id = '99999999-9999-9999-9999-9999999909a2') = 2, 'versions count per company');
select pg_temp.check((select org_id from public.proposals where id = '99999999-9999-9999-9999-9999999909a2') = public.my_org(), 'new rows take the author''s company');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.proposals where project_id = '11111111-1111-1111-1111-1111111109a0') = 0, 'other vendors do not see the team''s proposals');
select pg_temp.expect_error($$select public.send_proposal('99999999-9999-9999-9999-9999999909a2')$$, 'proposal not found');

-- roles, last admin, deactivate, matrix
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select pg_temp.expect_error($$select public.set_member_role('00000000-0000-0000-0000-0000000009a0', 'pm')$$, 'at least one admin');
select pg_temp.expect_error($$select public.deactivate_member('00000000-0000-0000-0000-0000000009a0')$$, 'cannot deactivate yourself');
select public.deactivate_member('00000000-0000-0000-0000-0000000009b0') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.check((select count(*) from public.rate_cards) = 0, 'deactivated members lose access at once');
select pg_temp.check((select count(*) from public.proposals) = 0, 'deactivated members lose proposals too');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select public.reactivate_member('00000000-0000-0000-0000-0000000009b0') is not null;
select public.set_role_permissions('{"pm": ["estimate.manage", "project.assign"]}') is not null;
select pg_temp.check((select not ('proposal.create' = any(permissions)) from public.profiles where id = '00000000-0000-0000-0000-0000000009b0'), 'matrix changes reach every member of that role');
select pg_temp.expect_error($$select public.set_role_permissions('{"pm": ["team.manage"]}')$$, 'cannot be given');
select pg_temp.expect_error($$select public.set_role_permissions('{"admin": []}')$$, 'unknown or fixed role');
select public.set_member_role('00000000-0000-0000-0000-0000000009c0', 'admin') is not null;
select pg_temp.check((select 'team.manage' = any(permissions) from public.profiles where id = '00000000-0000-0000-0000-0000000009c0'), 'promoted admins get every permission');
select public.set_role_permissions('{}') is not null;

-- an existing client account can't be pulled into a team
select public.invite_team_members(array['client@x.com'], 'drafter') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.my_org_invites()) = 1, 'invitee sees the invite');
select pg_temp.expect_error($$select public.accept_org_invite((select id from public.my_org_invites() limit 1))$$, 'already has a client account');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select public.revoke_org_invite((select id from public.org_invites where email = 'client@x.com' and revoked_at is null)) is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.my_org_invites()) = 0, 'revoked invites disappear');
reset role;

reset role; set role anon;
select pg_temp.expect_error($$select * from public.orgs$$, 'permission denied');
select pg_temp.expect_error($$select public.invite_team_members(array['a@x.com'], 'pm')$$, 'permission denied');
reset role;
