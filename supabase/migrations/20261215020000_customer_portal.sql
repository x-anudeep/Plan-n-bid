-- Phase 10: customer portal (handoff customer-react: UploadPlan, ReviewAndSend, RequestWaiting, QuotationProgress,
-- MyQuotations, Decide).
--   a) request details on projects: due_date, scope (what to price), restricted (government / restricted project)
--   b) project_vendors: a vendor company accepts a request (and names an estimator) or declines it with a reason
--   c) project_messages: questions and answers between the customer and a vendor company, plus customer notes
--   d) update_request: the customer edits a sent request; vendors see what changed
--   e) decide_proposal takes the customer's PO / reference on acceptance; close_project (withdraw) tells estimators
-- Emails: request_accepted, request_declined, estimator_assigned, project_message, request_updated.

-- ---------- a) request details -----------------------------------------
alter table public.projects
  add column due_date   date,
  add column scope      text[] not null default '{}' check (cardinality(scope) <= 20),
  add column restricted text not null default 'no' check (restricted in ('yes','no','unsure'));

-- The old form kept the date in data.needed_by.
update public.projects set due_date = (data->>'needed_by')::date
 where due_date is null and data->>'needed_by' ~ '^\d{4}-\d{2}-\d{2}$';

alter table public.proposals
  add column client_reference text check (client_reference is null or length(client_reference) <= 100);

create function public.clean_scope(p text[]) returns text[]
language plpgsql immutable set search_path = public as $$
declare out text[] := '{}'; s text;
begin
  foreach s in array coalesce(p, '{}') loop
    s := btrim(s);
    if s = '' then continue; end if;
    if length(s) > 60 then raise exception 'keep each item under 60 characters' using errcode = '22023'; end if;
    if not s = any(out) then out := out || s; end if;
  end loop;
  if cardinality(out) > 20 then raise exception 'pick at most 20 items' using errcode = '22023'; end if;
  return out;
end $$;

-- ---------- b) vendor companies accept or decline ------------------------
create table public.project_vendors (
  project_id   uuid not null references public.projects(id) on delete cascade,
  org_id       uuid not null references public.orgs(id) on delete cascade,
  status       text not null check (status in ('accepted','declined')),
  estimator_id uuid references public.profiles(id) on delete set null,
  expected_by  date,
  reason       text check (reason is null or length(reason) <= 1000),
  decided_by   uuid not null references public.profiles(id),
  decided_at   timestamptz not null default now(),
  primary key (project_id, org_id)
);
create index on public.project_vendors (org_id);
create index on public.project_vendors (estimator_id);

