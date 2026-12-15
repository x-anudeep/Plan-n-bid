-- ===== Admin creates companies (workspaces)
reset role;
select set_config('t.borg', (select org_id::text from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), false) is not null;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select pg_temp.expect_error($$select public.admin_create_org('X', null, 'x@x.com')$$, 'admins only');
select pg_temp.expect_error($$select * from public.admin_orgs()$$, 'admins only');
select pg_temp.expect_error($$select public.invite_team_members(array['z@x.com'], 'pm', current_setting('t.borg')::uuid)$$, 'only your team admin');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.expect_error($$select public.admin_create_org('', null, 'x@x.com')$$, 'give the company a name');
select pg_temp.expect_error($$select public.admin_create_org('Mesa Doors', null, 'nope')$$, 'first admin');
select pg_temp.expect_error($$select public.admin_create_org('Northgate Window & Door', null, 'new@x.com')$$, 'already exists');
select pg_temp.expect_error($$select public.admin_create_org('Mesa Doors', null, 'owner9@x.com')$$, 'already belongs to');
select pg_temp.expect_error($$select public.admin_create_org('Mesa Doors', null, 'client@x.com')$$, 'already has a client account');
select (public.admin_create_org(' Mesa Doors ', 'Mesa, Arizona', ' Mia@Mesa.com ')).name = 'Mesa Doors';
select pg_temp.check((select open_invites from public.admin_orgs() where name = 'Mesa Doors') = 1, 'owner invited as team admin');
select pg_temp.check((select org_role from public.org_invites where email = 'mia@mesa.com') = 'admin', 'invite is for the admin role');
-- admin invites more people into it, re-sends and revokes
select public.invite_team_members(array['pm@mesa.com'], 'pm', (select id from public.orgs where name = 'Mesa Doors')) is not null;
select public.resend_org_invite((select id from public.org_invites where email = 'pm@mesa.com')) is not null;
select public.revoke_org_invite((select id from public.org_invites where email = 'pm@mesa.com')) is not null;
reset role;
select pg_temp.check(pg_temp.mails('team_invite', 'mia@mesa.com') = 1, 'owner emailed');
select pg_temp.check(pg_temp.mails('team_invite', 'pm@mesa.com') = 2, 'invite and resend emailed');

-- the owner signs up and runs the company
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000b11', 'mia@mesa.com', '{"role":"client"}');
select pg_temp.check((select role::text || status::text || org_role || (o.name) from public.profiles p join public.orgs o on o.id = p.org_id
                      where p.id = '00000000-0000-0000-0000-000000000b11') = 'vendorpendingadminMesa Doors', 'owner joins the company as its admin, pending');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000b11';
select pg_temp.expect_error($$select public.invite_team_members(array['early@mesa.com'], 'pm')$$, 'only your team admin');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select active_members = 0 and members = 1 from public.admin_orgs() where name = 'Mesa Doors'), 'pending owner counted, not active');
select (public.approve_user('00000000-0000-0000-0000-000000000b11')).org_role = 'admin';
select pg_temp.check((select count(*) from public.orgs where name = 'Mesa Doors') = 1
  and (select o.name from public.profiles p join public.orgs o on o.id = p.org_id where p.id = '00000000-0000-0000-0000-000000000b11') = 'Mesa Doors', 'approval keeps the company (no second one)');
select pg_temp.check((select active_members = 1 and admins = '{mia@mesa.com}' from public.admin_orgs() where name = 'Mesa Doors'), 'counts and admins listed');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000b11';
select pg_temp.check((select count(*) from public.invite_team_members(array['est@mesa.com'], 'pm')) = 1, 'the new team admin invites their team');
reset role;
set role anon;
select pg_temp.expect_error($$select * from public.admin_orgs()$$, 'permission denied');
reset role;
