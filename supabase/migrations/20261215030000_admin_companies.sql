-- Admin: create vendor companies (workspaces) and manage their invites.
--   admin_create_org(name, city, owner_email): a new company; the owner is invited as its team admin (joins on sign-up,
--     or with accept_org_invite if they already have an account).
--   admin_orgs(): every company with member / admin / open-invite counts.
--   invite_team_members gets p_org_id (admins only) so an admin can invite people into any company;
--   resend / revoke work for admins on any company's invites.

create function public.require_org_manager(p_org uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_login();
  if p_org is null then return public.require_team_admin(); end if;
  if public.is_admin() then
    if not exists (select 1 from public.orgs where id = p_org) then raise exception 'company not found' using errcode = 'P0002'; end if;
    return p_org;
  end if;
  if p_org = public.my_org() and public.has_perm('team.manage') then return p_org; end if;
  raise exception 'only your team admin can do that' using errcode = '42501';
end $$;

drop function public.invite_team_members(text[], text);
create function public.invite_team_members(p_emails text[], p_role text, p_org_id uuid default null)
returns setof public.org_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_org_manager(p_org_id); e text; inv public.org_invites; org_name text;
begin
  if p_role not in ('admin','pm','purchasing','drafter') then raise exception 'unknown role %', p_role using errcode = '22023'; end if;
  if coalesce(cardinality(p_emails), 0) = 0 then raise exception 'add at least one email' using errcode = '22023'; end if;
  if cardinality(p_emails) > 50 then raise exception 'invite at most 50 people at a time' using errcode = '22023'; end if;
  select name into org_name from public.orgs where id = o;
  for e in select distinct lower(btrim(x)) from unnest(p_emails) x where btrim(x) <> '' loop
    if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception '"%" is not an email address', e using errcode = '22023'; end if;
    if exists (select 1 from public.profiles where lower(email) = e and org_id = o) then
      raise exception '% is already on the team', e using errcode = '22023'; end if;
    update public.org_invites set revoked_at = now()
     where org_id = o and lower(email) = e and accepted_at is null and revoked_at is null;
    insert into public.org_invites (org_id, email, org_role, invited_by) values (o, e, p_role, auth.uid()) returning * into inv;
    insert into public.email_outbox (to_email, template, payload)
    values (e, 'team_invite', jsonb_build_object('org', org_name, 'role', p_role, 'by', public.org_name_for(auth.uid()),
                                                 'email', e, 'expires_at', inv.expires_at));
    return next inv;
  end loop;
end $$;

create or replace function public.resend_org_invite(p_invite_id uuid)
returns public.org_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_org_manager(coalesce((select org_id from public.org_invites where id = p_invite_id and public.is_admin()), public.my_org()));
        inv public.org_invites;
begin
  update public.org_invites set expires_at = now() + interval '7 days', invited_by = auth.uid()
   where id = p_invite_id and org_id = o and accepted_at is null and revoked_at is null returning * into inv;
  if not found then raise exception 'invite not found' using errcode = 'P0002'; end if;
  insert into public.email_outbox (to_email, template, payload)
  values (inv.email, 'team_invite', jsonb_build_object('org', (select name from public.orgs where id = o), 'role', inv.org_role,
                                                       'by', public.org_name_for(auth.uid()), 'email', inv.email, 'expires_at', inv.expires_at));
  return inv;
end $$;

create or replace function public.revoke_org_invite(p_invite_id uuid)
returns public.org_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_org_manager(coalesce((select org_id from public.org_invites where id = p_invite_id and public.is_admin()), public.my_org()));
        inv public.org_invites;
begin
  update public.org_invites set revoked_at = now()
   where id = p_invite_id and org_id = o and accepted_at is null and revoked_at is null returning * into inv;
  if not found then raise exception 'invite not found' using errcode = 'P0002'; end if;
  return inv;
end $$;

create function public.admin_create_org(p_name text, p_city text, p_owner_email text)
returns public.orgs language plpgsql security definer set search_path = public as $$
declare o public.orgs; e text := lower(btrim(coalesce(p_owner_email, ''))); existing public.profiles;
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 1 and 200 then
    raise exception 'give the company a name (200 characters max)' using errcode = '22023'; end if;
  if length(p_city) > 120 then raise exception 'the city is too long' using errcode = '22023'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'add the email of the company''s first admin' using errcode = '22023'; end if;
  if exists (select 1 from public.orgs where lower(btrim(name)) = lower(btrim(p_name))) then
    raise exception 'a company called % already exists', btrim(p_name) using errcode = '23505'; end if;
  select * into existing from public.profiles where lower(email) = e;
  if found and existing.role = 'vendor' and existing.org_id is not null then
    raise exception '% already belongs to %', e, (select name from public.orgs where id = existing.org_id) using errcode = '22023'; end if;
  if found and existing.role in ('client','supplier','admin') then
    raise exception '% already has a % account', e, existing.role using errcode = '22023'; end if;
  insert into public.orgs (name, city) values (btrim(p_name), nullif(btrim(p_city), '')) returning * into o;
  perform public.invite_team_members(array[e], 'admin', o.id);
  return o;
end $$;

create function public.admin_orgs()
returns table (id uuid, name text, city text, created_at timestamptz, members int, active_members int,
               admins text[], open_invites int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query
  select o.id, o.name, o.city, o.created_at,
         (select count(*)::int from public.profiles p where p.org_id = o.id and p.org_role is not null),
         (select count(*)::int from public.profiles p where p.org_id = o.id and p.org_role is not null and p.status = 'approved'),
         coalesce((select array_agg(coalesce(nullif(p.full_name, ''), p.email) order by p.created_at)
                     from public.profiles p where p.org_id = o.id and p.org_role = 'admin'), '{}'),
         (select count(*)::int from public.org_invites i
           where i.org_id = o.id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
  from public.orgs o order by o.name;
end $$;

revoke execute on function
  public.require_org_manager(uuid), public.invite_team_members(text[], text, uuid),
  public.admin_create_org(text, text, text), public.admin_orgs()
from public, anon;
grant execute on function
  public.invite_team_members(text[], text, uuid), public.admin_create_org(text, text, text), public.admin_orgs()
to authenticated;
