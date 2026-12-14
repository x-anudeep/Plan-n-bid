-- =====================================================================
-- PLAN-N-BID — initial schema (scope of the Excalidraw board)
--   Users: admin, client, vendor (dealer), supplier (raw material)
--   Clients submit projects -> vendors send proposals (quotations)
--   Vendors send bid requests -> suppliers bid on items
--   Vendors keep rate cards; everyone gets relevant emails (outbox)
-- Reads go through the auto API (PostgREST) filtered by RLS.
-- State changes (submit, send, decide, award, approve) go through RPCs.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- enums ----------------------------------------------------
create type public.user_role          as enum ('admin','client','vendor','supplier');
create type public.user_status        as enum ('pending','approved','suspended');
create type public.project_type       as enum ('window','stairs','glass');
create type public.project_status     as enum ('draft','submitted','quoted','accepted','closed');
create type public.doc_kind           as enum ('required','optional');
create type public.extraction_status  as enum ('none','pending','processing','done','failed');
create type public.proposal_status    as enum ('draft','sent','accepted','rejected','superseded','withdrawn');
create type public.bid_request_status as enum ('open','closed','awarded');
create type public.bid_status         as enum ('submitted','accepted','rejected','superseded');

-- ---------- tables ---------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text not null,
  role          public.user_role   not null default 'client',
  status        public.user_status not null default 'pending',
  permissions   text[] not null default '{}',
  full_name     text,
  company_name  text,
  phone         text,
  data          jsonb not null default '{}',     -- role-specific onboarding answers
  onboarded     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.projects (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title         text not null check (length(title) between 1 and 200),
  type          public.project_type   not null,
  status        public.project_status not null default 'draft',
  description   text,
  address       text,
  data          jsonb not null default '{}',
  submitted_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.project_documents (
  id                 uuid primary key default gen_random_uuid(),
  project_id         uuid not null references public.projects(id) on delete cascade,
  uploaded_by        uuid not null default auth.uid() references public.profiles(id),
  kind               public.doc_kind not null default 'optional',
  name               text not null,
  storage_path       text not null unique,          -- "<project_id>/<file>" in bucket project-documents
  mime_type          text,
  size_bytes         bigint,
  extraction_status  public.extraction_status not null default 'none',
  extracted_data     jsonb,
  extraction_error   text,
  created_at         timestamptz not null default now(),
  check (storage_path like project_id::text || '/%')
);

create table public.rate_cards (
  id            uuid primary key default gen_random_uuid(),
  vendor_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name          text not null,
  project_type  public.project_type,
  currency      text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  items         jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),  -- [{item, unit, price}]
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.proposals (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  vendor_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  version_number  int  not null default 1,
  amount          numeric(14,2) check (amount is null or amount >= 0),
  currency        text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  data            jsonb not null default '{}',     -- line items, dates, notes
  valid_until     date,
  status          public.proposal_status not null default 'draft',
  sent_at         timestamptz,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, vendor_id, version_number)
);

create table public.bid_requests (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  vendor_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title       text not null,
  items       jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),  -- [{item, quantity, unit, spec}]
  due_date    date,
  status      public.bid_request_status not null default 'open',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.bid_request_suppliers (
  bid_request_id  uuid not null references public.bid_requests(id) on delete cascade,
  supplier_id     uuid not null references public.profiles(id) on delete cascade,
  invited_at      timestamptz not null default now(),
  primary key (bid_request_id, supplier_id)
);

create table public.bids (
  id              uuid primary key default gen_random_uuid(),
  bid_request_id  uuid not null references public.bid_requests(id) on delete cascade,
  supplier_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  version_number  int  not null default 1,
  amount          numeric(14,2) not null check (amount >= 0),
  currency        text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  data            jsonb not null default '{}',     -- per-item material prices
  notes           text,
  status          public.bid_status not null default 'submitted',
  created_at      timestamptz not null default now(),
  unique (bid_request_id, supplier_id, version_number)
);

