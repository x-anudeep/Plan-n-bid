-- Customers come by invitation (2026-12-16): a vendor company invites a customer by email; the link lets them create a
-- (client) account, or accept with the one they have. Their requests go to that company only.
--   a) customer_invites, client_vendors (who invited whom), projects.org_id (the vendor a request is for)
--   b) invite_customer / resend / revoke, customer_invite_info (the link page, also signed out), accept_customer_invite,
--      my_customer_invites, org_customers
--   c) sign-up with an open invite links the account (it still waits for an admin, like every account)
--   d) vendors see requests addressed to their company (and older ones addressed to nobody); submit emails that company only
-- Every account still needs a platform admin's approval before it can submit.

-- ---------- a) tables ---------------------------------------------------
create table public.customer_invites (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.orgs(id) on delete cascade,
  email       text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name        text check (char_length(name) <= 120),
  message     text check (char_length(message) <= 1000),
  invited_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 days',
  accepted_at timestamptz,
  accepted_by uuid references public.profiles(id) on delete set null,
  revoked_at  timestamptz
);
create unique index customer_invites_open on public.customer_invites (org_id, lower(email))
  where accepted_at is null and revoked_at is null;

create table public.client_vendors (
  client_id  uuid not null references public.profiles(id) on delete cascade,
  org_id     uuid not null references public.orgs(id) on delete cascade,
  invite_id  uuid references public.customer_invites(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (client_id, org_id)
);

alter table public.projects add column if not exists org_id uuid references public.orgs(id) on delete set null;
create index if not exists projects_org on public.projects (org_id);

alter table public.customer_invites enable row level security;
alter table public.client_vendors enable row level security;
create policy customer_invites_select on public.customer_invites for select to authenticated
  using (org_id = public.my_org() or public.is_admin());
create policy client_vendors_select on public.client_vendors for select to authenticated
  using (client_id = auth.uid() or org_id = public.my_org() or public.is_admin());

-- A request goes only to a company that invited its customer (admins may do anything).
create function public.guard_project_org() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.org_id is not null and (tg_op = 'INSERT' or new.org_id is distinct from old.org_id) and not public.is_admin()
     and not exists (select 1 from public.client_vendors where client_id = new.client_id and org_id = new.org_id) then
    raise exception 'You can send requests only to vendors who invited you' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_org before insert or update of org_id on public.projects
  for each row execute function public.guard_project_org();

-- ---------- d) who sees a request -----------------------------------------
create or replace function public.vendor_can_see_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_approved_as('vendor')
     and exists (select 1 from public.projects
                 where id = pid and status <> 'draft' and (org_id is null or org_id = public.my_org()))
$$;

create or replace function public.can_view_profile(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.my_role()
    when 'vendor' then public.is_approved_as('vendor') and (
         public.same_org(target)
      or public.user_is_approved_as(target, 'supplier')
      or exists (select 1 from public.client_vendors where client_id = target and org_id = public.my_org())
      or exists (select 1 from public.projects where client_id = target and status <> 'draft'
                  and (org_id is null or org_id = public.my_org())))
    when 'client' then exists (
         select 1 from public.proposals pr join public.projects p on p.id = pr.project_id
         where pr.vendor_id = target and p.client_id = auth.uid() and pr.status <> 'draft')
      or exists (
         select 1 from public.project_vendors pv join public.projects p on p.id = pv.project_id
         where pv.estimator_id = target and p.client_id = auth.uid())
      or exists (
         select 1 from public.project_messages m join public.projects p on p.id = m.project_id
         where m.author_id = target and p.client_id = auth.uid())
    when 'supplier' then exists (
         select 1 from public.bid_request_suppliers s join public.bid_requests br on br.id = s.bid_request_id
         where s.supplier_id = auth.uid() and br.vendor_id = target)
    else false end
$$;

create or replace function public.submit_project(p_project_id uuid)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects;
begin
  perform public.require_login();
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.client_id <> auth.uid() then raise exception 'project not found' using errcode = 'P0002'; end if;
  if not public.has_perm('project.submit') then
    raise exception 'your account has not been approved to submit projects yet' using errcode = '42501'; end if;
  if p.status <> 'draft' then raise exception 'only draft projects can be submitted' using errcode = '22023'; end if;
  if not exists (select 1 from public.project_documents where project_id = p.id) then
    raise exception 'upload at least one plan document first' using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.projects set status = 'submitted', submitted_at = now() where id = p.id returning * into p;
  -- Addressed to one company: its admins hear about it. Older requests (no company) still go to every vendor.
  insert into public.email_outbox (to_email, template, payload)
  select v.email, 'project_submitted', jsonb_build_object('project_id', p.id, 'title', p.title, 'type', p.type)
  from public.profiles v
  where v.role = 'vendor' and v.status = 'approved'
    and (p.org_id is null or (v.org_id = p.org_id and v.org_role = 'admin'));
  return p;
end $$;

-- ---------- b) invites -------------------------------------------------------
create function public.require_customer_inviter() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare o uuid := public.my_org();
begin
  if o is null or not (public.has_perm('proposal.create') or public.has_perm('project.assign')) then
    raise exception 'You''re not allowed to invite customers' using errcode = '42501';
  end if;
  return o;