-- ---------- c) messages ---------------------------------------------------
create table public.project_messages (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  org_id      uuid references public.orgs(id) on delete cascade,   -- the vendor thread; null = a note to every vendor
  author_id   uuid not null references public.profiles(id),
  from_client boolean not null,
  kind        text not null default 'message' check (kind in ('message','change')),
  body        text not null check (length(body) between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index on public.project_messages (project_id, created_at);

alter table public.project_vendors  enable row level security;
alter table public.project_messages enable row level security;

create policy project_vendors_select on public.project_vendors for select to authenticated
  using (public.owns_project(project_id) or org_id = public.my_org() or public.is_admin());
create policy project_messages_select on public.project_messages for select to authenticated
  using (public.owns_project(project_id) or public.is_admin()
         or (public.vendor_can_see_project(project_id) and (org_id is null or org_id = public.my_org())));

-- Customers see the estimators and message authors on their own projects.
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

-- Who at a vendor company hears about a project: the estimator, else the team admins.
create function public.org_contacts(p_project_id uuid, p_org_id uuid) returns setof text
language sql stable security definer set search_path = public as $$
  select pr.email from public.project_vendors pv join public.profiles pr on pr.id = pv.estimator_id
   where pv.project_id = p_project_id and pv.org_id = p_org_id and pv.status = 'accepted'
     and pr.status = 'approved' and pr.org_id = p_org_id
  union
  select pr.email from public.profiles pr
   where pr.org_id = p_org_id and pr.org_role = 'admin' and pr.status = 'approved'
     and not exists (select 1 from public.project_vendors pv join public.profiles e on e.id = pv.estimator_id
                      where pv.project_id = p_project_id and pv.org_id = p_org_id and pv.status = 'accepted'
                        and e.status = 'approved' and e.org_id = p_org_id)
$$;

create function public.respond_to_request(
  p_project_id uuid, p_accept boolean, p_estimator_id uuid default null,
  p_expected_by date default null, p_reason text default null)
returns public.project_vendors language plpgsql security definer set search_path = public as $$
declare p public.projects; org uuid := public.my_org(); pv public.project_vendors;
        est uuid; reason text := nullif(btrim(p_reason), ''); est_name text;
begin
  perform public.require_login();
  if org is null or not public.has_perm('project.assign') then
    raise exception 'your account is not allowed to take on requests' using errcode = '42501'; end if;
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.status = 'draft' then raise exception 'project not found' using errcode = 'P0002'; end if;
  if p.status not in ('submitted','quoted') then
    raise exception 'project is % and no longer takes quotations', p.status using errcode = '22023'; end if;
  if length(reason) > 1000 then raise exception 'the reason is too long (1000 characters max)' using errcode = '22023'; end if;

  if p_accept then
    est := coalesce(p_estimator_id, auth.uid());
    if not exists (select 1 from public.profiles where id = est and org_id = org and role = 'vendor' and status = 'approved') then
      raise exception 'the estimator must be an active member of your team' using errcode = '22023'; end if;
    if p_expected_by is not null and p_expected_by < current_date then
      raise exception 'the expected date is in the past' using errcode = '22023'; end if;
  else
    if reason is null then raise exception 'say why you are declining' using errcode = '22023'; end if;
    if exists (select 1 from public.proposals where project_id = p.id and org_id = org
                and status::text in ('sent','revision_requested','accepted')) then
      raise exception 'your company already sent a quotation; withdraw it first' using errcode = '22023'; end if;
  end if;

  insert into public.project_vendors as t (project_id, org_id, status, estimator_id, expected_by, reason, decided_by, decided_at)
  values (p.id, org, case when p_accept then 'accepted' else 'declined' end,
          case when p_accept then est end, case when p_accept then p_expected_by end,
          case when p_accept then null else reason end, auth.uid(), now())
  on conflict (project_id, org_id) do update
     set status = excluded.status, estimator_id = excluded.estimator_id, expected_by = excluded.expected_by,
         reason = excluded.reason, decided_by = excluded.decided_by, decided_at = excluded.decided_at
  returning * into pv;

  select full_name into est_name from public.profiles where id = pv.estimator_id;
  insert into public.email_outbox (to_email, template, payload)
  select c.email, case when p_accept then 'request_accepted' else 'request_declined' end,
         jsonb_build_object('project_id', p.id, 'title', p.title, 'vendor', public.org_name_for(org),
                            'estimator', est_name, 'expected_by', pv.expected_by, 'reason', pv.reason)
  from public.profiles c where c.id = p.client_id;
  if p_accept and est <> auth.uid() then
    insert into public.email_outbox (to_email, template, payload)
    select e.email, 'estimator_assigned', jsonb_build_object('project_id', p.id, 'title', p.title, 'expected_by', pv.expected_by)
    from public.profiles e where e.id = est;
  end if;
  return pv;
end $$;

create function public.post_project_message(p_project_id uuid, p_body text, p_org_id uuid default null)
returns public.project_messages language plpgsql security definer set search_path = public as $$
declare p public.projects; m public.project_messages; body text := btrim(coalesce(p_body, ''));
        org uuid := public.my_org(); me text;
begin
  perform public.require_login();
  if body = '' then raise exception 'write a message first' using errcode = '22023'; end if;
  if length(body) > 4000 then raise exception 'the message is too long (4000 characters max)' using errcode = '22023'; end if;
  select * into p from public.projects where id = p_project_id;
  if not found then raise exception 'project not found' using errcode = 'P0002'; end if;
  select coalesce(nullif(full_name, ''), email) into me from public.profiles where id = auth.uid();

  if p.client_id = auth.uid() then
    if p.status = 'draft' then raise exception 'send the request before writing to vendors' using errcode = '22023'; end if;
    if p.status = 'closed' then raise exception 'this request is closed' using errcode = '22023'; end if;
    if p_org_id is not null and not exists (
         select 1 from public.project_vendors where project_id = p.id and org_id = p_org_id
         union all select 1 from public.proposals where project_id = p.id and org_id = p_org_id and status <> 'draft') then
      raise exception 'that company is not working on this project' using errcode = '22023'; end if;
    insert into public.project_messages (project_id, org_id, author_id, from_client, body)
    values (p.id, p_org_id, auth.uid(), true, body) returning * into m;
    insert into public.email_outbox (to_email, template, payload)
    select distinct c.email, 'project_message',
           jsonb_build_object('project_id', p.id, 'title', p.title, 'from', me, 'body', left(body, 500), 'to_vendor', true)
    from public.project_vendors pv, lateral public.org_contacts(p.id, pv.org_id) as c(email)
    where pv.project_id = p.id and pv.status = 'accepted' and (p_org_id is null or pv.org_id = p_org_id);
  elsif org is not null and public.vendor_can_see_project(p.id) then
    if p_org_id is not null and p_org_id <> org then raise exception 'project not found' using errcode = 'P0002'; end if;
    if p.status = 'closed' then raise exception 'this request is closed' using errcode = '22023'; end if;
    insert into public.project_messages (project_id, org_id, author_id, from_client, body)
    values (p.id, org, auth.uid(), false, body) returning * into m;
    insert into public.email_outbox (to_email, template, payload)
    select c.email, 'project_message',
           jsonb_build_object('project_id', p.id, 'title', p.title, 'from', me || ', ' || public.org_name_for(org),
                              'body', left(body, 500), 'to_vendor', false)
    from public.profiles c where c.id = p.client_id;
  else
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  return m;
end $$;

-- ---------- d) customer edits a sent request ----------------------------
create function public.update_request(
  p_project_id uuid, p_title text, p_due_date date, p_address text, p_description text,
  p_scope text[], p_restricted text)
returns public.projects language plpgsql security definer set search_path = public as $$
declare p public.projects; n public.projects; changes text[] := '{}'; summary text;
begin
  perform public.require_login();
  select * into p from public.projects where id = p_project_id for update;
  if not found or p.client_id <> auth.uid() then raise exception 'project not found' using errcode = 'P0002'; end if;
  if p.status not in ('submitted','quoted') then
    raise exception 'only sent requests can be changed here (this one is %)', p.status using errcode = '22023'; end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'give the project a name (200 characters max)' using errcode = '22023'; end if;
  if p_restricted not in ('yes','no','unsure') then raise exception 'restricted must be yes, no or unsure' using errcode = '22023'; end if;
  if length(p_description) > 10000 or length(p_address) > 500 then raise exception 'that is too long' using errcode = '22023'; end if;

  update public.projects
     set title = btrim(p_title), due_date = p_due_date, address = nullif(btrim(p_address), ''),
         description = nullif(btrim(p_description), ''), scope = public.clean_scope(p_scope), restricted = p_restricted
   where id = p.id returning * into n;

  if n.title is distinct from p.title then changes := changes || ('name to “' || n.title || '”'); end if;
  if n.due_date is distinct from p.due_date then
    changes := changes || ('quotation date to ' || coalesce(to_char(n.due_date, 'Dy, Mon FMDD'), 'none')); end if;
  if n.address is distinct from p.address then changes := changes || ('job site to ' || coalesce(n.address, 'none')); end if;
  if n.scope is distinct from p.scope then
    changes := changes || ('what to price to ' || coalesce(nullif(array_to_string(n.scope, ', '), ''), 'nothing listed')); end if;
  if n.restricted is distinct from p.restricted then changes := changes || ('restricted project to ' || n.restricted); end if;
  if n.description is distinct from p.description then changes := changes || 'the notes'::text; end if;
  if cardinality(changes) = 0 then return n; end if;

  summary := 'Changed ' || array_to_string(changes, '; ') || '.';
  insert into public.project_messages (project_id, org_id, author_id, from_client, kind, body)
  values (p.id, null, auth.uid(), true, 'change', left(summary, 4000));
  insert into public.email_outbox (to_email, template, payload)
  select distinct c.email, 'request_updated', jsonb_build_object('project_id', p.id, 'title', n.title, 'changes', left(summary, 1000))
  from public.project_vendors pv, lateral public.org_contacts(p.id, pv.org_id) as c(email)
  where pv.project_id = p.id and pv.status = 'accepted';
  return n;
end $$;

-- ---------- e) accept with a reference; withdraw tells estimators --------
drop function public.decide_proposal(uuid, text, text);
create function public.decide_proposal(p_proposal_id uuid, p_decision text, p_note text default null, p_reference text default null)
returns public.proposals language plpgsql security definer set search_path = public as $$
declare pr public.proposals; p public.projects; note text := nullif(btrim(p_note), '');
        ref text := nullif(btrim(p_reference), '');
