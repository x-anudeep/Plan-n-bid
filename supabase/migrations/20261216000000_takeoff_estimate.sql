-- Phase 11 (proposal part): takeoff -> estimate -> quotation, per vendor company.
--   a) takeoff_lines: what the company will price on a project (typed by hand, or imported from the AI plan reading)
--   b) estimates + estimate_components: cost build-up per takeoff line (material, labor, equipment, subcontract),
--      overhead and margin. Written only through save_estimate(); readable with prices.view or estimate.manage.
--   c) import_takeoff(): copies the items extract-plan read from a plan into the company's takeoff.
--   d) project_documents.extraction_requested_by: the "plan read" email goes to whoever asked, not the uploader.
-- The quotation itself stays a proposal draft (the web app fills its lines from the estimate).

-- ---------- a) takeoff lines -------------------------------------------
create table public.takeoff_lines (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  org_id      uuid not null references public.orgs(id) on delete cascade,
  position    int not null default 0,
  tag         text check (char_length(tag) <= 40),
  category    text not null default 'other'
              check (category in ('window','door','storefront','frame','hardware','glass','stairs','railing','other')),
  description text not null check (char_length(btrim(description)) between 1 and 300),
  quantity    numeric(12,2) not null default 1 check (quantity >= 0 and quantity <= 1000000),
  unit        text not null default 'ea' check (char_length(btrim(unit)) between 1 and 12),
  width_in    numeric(8,2) check (width_in > 0 and width_in < 100000),
  height_in   numeric(8,2) check (height_in > 0 and height_in < 100000),
  location    text check (char_length(location) <= 200),
  note        text check (char_length(note) <= 1000),
  source      text not null default 'manual' check (source in ('ai','manual')),
  document_id uuid references public.project_documents(id) on delete set null,
  -- ai = read by AI, not checked yet; review = AI wasn't sure; ok = checked or typed by a person
  status      text not null default 'ok' check (status in ('ai','review','ok')),
  included    boolean not null default true,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index takeoff_lines_project on public.takeoff_lines (project_id, org_id, position);

-- New lines belong to the author's company; nobody moves a line to another company or project.
create function public.set_takeoff_line() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.org_id := public.my_org();
    new.created_by := auth.uid();
    if new.org_id is null then raise exception 'Only vendor teams keep a takeoff' using errcode = '42501'; end if;
  else
    new.org_id := old.org_id;
    new.project_id := old.project_id;
    new.created_by := old.created_by;
    new.source := old.source;
    new.document_id := old.document_id;
  end if;
  new.description := btrim(new.description);
  new.unit := btrim(new.unit);
  new.updated_at := now();
  return new;
end $$;
create trigger aa_set_org before insert or update on public.takeoff_lines
  for each row execute function public.set_takeoff_line();

alter table public.takeoff_lines enable row level security;
create policy takeoff_select on public.takeoff_lines for select to authenticated
  using (org_id = public.my_org() or public.is_admin());
create policy takeoff_insert on public.takeoff_lines for insert to authenticated
  with check (org_id = public.my_org() and public.has_perm('estimate.manage') and public.vendor_can_see_project(project_id));
create policy takeoff_update on public.takeoff_lines for update to authenticated
  using (org_id = public.my_org() and public.has_perm('estimate.manage'))
  with check (org_id = public.my_org());
create policy takeoff_delete on public.takeoff_lines for delete to authenticated
  using (org_id = public.my_org() and public.has_perm('estimate.manage'));

-- ---------- b) estimates -----------------------------------------------
create table public.estimates (
  project_id   uuid not null references public.projects(id) on delete cascade,
  org_id       uuid not null references public.orgs(id) on delete cascade,
  overhead_pct numeric(5,2) not null default 12 check (overhead_pct >= 0 and overhead_pct <= 100),
  margin_pct   numeric(5,2) not null default 18 check (margin_pct >= 0 and margin_pct < 90),
  labor_rate   numeric(10,2) not null default 85 check (labor_rate >= 0),
  updated_by   uuid references public.profiles(id) on delete set null,
  updated_at   timestamptz not null default now(),
  primary key (project_id, org_id)
);
create table public.estimate_components (
  id        uuid primary key default gen_random_uuid(),
  line_id   uuid not null references public.takeoff_lines(id) on delete cascade,
  org_id    uuid not null references public.orgs(id) on delete cascade,
  position  int not null default 0,
  kind      text not null check (kind in ('material','labor','equipment','sub')),
  name      text not null check (char_length(btrim(name)) between 1 and 200),
  per_unit  numeric(12,4) not null default 1 check (per_unit >= 0 and per_unit <= 1000000),   -- per measured unit of the line
  waste_pct numeric(5,2) not null default 0 check (waste_pct >= 0 and waste_pct <= 100),
  unit      text not null default 'ea' check (char_length(btrim(unit)) between 1 and 12),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0 and unit_cost <= 100000000)
);
create index estimate_components_line on public.estimate_components (line_id, position);