end $$;

create function public.customer_invite_email(inv public.customer_invites, p_existing boolean) returns void
language sql security definer set search_path = public as $$
  insert into public.email_outbox (to_email, template, payload)
  select inv.email, 'customer_invite',
         jsonb_build_object('invite_id', inv.id, 'org_name', o.name, 'from', coalesce(nullif(btrim(u.full_name), ''), o.name),
                            'name', inv.name, 'message', inv.message, 'existing', p_existing)
  from public.orgs o left join public.profiles u on u.id = inv.invited_by
  where o.id = inv.org_id
$$;

/** A vendor invites a customer by email (needs proposal.create or project.assign). Replaces an open invite to the same address. */
create function public.invite_customer(p_email text, p_name text default null, p_message text default null)
returns public.customer_invites language plpgsql security definer set search_path = public as $$
declare
  o uuid := public.require_customer_inviter();
  addr text := lower(btrim(coalesce(p_email, '')));
  acct public.profiles;
  inv public.customer_invites;
begin
  if addr !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  select * into acct from public.profiles where lower(email) = addr;
  if found and acct.role <> 'client' then
    raise exception '% already has a % account; invite a different address', addr, acct.role using errcode = '22023';
  end if;
  if found and exists (select 1 from public.client_vendors where client_id = acct.id and org_id = o) then
    raise exception '% is already your customer', addr using errcode = '22023';
  end if;
  update public.customer_invites set revoked_at = now()
   where org_id = o and lower(email) = addr and accepted_at is null and revoked_at is null;
  insert into public.customer_invites (org_id, email, name, message, invited_by)
  values (o, addr, nullif(btrim(p_name), ''), nullif(btrim(p_message), ''), auth.uid())
  returning * into inv;
  perform public.customer_invite_email(inv, acct.id is not null);
  return inv;
end $$;

create function public.resend_customer_invite(p_invite_id uuid)
returns public.customer_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_customer_inviter(); inv public.customer_invites;
begin
  update public.customer_invites set expires_at = now() + interval '30 days'
   where id = p_invite_id and org_id = o and accepted_at is null and revoked_at is null
  returning * into inv;
  if not found then raise exception 'invite not found' using errcode = 'P0002'; end if;
  perform public.customer_invite_email(inv, exists (select 1 from public.profiles where lower(email) = lower(inv.email)));
  return inv;
end $$;

create function public.revoke_customer_invite(p_invite_id uuid)
returns public.customer_invites language plpgsql security definer set search_path = public as $$
declare o uuid := public.require_customer_inviter(); inv public.customer_invites;
begin
  update public.customer_invites set revoked_at = now()
   where id = p_invite_id and org_id = o and accepted_at is null and revoked_at is null
  returning * into inv;
  if not found then raise exception 'invite not found' using errcode = 'P0002'; end if;
  return inv;
end $$;

/** What the invite link page shows (signed out too; the id is the secret). */
create function public.customer_invite_info(p_invite_id uuid)
returns table (org_name text, org_city text, from_name text, email text, name text, message text, state text)
language sql stable security definer set search_path = public as $$
  select o.name, o.city, coalesce(nullif(btrim(u.full_name), ''), o.name), i.email, i.name, i.message,
         case when i.accepted_at is not null then 'accepted' when i.revoked_at is not null then 'withdrawn'
              when i.expires_at <= now() then 'expired' else 'open' end
  from public.customer_invites i join public.orgs o on o.id = i.org_id left join public.profiles u on u.id = i.invited_by
  where i.id = p_invite_id
$$;

