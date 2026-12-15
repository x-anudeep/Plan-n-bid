-- =====================================================================
-- PLAN-N-BID — Phase 9: vendor teams (front-end prototype "Team" screen)
--   a) orgs: one company per vendor; profiles.org_id + org_role (admin, pm, purchasing, drafter)
--   b) proposals, rate cards and bid requests belong to the vendor's org: teammates share them
--   c) team permissions: a matrix per org (role -> permissions); admins always have all of them
--   d) invites by email (7 days); signing up with an invited email joins the team, approved
--   e) team RPCs: invite, resend, revoke, change role, deactivate, reactivate, permission matrix
--   f) company profile ("Why <vendor>" page of the quotation) is editable by team admins
-- =====================================================================

-- ---------- a) schema ------------------------------------------------
create table public.orgs (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(btrim(name)) between 1 and 200),
  city              text check (city is null or length(city) <= 120),
  -- quotation page 2: {about, stats[{value,label}], certifications[], products[], differentiators[{title,text}],
  --                    projects[{name,year,scope}], warranty, safety}
  profile           jsonb not null default '{}' check (jsonb_typeof(profile) = 'object'),
  -- {"pm": [...], "purchasing": [...], "drafter": [...]}; a missing role uses the defaults
  role_permissions  jsonb not null default '{}' check (jsonb_typeof(role_permissions) = 'object'),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger touch before update on public.orgs for each row execute function public.touch_updated_at();

alter table public.profiles
  add column if not exists org_id   uuid references public.orgs(id),
  add column if not exists org_role text check (org_role in ('admin','pm','purchasing','drafter'));
create index on public.profiles (org_id);

create table public.org_invites (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.orgs(id) on delete cascade,
  email        text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  org_role     text not null check (org_role in ('admin','pm','purchasing','drafter')),
  invited_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  accepted_by  uuid references public.profiles(id) on delete set null,
  revoked_at   timestamptz
);
create index on public.org_invites (org_id);
create index on public.org_invites (lower(email));

alter table public.proposals    add column if not exists org_id uuid references public.orgs(id);
alter table public.rate_cards   add column if not exists org_id uuid references public.orgs(id);
alter table public.bid_requests add column if not exists org_id uuid references public.orgs(id);
create index on public.proposals (org_id);
create index on public.rate_cards (org_id);
create index on public.bid_requests (org_id);

-- ---------- c) permissions -------------------------------------------
create or replace function public.known_permissions() returns text[] language sql immutable as $$
  select array['project.submit','proposal.create','bid_request.create','ratecard.manage','bid.submit',
               'project.assign','estimate.manage','po.manage','field.manage','prices.view','team.manage']
$$;

-- Team roles and what they can do by default (the prototype's permission matrix).
create function public.org_role_default_perms(r text) returns text[] language sql immutable as $$
  select case r
    when 'admin'      then array['bid_request.create','estimate.manage','field.manage','po.manage','prices.view',
                                 'project.assign','proposal.create','ratecard.manage','team.manage']
    when 'pm'         then array['bid_request.create','estimate.manage','field.manage','po.manage','prices.view',
                                 'project.assign','proposal.create','ratecard.manage']
    when 'purchasing' then array['bid_request.create','field.manage','po.manage','prices.view']
    when 'drafter'    then array['field.manage']
    else array[]::text[] end
$$;

create function public.org_role_perms(p_org uuid, r text) returns text[]
language sql stable security definer set search_path = public as $$
  select case
    when r = 'admin' then public.org_role_default_perms('admin')
    else coalesce(
      (select array(select x from jsonb_array_elements_text(o.role_permissions -> r) x order by x)
       from public.orgs o where o.id = p_org and jsonb_typeof(o.role_permissions -> r) = 'array'),
      public.org_role_default_perms(r)) end
$$;

-- A newly approved vendor is the admin of their own company.
create or replace function public.default_permissions(r public.user_role) returns text[]
language sql immutable as $$
  select case r
    when 'client'   then array['project.submit']
    when 'vendor'   then public.org_role_default_perms('admin')
    when 'supplier' then array['bid.submit']
    else array[]::text[] end
$$;

-- The signed-in vendor's org (null when not an approved vendor: deactivated members lose access at once).
create function public.my_org() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.profiles where id = auth.uid() and role = 'vendor' and status = 'approved'
$$;

create function public.same_org(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.org_id is not null and p.org_id = public.my_org())
$$;

create function public.org_name_for(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(company_name), ''), nullif(btrim(full_name), ''), split_part(email, '@', 1))
  from public.profiles where id = uid