alter table public.estimates enable row level security;
alter table public.estimate_components enable row level security;
-- Costs are for people who price work; changes go through save_estimate().
create policy estimates_select on public.estimates for select to authenticated
  using ((org_id = public.my_org() and (public.has_perm('prices.view') or public.has_perm('estimate.manage'))) or public.is_admin());
create policy estimate_components_select on public.estimate_components for select to authenticated
  using ((org_id = public.my_org() and (public.has_perm('prices.view') or public.has_perm('estimate.manage'))) or public.is_admin());

/** Saves the estimate settings and replaces every cost component of the company's takeoff on this project. */
create function public.save_estimate(p_project_id uuid, p_overhead_pct numeric, p_margin_pct numeric,
                                     p_labor_rate numeric, p_components jsonb)
returns public.estimates
language plpgsql security definer set search_path = public as $$
declare
  o uuid := public.my_org();
  e public.estimates;
  c jsonb;
  i int := 0;
  l uuid;
begin
  if o is null or not public.has_perm('estimate.manage') then
    raise exception 'You''re not allowed to change estimates' using errcode = '42501';
  end if;
  if not public.vendor_can_see_project(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  p_components := coalesce(p_components, '[]'::jsonb);
  if jsonb_typeof(p_components) <> 'array' then raise exception 'Components must be a list' using errcode = '22023'; end if;
  if jsonb_array_length(p_components) > 3000 then raise exception 'An estimate holds at most 3000 components' using errcode = '22023'; end if;

  insert into public.estimates (project_id, org_id, overhead_pct, margin_pct, labor_rate, updated_by, updated_at)
  values (p_project_id, o, coalesce(p_overhead_pct, 12), coalesce(p_margin_pct, 18), coalesce(p_labor_rate, 85), auth.uid(), now())
  on conflict (project_id, org_id) do update
    set overhead_pct = excluded.overhead_pct, margin_pct = excluded.margin_pct, labor_rate = excluded.labor_rate,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into e;

  delete from public.estimate_components ec using public.takeoff_lines t
   where ec.line_id = t.id and t.project_id = p_project_id and t.org_id = o;

  for c in select value from jsonb_array_elements(p_components) loop
    i := i + 1;
    select t.id into l from public.takeoff_lines t
     where t.id = public.try_uuid(c->>'line_id') and t.project_id = p_project_id and t.org_id = o;
    if l is null then raise exception 'Component % belongs to an item that isn''t on this takeoff', i using errcode = '22023'; end if;
    insert into public.estimate_components (line_id, org_id, position, kind, name, per_unit, waste_pct, unit, unit_cost)
    values (l, o, i, c->>'kind', btrim(coalesce(c->>'name', '')),
            coalesce((c->>'per_unit')::numeric, 1), coalesce((c->>'waste_pct')::numeric, 0),
            coalesce(nullif(btrim(c->>'unit'), ''), 'ea'), coalesce((c->>'unit_cost')::numeric, 0));
  end loop;
  return e;
end $$;

-- ---------- c) AI plan reading -> takeoff ------------------------------
alter table public.project_documents
  add column if not exists extraction_requested_by uuid references public.profiles(id) on delete set null;

/** Adds the items the plan reader found in one document to the company's takeoff. Returns how many were added.
 *  Lines the reader wasn't sure about (no quantity, low confidence) come in as "review". */