create function public.link_customer(p_client uuid, inv public.customer_invites) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.client_vendors (client_id, org_id, invite_id) values (p_client, inv.org_id, inv.id)
  on conflict (client_id, org_id) do nothing;
  update public.customer_invites set accepted_at = now(), accepted_by = p_client where id = inv.id;
  insert into public.email_outbox (to_email, template, payload)
  select a.email, 'customer_joined', jsonb_build_object('email', inv.email, 'name', inv.name,
         'pending', (select status <> 'approved' from public.profiles where id = p_client))
  from public.profiles a where a.id = inv.invited_by;
end $$;

/** A signed-in customer accepts an invite sent to their email. */
create function public.accept_customer_invite(p_invite_id uuid)
returns public.client_vendors language plpgsql security definer set search_path = public as $$
declare me public.profiles; inv public.customer_invites; cv public.client_vendors;
begin
  perform public.require_login();
  select * into me from public.profiles where id = auth.uid();
  select * into inv from public.customer_invites
   where id = p_invite_id and lower(email) = lower(me.email) and accepted_at is null and revoked_at is null and expires_at > now()
   for update;
  if not found then raise exception 'this invite has expired or was withdrawn; ask your vendor for a new one' using errcode = 'P0002'; end if;
  if me.role <> 'client' then
    raise exception 'this email has a % account; customers need their own account', me.role using errcode = '22023';
  end if;
  perform public.link_customer(me.id, inv);
  select * into cv from public.client_vendors where client_id = me.id and org_id = inv.org_id;
  return cv;
end $$;

create function public.my_customer_invites()
returns table (id uuid, org_id uuid, org_name text, from_name text, message text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.org_id, o.name, coalesce(nullif(btrim(u.full_name), ''), o.name), i.message, i.created_at
  from public.customer_invites i join public.orgs o on o.id = i.org_id left join public.profiles u on u.id = i.invited_by
  where lower(i.email) = lower((select email from public.profiles where id = auth.uid()))
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
    and not exists (select 1 from public.client_vendors cv where cv.client_id = auth.uid() and cv.org_id = i.org_id)
  order by i.created_at desc
$$;

/** The company's customers: who joined from an invite, and their requests. */
create function public.org_customers()
returns table (id uuid, email text, full_name text, company_name text, status public.user_status, joined_at timestamptz,
               requests int, open_requests int)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, p.full_name, p.company_name, p.status, cv.created_at,
         (select count(*)::int from public.projects x where x.client_id = p.id and x.org_id = cv.org_id and x.status <> 'draft'),
         (select count(*)::int from public.projects x where x.client_id = p.id and x.org_id = cv.org_id and x.status in ('submitted','quoted'))
  from public.client_vendors cv join public.profiles p on p.id = cv.client_id
  where cv.org_id = public.my_org()
  order by cv.created_at desc
$$;

-- ---------- c) sign-up with an open invite --------------------------------------
create function public.link_customer_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.customer_invites;
begin
  if new.role <> 'client' then return new; end if;
  -- A team invite wins: that person becomes a vendor (handle_new_user).
  if exists (select 1 from public.org_invites where lower(email) = lower(new.email)
             and accepted_at is null and revoked_at is null and expires_at > now()) then
    return new;
  end if;
  for inv in select * from public.customer_invites
              where lower(email) = lower(new.email) and accepted_at is null and revoked_at is null and expires_at > now() loop
    perform public.link_customer(new.id, inv);
  end loop;
  return new;
end $$;
create trigger link_customer after insert on public.profiles
  for each row execute function public.link_customer_on_signup();

-- ---------- grants ---------------------------------------------------------------
revoke all on public.customer_invites, public.client_vendors from anon;
grant select on public.customer_invites, public.client_vendors to authenticated;
revoke insert, update, delete on public.customer_invites, public.client_vendors from authenticated;
grant all on public.customer_invites, public.client_vendors to service_role;

revoke execute on function
  public.guard_project_org(), public.require_customer_inviter(),
  public.customer_invite_email(public.customer_invites, boolean), public.link_customer(uuid, public.customer_invites),
  public.link_customer_on_signup(),
  public.invite_customer(text, text, text), public.resend_customer_invite(uuid), public.revoke_customer_invite(uuid),
  public.customer_invite_info(uuid), public.accept_customer_invite(uuid), public.my_customer_invites(), public.org_customers()
from public, anon;
grant execute on function
  public.invite_customer(text, text, text), public.resend_customer_invite(uuid), public.revoke_customer_invite(uuid),
  public.customer_invite_info(uuid), public.accept_customer_invite(uuid), public.my_customer_invites(), public.org_customers()
to authenticated;
-- The invite link page works before sign-up.
grant execute on function public.customer_invite_info(uuid) to anon;
