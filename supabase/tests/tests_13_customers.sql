-- ===== Customers by invitation
-- Cast: Northgate (owner9 admin, pm9 pm), vendor b (another company), client c (existing customer), admin a.
-- New: dana (signs up from an invite), supplier d (can't be invited as a customer).
reset role;
select set_config('t.ng', (select org_id::text from public.profiles where id = '00000000-0000-0000-0000-0000000009a0'), false) is not null;
select set_config('t.vb', (select org_id::text from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), false) is not null;
set role authenticated;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.expect_error($$select public.invite_customer('not-an-email')$$, 'valid email');
select pg_temp.expect_error($$select public.invite_customer('supplier@x.com')$$, 'supplier account');
select (public.invite_customer(' Dana@X.com ', 'Dana Diaz', 'Send us the plan set for Canyon Ridge.')).email = 'dana@x.com';
select (public.invite_customer('dana@x.com', 'Dana Diaz')).name = 'Dana Diaz';
select set_config('t.inv', (select id::text from public.customer_invites where email = 'dana@x.com' and revoked_at is null), false) is not null;
select pg_temp.check((select count(*) from public.customer_invites where email = 'dana@x.com' and revoked_at is null) = 1, 're-inviting replaces the open invite');
reset role;
select pg_temp.check(pg_temp.mails('customer_invite', 'dana@x.com') = 2, 'the customer is emailed the link');
select pg_temp.check((select payload->>'org_name' = 'Northgate Window & Door' and payload->>'existing' = 'false'
                       from public.email_outbox where template = 'customer_invite' order by id desc limit 1), 'email names the company, new account');
set role anon;
select pg_temp.check((select org_name || '|' || state || '|' || email from public.customer_invite_info(current_setting('t.inv')::uuid)) = 'Northgate Window & Door|open|dana@x.com', 'the link page works signed out');
select pg_temp.expect_error($$select * from public.customer_invites$$, 'permission denied');
reset role;

-- another company sees none of Northgate's invites
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.customer_invites) = 0, 'invites are private to the company');
select pg_temp.expect_error($$select public.revoke_customer_invite(current_setting('t.inv')::uuid)$$, 'invite not found');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.expect_error($$select public.invite_customer('x@x.com')$$, 'not allowed to invite');
reset role;

-- dana signs up from the link: linked to Northgate, still waits for an admin
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000da0', 'dana@x.com', '{"role":"client","full_name":"Dana Diaz"}');
select pg_temp.check((select role::text || status::text from public.profiles where id = '00000000-0000-0000-0000-000000000da0') = 'clientpending', 'invited customers wait for approval');
select pg_temp.check((select org_id = current_setting('t.ng')::uuid from public.client_vendors where client_id = '00000000-0000-0000-0000-000000000da0'), 'sign-up links the customer to the company');
select pg_temp.check((select accepted_at is not null from public.customer_invites where id = current_setting('t.inv')::uuid), 'the invite is used up');
select pg_temp.check(pg_temp.mails('customer_joined', 'pm9@x.com') = 1, 'the inviter hears the customer joined');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select (public.approve_user('00000000-0000-0000-0000-000000000da0')).status = 'approved';

-- dana's request goes to Northgate only
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000da0';
select pg_temp.expect_error($$insert into public.projects (title, type, org_id) values ('Wrong vendor', 'door', current_setting('t.vb')::uuid)$$, 'vendors who invited you');
insert into public.projects (id, title, type, org_id) values ('11111111-1111-1111-1111-111111110d00', 'Canyon Ridge doors', 'door', current_setting('t.ng')::uuid);
select pg_temp.expect_error($$update public.projects set org_id = current_setting('t.vb')::uuid where id = '11111111-1111-1111-1111-111111110d00'$$, 'vendors who invited you');
insert into storage.objects (bucket_id, name) values ('project-documents', '11111111-1111-1111-1111-111111110d00/set.pdf');
insert into public.project_documents (project_id, name, storage_path) values ('11111111-1111-1111-1111-111111110d00', 'set.pdf', '11111111-1111-1111-1111-111111110d00/set.pdf');
select public.submit_project('11111111-1111-1111-1111-111111110d00') is not null;
reset role;
select pg_temp.check((select count(*) from public.email_outbox where template = 'project_submitted' and payload->>'project_id' = '11111111-1111-1111-1111-111111110d00') >= 1
  and (select bool_and(p.org_id = current_setting('t.ng')::uuid and p.org_role = 'admin') from public.email_outbox e join public.profiles p on p.email = e.to_email
        where e.template = 'project_submitted' and e.payload->>'project_id' = '11111111-1111-1111-1111-111111110d00'), 'only the company''s admins hear about the request');
set role authenticated;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.check((select count(*) from public.projects where id = '11111111-1111-1111-1111-111111110d00') = 1, 'the invited company sees the request');
select pg_temp.check((select requests from public.org_customers() where email = 'dana@x.com') = 1, 'customer list counts their requests');
select pg_temp.check((select count(*) from public.profiles where id = '00000000-0000-0000-0000-000000000da0') = 1, 'vendors see their customers');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.projects where id = '11111111-1111-1111-1111-111111110d00') = 0, 'other companies don''t see it');
select pg_temp.check((select count(*) from public.project_documents where project_id = '11111111-1111-1111-1111-111111110d00') = 0, 'nor its plans');
select pg_temp.check((select count(*) from public.profiles where id = '00000000-0000-0000-0000-000000000da0') = 0, 'nor the customer');
select pg_temp.expect_error($$insert into public.proposals (project_id, data) values ('11111111-1111-1111-1111-111111110d00', '{}')$$, 'row-level security');
select pg_temp.check((select count(*) from public.projects where id = '11111111-1111-1111-1111-111111110a00') = 1, 'older requests (no company) stay open to every vendor');

-- an existing customer accepts with the account they have
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select (public.invite_customer('client@x.com')).email = 'client@x.com';
reset role;
select pg_temp.check((select payload->>'existing' from public.email_outbox where template = 'customer_invite' and to_email = 'client@x.com' order by id desc limit 1) = 'true', 'existing accounts get an accept link');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.expect_error($$select public.accept_customer_invite((select id from public.customer_invites where email = 'client@x.com'))$$, 'expired or was withdrawn');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.my_customer_invites()) = 1, 'customers see invites to their email');
select (public.accept_customer_invite((select id from public.my_customer_invites() limit 1))).org_id = current_setting('t.vb')::uuid;
select pg_temp.check((select count(*) from public.my_customer_invites()) = 0, 'accepted invites leave the list');
select pg_temp.check((select count(*) from public.client_vendors) = 1, 'customers see their own vendors');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.expect_error($$select public.invite_customer('client@x.com')$$, 'already your customer');
-- withdraw and resend
select (public.invite_customer('eve@x.com')).email = 'eve@x.com';
select (public.resend_customer_invite((select id from public.customer_invites where email = 'eve@x.com'))).email = 'eve@x.com';
select (public.revoke_customer_invite((select id from public.customer_invites where email = 'eve@x.com'))).revoked_at is not null;
select pg_temp.expect_error($$select public.resend_customer_invite((select id from public.customer_invites where email = 'eve@x.com'))$$, 'invite not found');
reset role;
-- a withdrawn invite doesn't link on sign-up
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-000000000ee0', 'eve@x.com', '{"role":"client"}');
select pg_temp.check((select count(*) from public.client_vendors where client_id = '00000000-0000-0000-0000-000000000ee0') = 0, 'withdrawn invites don''t link');

set role anon;
select pg_temp.expect_error($$select public.invite_customer('x@x.com')$$, 'permission denied');
reset role;
