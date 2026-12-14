-- =====================================================================
-- PLAN-N-BID — marketplace gaps (PLAN.md "Migration")
--   a) invited suppliers read the project behind a bid request (limited fields) + its plans
--   b) withdraw_proposal            c) revision requests + decision notes
--   d) atomic create_bid_request; bid-request items locked once a bid exists
--   e) set_user_permissions, reactivate_user (no "approved" email)
--   f) project_documents.extraction_started_at (+ extract-plan retry after 10 min)
--   g) more emails: account_suspended, project_closed, bid_rejected, bid_request_closed,
--      proposal_withdrawn, revision_requested, extraction_done
-- Never edit 20261214000000_init.sql; later changes go in new files.
-- Functions are plpgsql where they mention the new enum value (it can't be used
-- in the transaction that adds it, and plpgsql bodies are only checked when run).
-- =====================================================================

-- ---------- c) schema: new proposal status + note ---------------------
alter type public.proposal_status add value if not exists 'revision_requested';
alter table public.proposals
  add column if not exists decision_note text check (decision_note is null or length(decision_note) <= 2000);

-- ---------- f) schema: when the current extraction started -----------
alter table public.project_documents add column if not exists extraction_started_at timestamptz;

-- ---------- a) suppliers: plans for projects they are invited to bid on
create function public.supplier_can_see_project(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_approved_as('supplier') and exists (
    select 1 from public.bid_request_suppliers s
    join public.bid_requests br on br.id = s.bid_request_id
    where br.project_id = pid and s.supplier_id = auth.uid())
$$;

create policy docs_select_supplier on public.project_documents for select to authenticated
  using (public.supplier_can_see_project(project_id));

create policy "project docs: invited suppliers read" on storage.objects
  for select to authenticated
  using (bucket_id = 'project-documents'
         and public.supplier_can_see_project(public.try_uuid((storage.foldername(name))[1])));

-- Suppliers get no row access to projects (that would expose client_id, status, data).
-- They read these five fields through this function instead.
create function public.supplier_projects()
returns table (id uuid, title text, type public.project_type, address text, description text)
language sql stable security definer set search_path = public as $$
  select p.id, p.title, p.type, p.address, p.description
  from public.projects p
  where public.supplier_can_see_project(p.id)
  order by p.title
$$;

-- ---------- b/c) proposals --------------------------------------------
-- send: a new version also supersedes a version the client asked to revise
create or replace function public.send_proposal(p_proposal_id uuid)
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
   where project_id = pr.project_id and vendor_id = pr.vendor_id and status in ('sent','revision_requested');
  update public.proposals set status = 'sent', sent_at = now() where id = pr.id returning * into pr;
  update public.projects set status = 'quoted' where id = p.id and status = 'submitted';
  insert into public.email_outbox (to_email, template, payload)
  select c.email, 'proposal_received',
         jsonb_build_object('project_id', p.id, 'title', p.title, 'proposal_id', pr.id,
                            'amount', pr.amount, 'currency', pr.currency, 'version', pr.version_number)
  from public.profiles c where c.id = p.client_id;
  return pr;
end $$;

create function public.withdraw_proposal(p_proposal_id uuid)
returns public.proposals language plpgsql security definer set search_path = public as $$
declare pr public.proposals; p public.projects;
begin
  perform public.require_login();
  select * into pr from public.proposals where id = p_proposal_id for update;
  if not found or pr.vendor_id <> auth.uid() then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if not public.has_perm('proposal.create') then raise exception 'not allowed' using errcode = '42501'; end if;
  if pr.status::text not in ('sent','revision_requested') then
    raise exception 'only sent proposals can be withdrawn (this one is %)', pr.status using errcode = '22023'; end if;
  select * into p from public.projects where id = pr.project_id for update;
  if p.status not in ('submitted','quoted') then raise exception 'project is already %', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.proposals set status = 'withdrawn', decided_at = now() where id = pr.id returning * into pr;
  -- nothing left on the table -> the project is open for proposals again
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