begin
  perform public.require_login();
  if p_decision not in ('accepted','rejected','revision_requested') then
    raise exception 'decision must be accepted, rejected or revision_requested' using errcode = '22023'; end if;
  if length(note) > 2000 then raise exception 'the note is too long (2000 characters max)' using errcode = '22023'; end if;
  if length(ref) > 100 then raise exception 'the reference is too long (100 characters max)' using errcode = '22023'; end if;
  select * into pr from public.proposals where id = p_proposal_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  select * into p from public.projects where id = pr.project_id for update;
  if p.client_id <> auth.uid() then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if pr.status <> 'sent' then raise exception 'this proposal is % and cannot be decided', pr.status using errcode = '22023'; end if;
  if p.status not in ('submitted','quoted') then raise exception 'project is already %', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.proposals
     set status = p_decision::public.proposal_status, decided_at = now(), decision_note = note,
         client_reference = case when p_decision = 'accepted' then ref end
   where id = pr.id returning * into pr;
  if p_decision = 'accepted' then
    update public.projects set status = 'accepted' where id = p.id;
    update public.proposals set status = 'rejected', decided_at = now()
     where project_id = p.id and id <> pr.id and status::text in ('sent','revision_requested');
  end if;
  insert into public.email_outbox (to_email, template, payload)
  select distinct e.email,
         case p_decision when 'revision_requested' then 'revision_requested' else 'proposal_' || p_decision end,
         jsonb_build_object('project_id', p.id, 'title', p.title, 'proposal_id', pr.id,
                            'version', pr.version_number, 'note', note, 'reference', pr.client_reference)
  from (select v.email from public.profiles v where v.id = pr.vendor_id
        union select c from public.org_contacts(p.id, pr.org_id) c) e(email);
  return pr;