create function public.import_takeoff(p_document_id uuid, p_replace boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare
  o uuid := public.my_org();
  d public.project_documents;
  it jsonb;
  n int := 0;
  pos int;
  cat text;
  conf numeric;
  q numeric;
  w numeric;
  h numeric;
  descr text;
  cats text[] := array['window','door','storefront','frame','hardware','glass','stairs','railing','other'];
begin
  if o is null or not public.has_perm('estimate.manage') then
    raise exception 'You''re not allowed to change the takeoff' using errcode = '42501';
  end if;
  select * into d from public.project_documents where id = p_document_id;
  if not found or not public.vendor_can_see_project(d.project_id) then
    raise exception 'document not found' using errcode = 'P0002';
  end if;
  if d.extraction_status <> 'done' or jsonb_typeof(d.extracted_data->'items') is distinct from 'array' then
    raise exception 'This plan hasn''t been read yet' using errcode = '22023';
  end if;
  if exists (select 1 from public.takeoff_lines where org_id = o and document_id = d.id) then
    if not coalesce(p_replace, false) then
      raise exception 'Items from this plan are already on your takeoff' using errcode = '22023';
    end if;
    delete from public.takeoff_lines where org_id = o and document_id = d.id;
  end if;
  select coalesce(max(position), 0) into pos from public.takeoff_lines where org_id = o and project_id = d.project_id;

  for it in select value from jsonb_array_elements(d.extracted_data->'items') loop
    exit when n >= 500;
    continue when jsonb_typeof(it) <> 'object';
    cat := lower(btrim(coalesce(it->>'category', 'other')));
    if not cat = any(cats) then cat := regexp_replace(cat, 's$', ''); end if;
    if not cat = any(cats) then cat := 'other'; end if;
    conf := case when jsonb_typeof(it->'confidence') = 'number' then (it->>'confidence')::numeric end;
    q := case when jsonb_typeof(it->'quantity') = 'number' and (it->>'quantity')::numeric between 0 and 1000000
              then round((it->>'quantity')::numeric, 2) end;
    w := case when jsonb_typeof(it->'width_in') = 'number' and (it->>'width_in')::numeric > 0 and (it->>'width_in')::numeric < 100000
              then round((it->>'width_in')::numeric, 2) end;
    h := case when jsonb_typeof(it->'height_in') = 'number' and (it->>'height_in')::numeric > 0 and (it->>'height_in')::numeric < 100000
              then round((it->>'height_in')::numeric, 2) end;
    descr := left(coalesce(nullif(btrim(it->>'description'), ''), nullif(btrim(it->>'material'), ''),
                           nullif(btrim(it->>'tag'), ''), 'Item from ' || d.name), 300);
    pos := pos + 1;
    n := n + 1;
    insert into public.takeoff_lines (project_id, position, tag, category, description, quantity, unit, width_in, height_in,
                                      location, note, source, document_id, status)
    values (d.project_id, pos, left(nullif(btrim(it->>'tag'), ''), 40), cat, descr, coalesce(q, 1),
            left(coalesce(nullif(btrim(it->>'unit'), ''), 'ea'), 12), w, h, left(nullif(btrim(it->>'location'), ''), 200),
            case when q is null then 'The plan reader couldn''t read the quantity. Check it on the plan.'
                 when conf is not null and conf < 0.7 then 'The plan reader wasn''t sure about this item. Check it on the plan.' end,
            'ai', d.id,
            case when q is null or (conf is not null and conf < 0.7) then 'review' else 'ai' end);
  end loop;
  return n;
end $$;

-- ---------- d) "plan read" email goes to whoever asked ------------------
create or replace function public.email_on_extraction() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.extraction_status = 'done' and old.extraction_status is distinct from 'done' then
    insert into public.email_outbox (to_email, template, payload)
    select u.email, 'extraction_done',
           jsonb_build_object('project_id', new.project_id, 'document_id', new.id, 'name', new.name, 'title', p.title,
                              'for_vendor', u.role = 'vendor',
                              'items', case when jsonb_typeof(new.extracted_data->'items') = 'array'
                                            then jsonb_array_length(new.extracted_data->'items') else 0 end)
    from public.profiles u, public.projects p
    where u.id = coalesce(new.extraction_requested_by, new.uploaded_by) and p.id = new.project_id;
  end if;
  return new;
end $$;

-- ---------- grants -----------------------------------------------------
revoke all on public.takeoff_lines, public.estimates, public.estimate_components from anon;
grant select, insert, update, delete on public.takeoff_lines to authenticated;
grant select on public.estimates, public.estimate_components to authenticated;
revoke insert, update, delete on public.estimates, public.estimate_components from authenticated;
grant all on public.takeoff_lines, public.estimates, public.estimate_components to service_role;

revoke execute on function
  public.set_takeoff_line(), public.save_estimate(uuid, numeric, numeric, numeric, jsonb),
  public.import_takeoff(uuid, boolean)
from public, anon;
grant execute on function
  public.save_estimate(uuid, numeric, numeric, numeric, jsonb), public.import_takeoff(uuid, boolean)
to authenticated;