drop function public.decide_proposal(uuid, text);
create function public.decide_proposal(p_proposal_id uuid, p_decision text, p_note text default null)
returns public.proposals language plpgsql security definer set search_path = public as $$
declare pr public.proposals; p public.projects; note text := nullif(btrim(p_note), '');
begin
  perform public.require_login();
  if p_decision not in ('accepted','rejected','revision_requested') then
    raise exception 'decision must be accepted, rejected or revision_requested' using errcode = '22023'; end if;
  if length(note) > 2000 then raise exception 'the note is too long (2000 characters max)' using errcode = '22023'; end if;
  select * into pr from public.proposals where id = p_proposal_id for update;
  if not found then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  select * into p from public.projects where id = pr.project_id for update;
  if p.client_id <> auth.uid() then raise exception 'proposal not found' using errcode = 'P0002'; end if;
  if pr.status <> 'sent' then raise exception 'this proposal is % and cannot be decided', pr.status using errcode = '22023'; end if;
  if p.status not in ('submitted','quoted') then raise exception 'project is already %', p.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.proposals
     set status = p_decision::public.proposal_status, decided_at = now(), decision_note = note
   where id = pr.id returning * into pr;
  if p_decision = 'accepted' then
    update public.projects set status = 'accepted' where id = p.id;
    update public.proposals set status = 'rejected', decided_at = now()
     where project_id = p.id and id <> pr.id and status::text in ('sent','revision_requested');
  end if;
  insert into public.email_outbox (to_email, template, payload)
  select v.email,
         case p_decision when 'revision_requested' then 'revision_requested' else 'proposal_' || p_decision end,
         jsonb_build_object('project_id', p.id, 'title', p.title, 'proposal_id', pr.id,
                            'version', pr.version_number, 'note', note)
  from public.profiles v where v.id = pr.vendor_id;
  return pr;
end $$;

-- close: also withdraws versions waiting on a revision; tells vendors who quoted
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
  select v.email, 'project_closed', jsonb_build_object('project_id', p.id, 'title', p.title)
  from public.profiles v
  where v.id in (select vendor_id from public.proposals where project_id = p.id and status <> 'draft');
  update public.proposals set status = 'withdrawn'
   where project_id = p.id and status::text in ('draft','sent','revision_requested');
  return p;
end $$;

-- ---------- d) bid requests ------------------------------------------
create function public.create_bid_request(
  p_project_id uuid, p_title text, p_items jsonb, p_due_date date default null, p_supplier_ids uuid[] default '{}')
returns public.bid_requests language plpgsql security definer set search_path = public as $$
declare br public.bid_requests;
begin
  perform public.require_login();
  if not (public.is_approved_as('vendor') and public.has_perm('bid_request.create')) then
    raise exception 'your account is not allowed to create bid requests' using errcode = '42501'; end if;
  if not public.vendor_can_see_project(p_project_id) then raise exception 'project not found' using errcode = 'P0002'; end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'give the bid request a title' using errcode = '22023'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'add at least one item' using errcode = '22023'; end if;
  if coalesce(cardinality(p_supplier_ids), 0) = 0 then raise exception 'invite at least one supplier' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_supplier_ids) s where not public.user_is_approved_as(s, 'supplier')) then
    raise exception 'one of the invited users is not an approved supplier' using errcode = '22023'; end if;
  insert into public.bid_requests (project_id, vendor_id, title, items, due_date)
  values (p_project_id, auth.uid(), btrim(p_title), p_items, p_due_date) returning * into br;
  insert into public.bid_request_suppliers (bid_request_id, supplier_id)   -- email_on_invite fires per row
  select br.id, s from (select distinct unnest(p_supplier_ids) as s) x;
  return br;
end $$;

-- Suppliers priced the items they saw: once a bid exists, the item list is frozen.
create function public.guard_bid_request_items() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.items is distinct from old.items and exists (select 1 from public.bids where bid_request_id = old.id) then
    raise exception 'items are locked once a supplier has bid; create a new bid request instead' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger guard_items before update on public.bid_requests
  for each row execute function public.guard_bid_request_items();