$$;

-- ---------- a/b) backfill: one org per existing vendor; their rows move to it ---------
do $$
declare r record; o uuid;
begin
  for r in select * from public.profiles where role = 'vendor' and org_id is null loop
    insert into public.orgs (name) values (public.org_name_for(r.id)) returning id into o;
    update public.profiles
       set org_id = o, org_role = 'admin',
           permissions = case when status = 'approved'
             then array(select distinct x from unnest(permissions || public.org_role_default_perms('admin')) x order by x)
             else permissions end
     where id = r.id;
  end loop;
end $$;
update public.proposals x    set org_id = p.org_id from public.profiles p where p.id = x.vendor_id and x.org_id is null;
update public.rate_cards x   set org_id = p.org_id from public.profiles p where p.id = x.vendor_id and x.org_id is null;
update public.bid_requests x set org_id = p.org_id from public.profiles p where p.id = x.vendor_id and x.org_id is null;

-- New rows take the author's org; nobody moves a row to another org.
-- Named "aa_" so it runs before the "version" trigger (triggers fire in name order).
create function public.set_org_id() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.org_id := (select org_id from public.profiles where id = new.vendor_id);
  else
    new.org_id := old.org_id;
  end if;
  return new;
end $$;
create trigger aa_set_org before insert or update on public.proposals    for each row execute function public.set_org_id();
create trigger aa_set_org before insert or update on public.rate_cards   for each row execute function public.set_org_id();
create trigger aa_set_org before insert or update on public.bid_requests for each row execute function public.set_org_id();

-- Versions count per company, so a teammate's revision is v2, not a second v1.
create or replace function public.next_proposal_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select coalesce(max(version_number), 0) + 1 into new.version_number
  from public.proposals where project_id = new.project_id and org_id is not distinct from new.org_id;
  return new;
end $$;

-- A vendor who becomes approved, or whose role becomes vendor, gets a company (as its admin).
create function public.ensure_vendor_org() returns trigger
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if new.role = 'vendor' and new.org_id is null and new.status = 'approved' then
    insert into public.orgs (name)
    values (coalesce(nullif(btrim(new.company_name), ''), nullif(btrim(new.full_name), ''), split_part(new.email, '@', 1)))
    returning id into o;
    new.org_id := o;
    new.org_role := 'admin';
  elsif new.role <> 'vendor' and old.role = 'vendor' then
    new.org_id := null;
    new.org_role := null;
  end if;
  return new;
end $$;
create trigger ensure_vendor_org before update on public.profiles
  for each row execute function public.ensure_vendor_org();

-- Only team RPCs (or an admin) change org_id / org_role.
create or replace function public.guard_profile() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_admin() and not public.via_rpc() then
    if new.role is distinct from old.role or new.status is distinct from old.status
       or new.permissions is distinct from old.permissions or new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.org_id is distinct from old.org_id or new.org_role is distinct from old.org_role then
      raise exception 'only an admin can change role, status, permissions or email' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- approve: vendors get their team role's permissions (admin of a new company unless they joined one)
create or replace function public.approve_user(p_user_id uuid, p_permissions text[] default null)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare pr public.profiles;
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles set status = 'approved' where id = p_user_id returning * into pr;  -- ensure_vendor_org fires
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;
  update public.profiles
     set permissions = coalesce(p_permissions,
           case when pr.role = 'vendor' then public.org_role_perms(pr.org_id, coalesce(pr.org_role, 'admin'))
                else public.default_permissions(pr.role) end)
   where id = p_user_id returning * into pr;
  insert into public.email_outbox (to_email, template, payload)
  values (pr.email, 'account_approved', jsonb_build_object('role', pr.role));
  return pr;