create table public.email_outbox (
  id          bigint generated always as identity primary key,
  to_email    text not null,
  template    text not null,
  payload     jsonb not null default '{}',
  status      text not null default 'pending' check (status in ('pending','sending','sent','failed')),
  attempts    int  not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

create index on public.projects (client_id);
create index on public.projects (status);
create index on public.project_documents (project_id);
create index on public.rate_cards (vendor_id);
create index on public.proposals (project_id);
create index on public.proposals (vendor_id);
create index on public.bid_requests (project_id);
create index on public.bid_requests (vendor_id);
create index on public.bid_request_suppliers (supplier_id);
create index on public.bids (bid_request_id);
create index on public.bids (supplier_id);
create index on public.email_outbox (status, created_at);

-- ---------- helper functions (security definer: no RLS recursion) ---
create function public.via_rpc() returns boolean language sql stable as $$
  select coalesce(current_setting('app.via_rpc', true), '') = 'on'
$$;

create function public.try_uuid(t text) returns uuid language plpgsql immutable as $$
begin return t::uuid; exception when others then return null; end $$;

create function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'admin' and status = 'approved')
$$;

create function public.is_approved_as(r public.user_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = r and status = 'approved')
$$;

create function public.user_is_approved_as(uid uuid, r public.user_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and role = r and status = 'approved')
$$;

create function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and status = 'approved'
                   and (role = 'admin' or p = any(permissions)))
$$;

create function public.default_permissions(r public.user_role) returns text[]
language sql immutable as $$
  select case r
    when 'client'   then array['project.submit']
    when 'vendor'   then array['proposal.create','bid_request.create','ratecard.manage']
    when 'supplier' then array['bid.submit']
    else array[]::text[] end
$$;

create function public.owns_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.projects where id = pid and client_id = auth.uid())
$$;

create function public.vendor_can_see_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_approved_as('vendor')
     and exists (select 1 from public.projects where id = pid and status <> 'draft')
$$;

create function public.owns_bid_request(brid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bid_requests where id = brid and vendor_id = auth.uid())
$$;

