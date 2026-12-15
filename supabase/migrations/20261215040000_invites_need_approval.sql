-- Every new account waits for a platform admin, invited or not.
-- Before: signing up with an open team invite (or accepting one while pending) made the account approved at once.
-- Now: the invite still puts the person in the company with the invited role, but they stay pending, finish onboarding
-- (which emails the admins, as for every sign-up), and get their permissions when an admin approves them
-- (approve_user already gives vendors their company role's permissions and keeps the company they joined).
-- Accounts an admin already approved can still accept an invite without a new approval.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.org_invites;
begin
  insert into public.profiles (id, email, role, full_name)
  values (new.id, new.email,
          (case new.raw_user_meta_data->>'role'
             when 'vendor' then 'vendor' when 'supplier' then 'supplier' else 'client' end)::public.user_role,
          new.raw_user_meta_data->>'full_name');
  select * into inv from public.org_invites
   where lower(email) = lower(new.email) and accepted_at is null and revoked_at is null and expires_at > now()
   order by created_at desc limit 1;
  if found then
    perform set_config('app.via_rpc', 'on', true);
    update public.profiles
       set role = 'vendor', org_id = inv.org_id, org_role = inv.org_role, permissions = '{}',
           company_name = (select name from public.orgs where id = inv.org_id)
     where id = new.id;  -- status stays pending, onboarded stays false
    update public.org_invites set accepted_at = now(), accepted_by = new.id where id = inv.id;
    insert into public.email_outbox (to_email, template, payload)
    select a.email, 'team_invite_accepted', jsonb_build_object('email', new.email, 'role', inv.org_role, 'pending', true)
    from public.profiles a where a.id = inv.invited_by;
  end if;
  return new;
end $$;

create or replace function public.accept_org_invite(p_invite_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare inv public.org_invites; me public.profiles; approved boolean;
begin
  perform public.require_login();
  select * into me from public.profiles where id = auth.uid() for update;
  select * into inv from public.org_invites
   where id = p_invite_id and lower(email) = lower(me.email) and accepted_at is null and revoked_at is null and expires_at > now()
   for update;
  if not found then raise exception 'this invite has expired or was withdrawn; ask for a new one' using errcode = 'P0002'; end if;
  if me.status = 'approved' and me.role <> 'vendor' then
    raise exception 'this email already has a % account; ask your team admin to invite a different address', me.role using errcode = '22023';
  end if;
  if me.status = 'suspended' then raise exception 'this account is suspended' using errcode = '42501'; end if;
  if me.org_id is not null and me.org_id <> inv.org_id and me.org_role = 'admin'
     and exists (select 1 from public.profiles where org_id = me.org_id and id <> me.id and status = 'approved')
     and not exists (select 1 from public.profiles where org_id = me.org_id and id <> me.id and status = 'approved' and org_role = 'admin') then
    raise exception 'you are the only admin of your current company; make someone else admin first' using errcode = '22023';
  end if;
  approved := me.status = 'approved';
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles
     set role = 'vendor', org_id = inv.org_id, org_role = inv.org_role,
         permissions = case when approved then public.org_role_perms(inv.org_id, inv.org_role) else '{}' end,
         company_name = (select name from public.orgs where id = inv.org_id)
   where id = me.id returning * into me;  -- status unchanged: pending accounts still wait for an admin
  update public.org_invites set accepted_at = now(), accepted_by = me.id where id = inv.id;
  insert into public.email_outbox (to_email, template, payload)
  select a.email, 'team_invite_accepted', jsonb_build_object('email', me.email, 'role', inv.org_role, 'pending', not approved)
  from public.profiles a where a.id = inv.invited_by;
  return me;
end $$;