end $$;

-- ---------- d) invites -------------------------------------------------
-- Signing up with an invited email: approved vendor in that team (no admin approval needed: the team admin vouched).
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
       set role = 'vendor', status = 'approved', org_id = inv.org_id, org_role = inv.org_role, onboarded = true,
           permissions = public.org_role_perms(inv.org_id, inv.org_role),
           company_name = (select name from public.orgs where id = inv.org_id)
     where id = new.id;
    update public.org_invites set accepted_at = now(), accepted_by = new.id where id = inv.id;
    insert into public.email_outbox (to_email, template, payload)
    select a.email, 'team_invite_accepted', jsonb_build_object('email', new.email, 'role', inv.org_role)
    from public.profiles a where a.id = inv.invited_by;
  end if;
  return new;
end $$;

-- An existing account accepts an invite (e.g. a pending vendor, or someone moving companies).
create function public.accept_org_invite(p_invite_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare inv public.org_invites; me public.profiles;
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
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles
     set role = 'vendor', status = 'approved', org_id = inv.org_id, org_role = inv.org_role, onboarded = true,
         permissions = public.org_role_perms(inv.org_id, inv.org_role),
         company_name = (select name from public.orgs where id = inv.org_id)
   where id = me.id returning * into me;
  update public.org_invites set accepted_at = now(), accepted_by = me.id where id = inv.id;
  insert into public.email_outbox (to_email, template, payload)
  select a.email, 'team_invite_accepted', jsonb_build_object('email', me.email, 'role', inv.org_role)
  from public.profiles a where a.id = inv.invited_by;
  return me;
end $$;

-- Open invites for the signed-in user's email (shown on /join).
create function public.my_org_invites()
returns table (id uuid, org_id uuid, org_name text, org_role text, invited_by_name text, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.org_id, o.name, i.org_role, coalesce(nullif(btrim(b.full_name), ''), b.email), i.created_at, i.expires_at
  from public.org_invites i
  join public.orgs o on o.id = i.org_id
  left join public.profiles b on b.id = i.invited_by
  where lower(i.email) = lower((select email from public.profiles where id = auth.uid()))
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  order by i.created_at desc
$$;

-- ---------- e) team RPCs ----------------------------------------------
create function public.require_team_admin() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.my_org();
begin
  perform public.require_login();
  if o is null or not public.has_perm('team.manage') then
    raise exception 'only your team admin can do that' using errcode = '42501'; end if;
  return o;
end $$;

-- Everyone on the team (any status), with their last sign-in.
create function public.team_members()
returns table (id uuid, email text, full_name text, org_role text, status public.user_status,
               permissions text[], last_sign_in_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, p.full_name, p.org_role, p.status, p.permissions, u.last_sign_in_at, p.created_at
  from public.profiles p left join auth.users u on u.id = p.id
  where p.org_id = public.my_org() and p.org_role is not null
  order by p.status, coalesce(p.full_name, p.email)
$$;

create function public.invite_team_members(p_emails text[], p_role text)
returns setof public.org_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_team_admin(); e text; inv public.org_invites; org_name text;
begin
  if p_role not in ('admin','pm','purchasing','drafter') then raise exception 'unknown role %', p_role using errcode = '22023'; end if;
  if coalesce(cardinality(p_emails), 0) = 0 then raise exception 'add at least one email' using errcode = '22023'; end if;
  if cardinality(p_emails) > 50 then raise exception 'invite at most 50 people at a time' using errcode = '22023'; end if;
  select name into org_name from public.orgs where id = o;
  for e in select distinct lower(btrim(x)) from unnest(p_emails) x where btrim(x) <> '' loop
    if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception '"%" is not an email address', e using errcode = '22023'; end if;
    if exists (select 1 from public.profiles where lower(email) = e and org_id = o) then
      raise exception '% is already on your team', e using errcode = '22023'; end if;
    update public.org_invites set revoked_at = now()
     where org_id = o and lower(email) = e and accepted_at is null and revoked_at is null;
    insert into public.org_invites (org_id, email, org_role, invited_by) values (o, e, p_role, auth.uid()) returning * into inv;
    insert into public.email_outbox (to_email, template, payload)
    values (e, 'team_invite', jsonb_build_object('org', org_name, 'role', p_role, 'by', public.org_name_for(auth.uid()),
                                                 'email', e, 'expires_at', inv.expires_at));
    return next inv;
  end loop;
end $$;

create function public.resend_org_invite(p_invite_id uuid)
returns public.org_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_team_admin(); inv public.org_invites;
begin
  update public.org_invites set expires_at = now() + interval '7 days', invited_by = auth.uid()
   where id = p_invite_id and org_id = o and accepted_at is null and revoked_at is null returning * into inv;
  if not found then raise exception 'invite not found' using errcode = 'P0002'; end if;
  insert into public.email_outbox (to_email, template, payload)
  values (inv.email, 'team_invite', jsonb_build_object('org', (select name from public.orgs where id = o), 'role', inv.org_role,
                                                       'by', public.org_name_for(auth.uid()), 'email', inv.email, 'expires_at', inv.expires_at));
  return inv;
end $$;

create function public.revoke_org_invite(p_invite_id uuid)
returns public.org_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_team_admin(); inv public.org_invites;
begin
  update public.org_invites set revoked_at = now()
   where id = p_invite_id and org_id = o and accepted_at is null and revoked_at is null returning * into inv;
  if not found then raise exception 'invite not found' using errcode = 'P0002'; end if;
  return inv;
end $$;

-- The last active admin can't be demoted or deactivated (someone has to manage the team).
create function public.is_last_admin(p_user uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_user and org_id = p_org and org_role = 'admin' and status = 'approved')
     and not exists (select 1 from public.profiles where org_id = p_org and id <> p_user and org_role = 'admin' and status = 'approved')
$$;

create function public.set_member_role(p_user_id uuid, p_role text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_team_admin(); pr public.profiles;
begin
  if p_role not in ('admin','pm','purchasing','drafter') then raise exception 'unknown role %', p_role using errcode = '22023'; end if;
  select * into pr from public.profiles where id = p_user_id and org_id = o for update;
  if not found then raise exception 'team member not found' using errcode = 'P0002'; end if;
  if p_role <> 'admin' and public.is_last_admin(p_user_id, o) then
    raise exception 'make someone else admin first: a team needs at least one admin' using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles set org_role = p_role, permissions = public.org_role_perms(o, p_role)
   where id = p_user_id returning * into pr;
  return pr;
end $$;

create function public.deactivate_member(p_user_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_team_admin(); pr public.profiles;
begin
  if p_user_id = auth.uid() then raise exception 'you cannot deactivate yourself' using errcode = '22023'; end if;
  select * into pr from public.profiles where id = p_user_id and org_id = o for update;
  if not found then raise exception 'team member not found' using errcode = 'P0002'; end if;
  if pr.status <> 'approved' then raise exception 'only active members can be deactivated' using errcode = '22023'; end if;
  if public.is_last_admin(p_user_id, o) then raise exception 'a team needs at least one admin' using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles set status = 'suspended' where id = p_user_id returning * into pr;
  return pr;
end $$;

create function public.reactivate_member(p_user_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_team_admin(); pr public.profiles;
begin
  select * into pr from public.profiles where id = p_user_id and org_id = o for update;
  if not found then raise exception 'team member not found' using errcode = 'P0002'; end if;
  if pr.status <> 'suspended' then raise exception 'only deactivated members can be reactivated' using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles set status = 'approved', permissions = public.org_role_perms(o, coalesce(pr.org_role, 'drafter'))
   where id = p_user_id returning * into pr;
  return pr;
end $$;

-- Matrix: {"pm": [...], "purchasing": [...], "drafter": [...]}. Admin always has everything; only admins manage the team.
create function public.set_role_permissions(p_matrix jsonb)
returns public.orgs language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_team_admin(); r text; bad text; og public.orgs;
  allowed text[] := array['bid_request.create','estimate.manage','field.manage','po.manage','prices.view',
                          'project.assign','proposal.create','ratecard.manage'];
begin
  if p_matrix is null or jsonb_typeof(p_matrix) <> 'object' then raise exception 'send a role -> permissions object' using errcode = '22023'; end if;
  for r in select jsonb_object_keys(p_matrix) loop
    if r not in ('pm','purchasing','drafter') then raise exception 'unknown or fixed role %', r using errcode = '22023'; end if;
    if jsonb_typeof(p_matrix -> r) <> 'array' then raise exception 'permissions for % must be a list', r using errcode = '22023'; end if;
    select x into bad from jsonb_array_elements_text(p_matrix -> r) x where x <> all (allowed) limit 1;
    if bad is not null then raise exception 'permission % cannot be given to a team role', bad using errcode = '22023'; end if;
  end loop;
  perform set_config('app.via_rpc', 'on', true);
  update public.orgs set role_permissions = p_matrix where id = o returning * into og;
  update public.profiles set permissions = public.org_role_perms(o, org_role)
   where org_id = o and org_role <> 'admin' and status = 'approved';
  return og;
end $$;

-- f) company profile; the matrix only changes through set_role_permissions
create function public.guard_org() returns trigger language plpgsql as $$
begin
  if new.role_permissions is distinct from old.role_permissions and auth.uid() is not null
     and not public.via_rpc() and not public.is_admin() then
    raise exception 'change team permissions from the Team page' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_org before update on public.orgs for each row execute function public.guard_org();

-- ---------- b) RLS: vendor data is shared inside the company ---------------
alter table public.orgs        enable row level security;
alter table public.org_invites enable row level security;

-- Company names and "Why us" pages are shown to clients and suppliers: any signed-in user may read them.
create policy orgs_select on public.orgs for select to authenticated using (auth.uid() is not null);
create policy orgs_update on public.orgs for update to authenticated
  using ((id = public.my_org() and public.has_perm('team.manage')) or public.is_admin())
  with check ((id = public.my_org() and public.has_perm('team.manage')) or public.is_admin());

create policy org_invites_select on public.org_invites for select to authenticated
  using ((org_id = public.my_org() and public.has_perm('team.manage')) or public.is_admin());

drop policy rate_cards_select on public.rate_cards;
drop policy rate_cards_insert on public.rate_cards;
drop policy rate_cards_update on public.rate_cards;
drop policy rate_cards_delete on public.rate_cards;
create policy rate_cards_select on public.rate_cards for select to authenticated
  using (org_id = public.my_org() or public.is_admin());
create policy rate_cards_insert on public.rate_cards for insert to authenticated
  with check (vendor_id = auth.uid() and org_id = public.my_org() and public.has_perm('ratecard.manage'));
create policy rate_cards_update on public.rate_cards for update to authenticated
  using (org_id = public.my_org() and public.has_perm('ratecard.manage'))
  with check (org_id = public.my_org());
create policy rate_cards_delete on public.rate_cards for delete to authenticated
  using (org_id = public.my_org() and public.has_perm('ratecard.manage'));

drop policy proposals_select on public.proposals;
drop policy proposals_insert on public.proposals;
drop policy proposals_update on public.proposals;
drop policy proposals_delete on public.proposals;
create policy proposals_select on public.proposals for select to authenticated
  using (org_id = public.my_org() or public.is_admin()
         or (status <> 'draft' and public.owns_project(project_id)));
create policy proposals_insert on public.proposals for insert to authenticated
  with check (vendor_id = auth.uid() and org_id = public.my_org() and status = 'draft'
              and public.has_perm('proposal.create') and public.vendor_can_see_project(project_id));
create policy proposals_update on public.proposals for update to authenticated
  using (org_id = public.my_org() and status = 'draft')
  with check (org_id = public.my_org() and public.has_perm('proposal.create'));
create policy proposals_delete on public.proposals for delete to authenticated
  using (org_id = public.my_org() and status = 'draft');

drop policy bid_requests_select on public.bid_requests;
drop policy bid_requests_insert on public.bid_requests;
drop policy bid_requests_update on public.bid_requests;
create policy bid_requests_select on public.bid_requests for select to authenticated
  using (org_id = public.my_org() or public.is_admin() or public.invited_to_bid_request(id));
create policy bid_requests_insert on public.bid_requests for insert to authenticated
  with check (vendor_id = auth.uid() and org_id = public.my_org() and status = 'open'
              and public.has_perm('bid_request.create') and public.vendor_can_see_project(project_id));
create policy bid_requests_update on public.bid_requests for update to authenticated
  using (org_id = public.my_org() and status = 'open') with check (org_id = public.my_org());

-- invitations and bids follow the request's company
create or replace function public.owns_bid_request(brid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bid_requests where id = brid and org_id = public.my_org())
$$;

-- teammates see each other; clients/suppliers see the vendor people they deal with
create or replace function public.can_view_profile(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.my_role()
    when 'vendor' then public.is_approved_as('vendor') and (
         public.same_org(target)
      or public.user_is_approved_as(target, 'supplier')
      or exists (select 1 from public.projects where client_id = target and status <> 'draft'))
    when 'client' then exists (
         select 1 from public.proposals pr join public.projects p on p.id = pr.project_id
         where pr.vendor_id = target and p.client_id = auth.uid() and pr.status <> 'draft')
    when 'supplier' then exists (
         select 1 from public.bid_request_suppliers s join public.bid_requests br on br.id = s.bid_request_id
         where s.supplier_id = auth.uid() and br.vendor_id = target)
    else false end
$$;

-- ---------- b) RPCs that checked "my own row" now check "my company's row" ----------
create or replace function public.send_proposal(p_proposal_id uuid)
returns public.proposals language plpgsql security definer set search_path = public as $$
declare pr public.proposals; p public.projects;
begin
  perform public.require_login();
  select * into pr from public.proposals where id = p_proposal_id for update;
  if not found or pr.org_id is distinct from public.my_org() then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if not public.has_perm('proposal.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if pr.status <> 'draft' then raise exception 'only draft proposals can be sent' using errcode = '22023'; end if;
  if pr.amount is null then raise exception 'set an amount before sending' using errcode = '22023'; end if;
  select * into p from public.projects where id = pr.project_id for update;
  if p.status not in ('submitted','quoted') then
    raise exception 'project is % and no longer takes proposals', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.proposals set status = 'superseded'
   where project_id = pr.project_id and org_id = pr.org_id and status::text in ('sent','revision_requested');
  update public.proposals set status = 'sent', sent_at = now() where id = pr.id returning * into pr;
  update public.projects set status = 'quoted' where id = p.id and status = 'submitted';
  insert into public.email_outbox (to_email, template, payload)
  select c.email, 'proposal_received',
         jsonb_build_object('project_id', p.id, 'title', p.title, 'proposal_id', pr.id,
                            'amount', pr.amount, 'currency', pr.currency, 'version', pr.version_number)
  from public.profiles c where c.id = p.client_id;
  return pr;
end $$;

create or replace function public.withdraw_proposal(p_proposal_id uuid)
returns public.proposals language plpgsql security definer set search_path = public as $$
declare pr public.proposals; p public.projects;
begin
  perform public.require_login();
  select * into pr from public.proposals where id = p_proposal_id for update;
  if not found or pr.org_id is distinct from public.my_org() then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if not public.has_perm('proposal.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if pr.status::text not in ('sent','revision_requested') then
    raise exception 'only sent proposals can be withdrawn (this one is %)', pr.status using errcode = '22023'; end if;
  select * into p from public.projects where id = pr.project_id for update;
  if p.status not in ('submitted','quoted') then raise exception 'project is already %', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.proposals set status = 'withdrawn', decided_at = now() where id = pr.id returning * into pr;
  if not exists (select 1 from public.proposals
                 where project_id = p.id and status::text in ('sent','revision_requested')) then
    update public.projects set status = 'submitted' where id = p.id and status = 'quoted';
  end if;
  insert into public.email_outbox (to_email, template, payload)
  select c.email, 'proposal_withdrawn',
         jsonb_build_object('project_id', p.id, 'title', p.title, 'proposal_id', pr.id, 'version', pr.version_number)
  from public.profiles c where c.id = p.client_id;
  return pr;
end $$;

create or replace function public.award_bid(p_bid_id uuid)
returns public.bids language plpgsql security definer set search_path = public as $$
declare b public.bids; br public.bid_requests;
begin
  perform public.require_login();
  select * into b from public.bids where id = p_bid_id for update;
  if not found then raise exception 'bid not found' using errcode = 'P0002'; end if;
  select * into br from public.bid_requests where id = b.bid_request_id for update;
  if br.org_id is distinct from public.my_org() then raise exception 'bid not found' using errcode = 'P0002'; end if;
  if br.status <> 'open' then raise exception 'bid request is %', br.status using errcode = '22023'; end if;
  if b.status <> 'submitted' then raise exception 'bid is % and cannot be awarded', b.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.bids set status = 'accepted' where id = b.id returning * into b;
  update public.bids set status = 'rejected' where bid_request_id = br.id and id <> b.id and status = 'submitted';
  update public.bid_requests set status = 'awarded' where id = br.id;
  insert into public.email_outbox (to_email, template, payload)
  select s.email, 'bid_awarded', jsonb_build_object('bid_request_id', br.id, 'title', br.title, 'amount', b.amount)
  from public.profiles s where s.id = b.supplier_id;
  insert into public.email_outbox (to_email, template, payload)
  select s.email, 'bid_rejected', jsonb_build_object('bid_request_id', br.id, 'title', br.title)
  from public.profiles s
  where s.id in (select supplier_id from public.bids where bid_request_id = br.id and supplier_id <> b.supplier_id);
  return b;
end $$;

create or replace function public.close_bid_request(p_bid_request_id uuid)
returns public.bid_requests language plpgsql security definer set search_path = public as $$
declare br public.bid_requests;
begin
  perform public.require_login();
  select * into br from public.bid_requests where id = p_bid_request_id for update;
  if not found or br.org_id is distinct from public.my_org() then raise exception 'bid request not found' using errcode = 'P0002'; end if;
  if br.status <> 'open' then raise exception 'bid request is already %', br.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.bid_requests set status = 'closed' where id = br.id returning * into br;
  insert into public.email_outbox (to_email, template, payload)
  select s.email, 'bid_request_closed', jsonb_build_object('bid_request_id', br.id, 'title', br.title)
  from public.bid_request_suppliers i join public.profiles s on s.id = i.supplier_id
  where i.bid_request_id = br.id;
  return br;
end $$;

-- ---------- grants -----------------------------------------------------
revoke all on public.orgs, public.org_invites from anon;
grant select, update on public.orgs to authenticated;
grant select on public.org_invites to authenticated;
revoke insert, delete on public.orgs from authenticated;
revoke insert, update, delete on public.org_invites from authenticated;
grant all on public.orgs, public.org_invites to service_role;

revoke execute on function
  public.org_role_default_perms(text), public.org_role_perms(uuid, text), public.my_org(), public.same_org(uuid),
  public.org_name_for(uuid), public.set_org_id(), public.ensure_vendor_org(), public.accept_org_invite(uuid),
  public.my_org_invites(), public.require_team_admin(), public.team_members(), public.invite_team_members(text[], text),
  public.resend_org_invite(uuid), public.revoke_org_invite(uuid), public.is_last_admin(uuid, uuid),
  public.set_member_role(uuid, text), public.deactivate_member(uuid), public.reactivate_member(uuid),
  public.set_role_permissions(jsonb), public.guard_org()
from public, anon;
grant execute on function
  public.my_org(), public.same_org(uuid),                          -- used inside RLS policies
  public.org_role_default_perms(text), public.org_role_perms(uuid, text),
  public.accept_org_invite(uuid), public.my_org_invites(), public.team_members(),
  public.invite_team_members(text[], text), public.resend_org_invite(uuid), public.revoke_org_invite(uuid),
  public.set_member_role(uuid, text), public.deactivate_member(uuid), public.reactivate_member(uuid),
  public.set_role_permissions(jsonb)
to authenticated;