end $$;

create or replace function public.close_project(p_project_id uuid)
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
  insert into public.email_outbox (to_email, template, payload)
  select distinct e.email, 'project_closed', jsonb_build_object('project_id', p.id, 'title', p.title)
  from (select v.email from public.profiles v
         where v.id in (select vendor_id from public.proposals where project_id = p.id and status <> 'draft')
        union
        select c.email from public.project_vendors pv, lateral public.org_contacts(p.id, pv.org_id) as c(email)
         where pv.project_id = p.id and pv.status = 'accepted') e(email);
  update public.proposals set status = 'withdrawn'
   where project_id = p.id and status::text in ('draft','sent','revision_requested');
  return p;
end $$;

-- ---------- grants -----------------------------------------------------
revoke all on public.project_vendors, public.project_messages from anon;
grant select on public.project_vendors, public.project_messages to authenticated;
revoke insert, update, delete on public.project_vendors, public.project_messages from authenticated;
grant all on public.project_vendors, public.project_messages to service_role;

revoke execute on function
  public.clean_scope(text[]), public.org_contacts(uuid, uuid),
  public.respond_to_request(uuid, boolean, uuid, date, text), public.post_project_message(uuid, text, uuid),
  public.update_request(uuid, text, date, text, text, text[], text),
  public.decide_proposal(uuid, text, text, text)
from public, anon;
grant execute on function
  public.respond_to_request(uuid, boolean, uuid, date, text), public.post_project_message(uuid, text, uuid),
  public.update_request(uuid, text, date, text, text, text[], text),
  public.decide_proposal(uuid, text, text, text)
to authenticated;