create function public.invited_to_bid_request(brid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_approved_as('supplier')
     and exists (select 1 from public.bid_request_suppliers
                 where bid_request_id = brid and supplier_id = auth.uid())
$$;

create function public.bid_request_is_open(brid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bid_requests where id = brid and status = 'open')
$$;

-- Who may see whose profile (besides self and admins)
create function public.can_view_profile(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.my_role()
    when 'vendor' then public.is_approved_as('vendor') and (
         public.user_is_approved_as(target, 'supplier')
      or exists (select 1 from public.projects where client_id = target and status <> 'draft'))
    when 'client' then exists (
         select 1 from public.proposals pr join public.projects p on p.id = pr.project_id
         where pr.vendor_id = target and p.client_id = auth.uid() and pr.status <> 'draft')
    when 'supplier' then exists (
         select 1 from public.bid_request_suppliers s join public.bid_requests br on br.id = s.bid_request_id
         where s.supplier_id = auth.uid() and br.vendor_id = target)
    else false end
$$;

-- ---------- triggers -------------------------------------------------
create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger touch before update on public.profiles     for each row execute function public.touch_updated_at();
create trigger touch before update on public.projects     for each row execute function public.touch_updated_at();
create trigger touch before update on public.rate_cards   for each row execute function public.touch_updated_at();
create trigger touch before update on public.proposals    for each row execute function public.touch_updated_at();
create trigger touch before update on public.bid_requests for each row execute function public.touch_updated_at();

-- New auth user -> profile. Sign-up can never create an admin.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, role, full_name)
  values (new.id, new.email,
          (case new.raw_user_meta_data->>'role'
             when 'vendor' then 'vendor' when 'supplier' then 'supplier' else 'client' end)::public.user_role,
          new.raw_user_meta_data->>'full_name');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only admins (or the SQL editor / service role) change role, status, permissions, email.
create function public.guard_profile() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_admin() and not public.via_rpc() then
    if new.role is distinct from old.role or new.status is distinct from old.status
       or new.permissions is distinct from old.permissions or new.email is distinct from old.email
       or new.id is distinct from old.id then
      raise exception 'only an admin can change role, status, permissions or email' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger guard before update on public.profiles for each row execute function public.guard_profile();

-- Status columns only move through the RPCs below.
create function public.guard_status() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and auth.uid() is not null and not public.via_rpc() then
    raise exception 'status changes must go through the API functions' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_status before update on public.projects     for each row execute function public.guard_status();
create trigger guard_status before update on public.proposals    for each row execute function public.guard_status();
create trigger guard_status before update on public.bid_requests for each row execute function public.guard_status();
create trigger guard_status before update on public.bids         for each row execute function public.guard_status();

-- Proposal versions: v1, v2, ... per vendor per project
create function public.next_proposal_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select coalesce(max(version_number), 0) + 1 into new.version_number
  from public.proposals where project_id = new.project_id and vendor_id = new.vendor_id;
  return new;
end $$;
create trigger version before insert on public.proposals for each row execute function public.next_proposal_version();

-- Bid versions: a new bid from the same supplier supersedes the previous one
create function public.next_bid_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select coalesce(max(version_number), 0) + 1 into new.version_number
  from public.bids where bid_request_id = new.bid_request_id and supplier_id = new.supplier_id;
  perform set_config('app.via_rpc', 'on', true);
  update public.bids set status = 'superseded'
  where bid_request_id = new.bid_request_id and supplier_id = new.supplier_id and status = 'submitted';
  return new;
end $$;
create trigger version before insert on public.bids for each row execute function public.next_bid_version();

-- ---------- email triggers (write to outbox; edge function sends) ---
create function public.email_on_onboarded() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.onboarded and not old.onboarded and new.status = 'pending' then
    insert into public.email_outbox (to_email, template, payload)
    select a.email, 'user_awaiting_approval',
           jsonb_build_object('user_id', new.id, 'name', new.full_name, 'role', new.role, 'email', new.email)
    from public.profiles a where a.role = 'admin' and a.status = 'approved';
  end if;
  return new;
end $$;
create trigger email_onboarded after update on public.profiles for each row execute function public.email_on_onboarded();

create function public.email_on_invite() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.email_outbox (to_email, template, payload)
  select p.email, 'bid_request_invited',
         jsonb_build_object('bid_request_id', br.id, 'title', br.title, 'due_date', br.due_date)
  from public.profiles p, public.bid_requests br
  where p.id = new.supplier_id and br.id = new.bid_request_id;
  return new;
end $$;
create trigger email_invite after insert on public.bid_request_suppliers for each row execute function public.email_on_invite();

create function public.email_on_bid() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.email_outbox (to_email, template, payload)
  select v.email, 'bid_received',
         jsonb_build_object('bid_request_id', br.id, 'title', br.title, 'amount', new.amount,
                            'currency', new.currency, 'version', new.version_number)
  from public.bid_requests br join public.profiles v on v.id = br.vendor_id
  where br.id = new.bid_request_id;
  return new;
end $$;
create trigger email_bid after insert on public.bids for each row execute function public.email_on_bid();

-- ---------- RPCs (state changes) ------------------------------------
create function public.require_login() returns uuid language plpgsql stable as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  return auth.uid();
end $$;

create function public.approve_user(p_user_id uuid, p_permissions text[] default null)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare pr public.profiles;
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles
     set status = 'approved', permissions = coalesce(p_permissions, public.default_permissions(role))
   where id = p_user_id returning * into pr;
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;
  insert into public.email_outbox (to_email, template, payload)
  values (pr.email, 'account_approved', jsonb_build_object('role', pr.role));
  return pr;
end $$;

create function public.suspend_user(p_user_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare pr public.profiles;
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_user_id = auth.uid() then raise exception 'you cannot suspend yourself' using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles set status = 'suspended' where id = p_user_id returning * into pr;
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;
  return pr;
end $$;

create function public.submit_project(p_project_id uuid)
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
  insert into public.email_outbox (to_email, template, payload)
  select v.email, 'project_submitted', jsonb_build_object('project_id', p.id, 'title', p.title, 'type', p.type)
  from public.profiles v where v.role = 'vendor' and v.status = 'approved';
  return p;
end $$;

create function public.close_project(p_project_id uuid)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects;
begin
  perform public.require_login();
  select * into p from public.projects where id = p_project_id for update;
  if not found or (p.client_id <> auth.uid() and not public.is_admin()) then
    raise exception 'project not found' using errcode = 'P0002'; end if;
  if p.status in ('accepted','closed') then raise exception 'project is already %', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.projects set status = 'closed' where id = p.id returning * into p;
  update public.proposals set status = 'withdrawn' where project_id = p.id and status in ('draft','sent');
  return p;
end $$;

create function public.send_proposal(p_proposal_id uuid)
returns public.proposals language plpgsql security definer set search_path = public as $$
declare pr public.proposals; p public.projects;
begin
  perform public.require_login();
  select * into pr from public.proposals where id = p_proposal_id for update;
  if not found or pr.vendor_id <> auth.uid() then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if not public.has_perm('proposal.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if pr.status <> 'draft' then raise exception 'only draft proposals can be sent' using errcode = '22023'; end if;
  if pr.amount is null then raise exception 'set an amount before sending' using errcode = '22023'; end if;
  select * into p from public.projects where id = pr.project_id for update;
  if p.status not in ('submitted','quoted') then
    raise exception 'project is % and no longer takes proposals', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.proposals set status = 'superseded'
   where project_id = pr.project_id and vendor_id = pr.vendor_id and status = 'sent';
  update public.proposals set status = 'sent', sent_at = now() where id = pr.id returning * into pr;
  update public.projects set status = 'quoted' where id = p.id and status = 'submitted';
  insert into public.email_outbox (to_email, template, payload)
  select c.email, 'proposal_received',
         jsonb_build_object('project_id', p.id, 'title', p.title, 'proposal_id', pr.id,
                            'amount', pr.amount, 'currency', pr.currency, 'version', pr.version_number)
  from public.profiles c where c.id = p.client_id;
  return pr;
end $$;

create function public.decide_proposal(p_proposal_id uuid, p_decision text)
returns public.proposals language plpgsql security definer set search_path = public as $$
declare pr public.proposals; p public.projects;
begin
  perform public.require_login();
  if p_decision not in ('accepted','rejected') then
    raise exception 'decision must be accepted or rejected' using errcode = '22023'; end if;
  select * into pr from public.proposals where id = p_proposal_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  select * into p from public.projects where id = pr.project_id for update;
  if p.client_id <> auth.uid() then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if pr.status <> 'sent' then raise exception 'this proposal is % and cannot be decided', pr.status using errcode = '22023'; end if;
  if p.status not in ('submitted','quoted') then raise exception 'project is already %', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.proposals set status = p_decision::public.proposal_status, decided_at = now()
   where id = pr.id returning * into pr;
  if p_decision = 'accepted' then
    update public.projects set status = 'accepted' where id = p.id;
    update public.proposals set status = 'rejected', decided_at = now()
     where project_id = p.id and id <> pr.id and status = 'sent';
  end if;
  insert into public.email_outbox (to_email, template, payload)
  select v.email, 'proposal_' || p_decision,
         jsonb_build_object('project_id', p.id, 'title', p.title, 'proposal_id', pr.id, 'version', pr.version_number)
  from public.profiles v where v.id = pr.vendor_id;
  return pr;
end $$;

create function public.award_bid(p_bid_id uuid)
returns public.bids language plpgsql security definer set search_path = public as $$
declare b public.bids; br public.bid_requests;
begin
  perform public.require_login();
  select * into b from public.bids where id = p_bid_id for update;
  if not found then raise exception 'bid not found' using errcode = 'P0002'; end if;
  select * into br from public.bid_requests where id = b.bid_request_id for update;
  if br.vendor_id <> auth.uid() then raise exception 'bid not found' using errcode = 'P0002'; end if;
  if br.status <> 'open' then raise exception 'bid request is %', br.status using errcode = '22023'; end if;
  if b.status <> 'submitted' then raise exception 'bid is % and cannot be awarded', b.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.bids set status = 'accepted' where id = b.id returning * into b;
  update public.bids set status = 'rejected' where bid_request_id = br.id and id <> b.id and status = 'submitted';
  update public.bid_requests set status = 'awarded' where id = br.id;
  insert into public.email_outbox (to_email, template, payload)
  select s.email, 'bid_awarded', jsonb_build_object('bid_request_id', br.id, 'title', br.title, 'amount', b.amount)
  from public.profiles s where s.id = b.supplier_id;
  return b;
end $$;

create function public.close_bid_request(p_bid_request_id uuid)
returns public.bid_requests language plpgsql security definer set search_path = public as $$
declare br public.bid_requests;
begin
  perform public.require_login();
  select * into br from public.bid_requests where id = p_bid_request_id for update;
  if not found or br.vendor_id <> auth.uid() then raise exception 'bid request not found' using errcode = 'P0002'; end if;
  if br.status <> 'open' then raise exception 'bid request is already %', br.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.bid_requests set status = 'closed' where id = br.id returning * into br;
  return br;
end $$;

-- Service-role only: the email sender claims a batch without double sending
create function public.claim_emails(p_limit int default 20)
returns setof public.email_outbox language sql security definer set search_path = public as $$
  update public.email_outbox e set status = 'sending', attempts = attempts + 1
  where e.id in (select id from public.email_outbox
                 where status = 'pending' or (status = 'failed' and attempts < 5)
                 order by created_at limit p_limit for update skip locked)
  returning e.*
$$;

-- ---------- row-level security --------------------------------------
alter table public.profiles              enable row level security;
alter table public.projects              enable row level security;
alter table public.project_documents     enable row level security;
alter table public.rate_cards            enable row level security;
alter table public.proposals             enable row level security;
alter table public.bid_requests          enable row level security;
alter table public.bid_request_suppliers enable row level security;
alter table public.bids                  enable row level security;
alter table public.email_outbox          enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin() or public.can_view_profile(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

-- projects
create policy projects_select on public.projects for select to authenticated
  using (client_id = auth.uid() or public.is_admin() or public.vendor_can_see_project(id));
create policy projects_insert on public.projects for insert to authenticated
  with check (client_id = auth.uid() and public.my_role() = 'client' and status = 'draft');
create policy projects_update on public.projects for update to authenticated
  using (client_id = auth.uid() and status = 'draft') with check (client_id = auth.uid());
create policy projects_delete on public.projects for delete to authenticated
  using (client_id = auth.uid() and status = 'draft');

-- project documents
create policy docs_select on public.project_documents for select to authenticated
  using (public.owns_project(project_id) or public.is_admin() or public.vendor_can_see_project(project_id));
create policy docs_insert on public.project_documents for insert to authenticated
  with check (public.owns_project(project_id) and uploaded_by = auth.uid()
              and extraction_status in ('none','pending') and extracted_data is null);
create policy docs_delete on public.project_documents for delete to authenticated
  using (public.owns_project(project_id)
         and exists (select 1 from public.projects p where p.id = project_id and p.status = 'draft'));

-- rate cards (private to the vendor)
create policy rate_cards_select on public.rate_cards for select to authenticated
  using (vendor_id = auth.uid() or public.is_admin());
create policy rate_cards_insert on public.rate_cards for insert to authenticated
  with check (vendor_id = auth.uid() and public.has_perm('ratecard.manage'));
create policy rate_cards_update on public.rate_cards for update to authenticated
  using (vendor_id = auth.uid() and public.has_perm('ratecard.manage'))
  with check (vendor_id = auth.uid());
create policy rate_cards_delete on public.rate_cards for delete to authenticated
  using (vendor_id = auth.uid() and public.has_perm('ratecard.manage'));

-- proposals: vendor edits drafts; client sees anything that was sent
create policy proposals_select on public.proposals for select to authenticated
  using (vendor_id = auth.uid() or public.is_admin()
         or (status <> 'draft' and public.owns_project(project_id)));
create policy proposals_insert on public.proposals for insert to authenticated
  with check (vendor_id = auth.uid() and status = 'draft' and public.has_perm('proposal.create')
              and public.vendor_can_see_project(project_id));
create policy proposals_update on public.proposals for update to authenticated
  using (vendor_id = auth.uid() and status = 'draft')
  with check (vendor_id = auth.uid() and public.has_perm('proposal.create'));
create policy proposals_delete on public.proposals for delete to authenticated
  using (vendor_id = auth.uid() and status = 'draft');

-- bid requests
create policy bid_requests_select on public.bid_requests for select to authenticated
  using (vendor_id = auth.uid() or public.is_admin() or public.invited_to_bid_request(id));
create policy bid_requests_insert on public.bid_requests for insert to authenticated
  with check (vendor_id = auth.uid() and status = 'open' and public.has_perm('bid_request.create')
              and public.vendor_can_see_project(project_id));
create policy bid_requests_update on public.bid_requests for update to authenticated
  using (vendor_id = auth.uid() and status = 'open') with check (vendor_id = auth.uid());

-- invitations
create policy brs_select on public.bid_request_suppliers for select to authenticated
  using (supplier_id = auth.uid() or public.owns_bid_request(bid_request_id) or public.is_admin());
create policy brs_insert on public.bid_request_suppliers for insert to authenticated
  with check (public.owns_bid_request(bid_request_id) and public.bid_request_is_open(bid_request_id)
              and public.user_is_approved_as(supplier_id, 'supplier'));
create policy brs_delete on public.bid_request_suppliers for delete to authenticated
  using (public.owns_bid_request(bid_request_id) and public.bid_request_is_open(bid_request_id));

-- bids: suppliers insert new versions; nobody edits a bid in place
create policy bids_select on public.bids for select to authenticated
  using (supplier_id = auth.uid() or public.owns_bid_request(bid_request_id) or public.is_admin());
create policy bids_insert on public.bids for insert to authenticated
  with check (supplier_id = auth.uid() and status = 'submitted' and public.has_perm('bid.submit')
              and public.invited_to_bid_request(bid_request_id) and public.bid_request_is_open(bid_request_id));

-- email outbox: admins can look; only the service role writes
create policy outbox_select on public.email_outbox for select to authenticated using (public.is_admin());

-- ---------- grants ---------------------------------------------------
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on public.email_outbox from authenticated;
grant all on all tables in schema public to service_role;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.approve_user(uuid, text[]), public.suspend_user(uuid),
  public.submit_project(uuid), public.close_project(uuid),
  public.send_proposal(uuid), public.decide_proposal(uuid, text),
  public.award_bid(uuid), public.close_bid_request(uuid),
  public.my_role(), public.is_admin(), public.has_perm(text), public.default_permissions(public.user_role),
  -- used inside RLS policies, so callers need execute
  public.via_rpc(), public.try_uuid(text), public.is_approved_as(public.user_role),
  public.user_is_approved_as(uuid, public.user_role), public.owns_project(uuid),
  public.vendor_can_see_project(uuid), public.owns_bid_request(uuid),
  public.invited_to_bid_request(uuid), public.bid_request_is_open(uuid),
  public.can_view_profile(uuid), public.require_login()
to authenticated;
revoke execute on function public.claim_emails(int) from authenticated;
grant execute on function public.claim_emails(int) to service_role;

-- ---------- storage: private bucket, path "<project_id>/<file>" ------
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-documents', 'project-documents', false, 52428800)
on conflict (id) do nothing;

create policy "project docs: client uploads to own project" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'project-documents'
              and public.owns_project(public.try_uuid((storage.foldername(name))[1])));

create policy "project docs: client, vendors, admin read" on storage.objects
  for select to authenticated
  using (bucket_id = 'project-documents' and (
           public.owns_project(public.try_uuid((storage.foldername(name))[1]))
        or public.vendor_can_see_project(public.try_uuid((storage.foldername(name))[1]))
        or public.is_admin()));

create policy "project docs: client deletes while draft" on storage.objects
  for delete to authenticated
  using (bucket_id = 'project-documents'
         and public.owns_project(public.try_uuid((storage.foldername(name))[1]))
         and exists (select 1 from public.projects p
                     where p.id = public.try_uuid((storage.foldername(name))[1]) and p.status = 'draft'));

-- ---------- first admin ---------------------------------------------
-- Sign up normally, then run once in the SQL editor:
--   update public.profiles set role = 'admin', status = 'approved' where email = 'you@example.com';