-- award: losing suppliers hear about it
create or replace function public.award_bid(p_bid_id uuid)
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
  if not found or br.vendor_id <> auth.uid() then raise exception 'bid request not found' using errcode = 'P0002'; end if;
  if br.status <> 'open' then raise exception 'bid request is already %', br.status using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.bid_requests set status = 'closed' where id = br.id returning * into br;
  insert into public.email_outbox (to_email, template, payload)
  select s.email, 'bid_request_closed', jsonb_build_object('bid_request_id', br.id, 'title', br.title)
  from public.bid_request_suppliers i join public.profiles s on s.id = i.supplier_id
  where i.bid_request_id = br.id;
  return br;
end $$;

-- ---------- e) admin -------------------------------------------------
create function public.known_permissions() returns text[] language sql immutable as $$
  select array['project.submit','proposal.create','bid_request.create','ratecard.manage','bid.submit']
$$;

create function public.set_user_permissions(p_user_id uuid, p_permissions text[])
returns public.profiles language plpgsql security definer set search_path = public as $$
declare pr public.profiles; bad text;
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select x into bad from unnest(coalesce(p_permissions, '{}')) x where x <> all (public.known_permissions()) limit 1;
  if bad is not null then raise exception 'unknown permission: %', bad using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles
     set permissions = array(select distinct x from unnest(coalesce(p_permissions, '{}')) x order by x)
   where id = p_user_id returning * into pr;
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;
  return pr;
end $$;

-- suspended -> approved; keeps permissions; no "approved" email
create function public.reactivate_user(p_user_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare pr public.profiles;
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into pr from public.profiles where id = p_user_id for update;
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;
  if pr.status <> 'suspended' then raise exception 'only suspended users can be reactivated' using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles set status = 'approved' where id = p_user_id returning * into pr;
  return pr;
end $$;

create or replace function public.suspend_user(p_user_id uuid)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare pr public.profiles;
begin
  perform public.require_login();
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_user_id = auth.uid() then raise exception 'you cannot suspend yourself' using errcode = '22023'; end if;
  perform set_config('app.via_rpc', 'on', true);
  update public.profiles set status = 'suspended' where id = p_user_id returning * into pr;
  if not found then raise exception 'user not found' using errcode = 'P0002'; end if;
  insert into public.email_outbox (to_email, template, payload)
  values (pr.email, 'account_suspended', jsonb_build_object('role', pr.role));
  return pr;
end $$;

-- ---------- f/g) extraction finished -> tell the uploader -------------
create function public.email_on_extraction() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.extraction_status = 'done' and old.extraction_status is distinct from 'done' then
    insert into public.email_outbox (to_email, template, payload)
    select u.email, 'extraction_done',
           jsonb_build_object('project_id', new.project_id, 'document_id', new.id, 'name', new.name, 'title', p.title,
                              'items', case when jsonb_typeof(new.extracted_data->'items') = 'array'
                                            then jsonb_array_length(new.extracted_data->'items') else 0 end)
    from public.profiles u, public.projects p
    where u.id = new.uploaded_by and p.id = new.project_id;
  end if;
  return new;
end $$;
create trigger email_extraction after update on public.project_documents
  for each row execute function public.email_on_extraction();

-- ---------- grants ---------------------------------------------------
-- Supabase grants new functions to anon/authenticated by default: take that back, then allow what's needed.
revoke execute on function
  public.supplier_can_see_project(uuid), public.supplier_projects(),
  public.withdraw_proposal(uuid), public.decide_proposal(uuid, text, text),
  public.create_bid_request(uuid, text, jsonb, date, uuid[]),
  public.guard_bid_request_items(), public.known_permissions(),
  public.set_user_permissions(uuid, text[]), public.reactivate_user(uuid),
  public.email_on_extraction()
from public, anon;
grant execute on function
  public.supplier_can_see_project(uuid),   -- used inside RLS policies
  public.supplier_projects(),
  public.withdraw_proposal(uuid), public.decide_proposal(uuid, text, text),
  public.create_bid_request(uuid, text, jsonb, date, uuid[]),
  public.known_permissions(),
  public.set_user_permissions(uuid, text[]), public.reactivate_user(uuid)
to authenticated;
