-- ===== Phase 11: takeoff -> estimate (proposal part)
-- Cast: client c, Northgate (owner9 admin, pm9 pm), vendor b (another company). Project 0a00 (Sun Valley Clinic) is sent.
reset role;
-- the plan reader finished on set.pdf (extract-plan writes this with the service role)
update public.project_documents
   set extraction_status = 'done', extraction_requested_by = '00000000-0000-0000-0000-0000000009b0',
       extracted_data = '{"project_type":"window","items":[
         {"tag":"A","category":"Windows","description":"Fixed window, aluminum","width_in":48,"height_in":72,"quantity":24,"material":null,"location":"North elevation","confidence":0.92},
         {"tag":"104","category":"door","description":"Door 104 hardware","width_in":null,"height_in":null,"quantity":null,"material":null,"location":null,"confidence":0.4},
         {"tag":null,"category":"skylight","description":"","width_in":-3,"height_in":null,"quantity":2,"material":"Dome skylight","location":null,"confidence":0.8},
         "not an item"],"notes":["Type C missing"]}'::jsonb
 where project_id = '11111111-1111-1111-1111-111111110a00' and name = 'set.pdf';
select pg_temp.check(pg_temp.mails('extraction_done', 'pm9@x.com') = 1, 'plan-read email goes to whoever asked');
select pg_temp.check((select (payload->>'for_vendor')::boolean from public.email_outbox where template = 'extraction_done' and to_email = 'pm9@x.com'), 'email knows it is for a vendor');
select set_config('t.doc', (select id::text from public.project_documents where project_id = '11111111-1111-1111-1111-111111110a00' and name = 'set.pdf'), false) is not null;
select set_config('t.ng', (select org_id::text from public.profiles where id = '00000000-0000-0000-0000-0000000009a0'), false) is not null;
set role authenticated;

-- pm imports the reading
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.check(public.import_takeoff(current_setting('t.doc')::uuid) = 3, 'import adds every readable item (skips non-objects)');
select pg_temp.check((select count(*) from public.takeoff_lines where status = 'review') = 1, 'items without a quantity need review');
select pg_temp.check((select quantity = 1 and note like '%quantity%' from public.takeoff_lines where tag = '104'), 'missing quantity defaults to 1 with a note');
select pg_temp.check((select category from public.takeoff_lines where tag = 'A') = 'window', 'plural categories map to the list');
select pg_temp.check((select category || '|' || description || '|' || coalesce(width_in::text, 'null') from public.takeoff_lines where tag is null) = 'other|Dome skylight|null', 'unknown category -> other, material as description, bad sizes dropped');
select pg_temp.check((select bool_and(org_id = current_setting('t.ng')::uuid and source = 'ai') from public.takeoff_lines), 'imported lines belong to the company');
select pg_temp.expect_error($$select public.import_takeoff(current_setting('t.doc')::uuid)$$, 'already on your takeoff');
select pg_temp.check(public.import_takeoff(current_setting('t.doc')::uuid, true) = 3, 'replace re-imports');
select pg_temp.check((select count(*) from public.takeoff_lines) = 3, 'replace does not duplicate');

-- hand-typed lines; nobody moves a line
insert into public.takeoff_lines (project_id, category, description, quantity, unit, org_id, source)
values ('11111111-1111-1111-1111-111111110a00', 'other', '  Freight from factory ', 2, 'load', '00000000-0000-0000-0000-000000000000', 'manual');
select pg_temp.check((select description = 'Freight from factory' and org_id = current_setting('t.ng')::uuid and status = 'ok'
                       from public.takeoff_lines where unit = 'load'), 'typed lines are trimmed, take my company, start checked');
update public.takeoff_lines set status = 'ok', quantity = 3 where tag = '104';
update public.takeoff_lines set project_id = '11111111-1111-1111-1111-111111110a10', source = 'manual' where tag = 'A';
select pg_temp.check((select project_id = '11111111-1111-1111-1111-111111110a00' and source = 'ai' from public.takeoff_lines where tag = 'A'), 'project and source stay put');
select pg_temp.expect_error($$insert into public.takeoff_lines (project_id, description) values ('11111111-1111-1111-1111-111111110a00', '   ')$$, 'check constraint');
select pg_temp.expect_error($$insert into public.takeoff_lines (project_id, description, quantity) values ('11111111-1111-1111-1111-111111110a00', 'x', -1)$$, 'check constraint');

-- estimate: one save replaces every component
select set_config('t.la', (select id::text from public.takeoff_lines where tag = 'A'), false) is not null;
select set_config('t.lf', (select id::text from public.takeoff_lines where unit = 'load'), false) is not null;
select (public.save_estimate('11111111-1111-1111-1111-111111110a00', 12, 20, 92, jsonb_build_array(
  jsonb_build_object('line_id', current_setting('t.la'), 'kind', 'material', 'name', 'Window unit', 'per_unit', 1, 'waste_pct', 2, 'unit', 'ea', 'unit_cost', 780),
  jsonb_build_object('line_id', current_setting('t.la'), 'kind', 'labor', 'name', 'Install', 'per_unit', 1.6, 'unit', 'h', 'unit_cost', 92),
  jsonb_build_object('line_id', current_setting('t.lf'), 'kind', 'equipment', 'name', 'Truckload', 'unit_cost', 2400)))).margin_pct = 20;
select pg_temp.check((select count(*) from public.estimate_components) = 3, 'components saved');
select pg_temp.check((select string_agg(kind, ',' order by position) from public.estimate_components) = 'material,labor,equipment', 'components keep their order');
select (public.save_estimate('11111111-1111-1111-1111-111111110a00', 10, 18, 92, jsonb_build_array(
  jsonb_build_object('line_id', current_setting('t.la'), 'kind', 'material', 'name', 'Window unit', 'unit_cost', 800)))).overhead_pct = 10;
select pg_temp.check((select count(*) from public.estimate_components) = 1, 'saving replaces the components');
select pg_temp.check((select count(*) from public.estimates) = 1, 'one estimate per company and project');
select pg_temp.expect_error($$select public.save_estimate('11111111-1111-1111-1111-111111110a00', 12, 95, 92, '[]')$$, 'check constraint');
select pg_temp.expect_error($$select public.save_estimate('11111111-1111-1111-1111-111111110a00', 12, 18, 92,
  jsonb_build_array(jsonb_build_object('line_id', current_setting('t.la'), 'kind', 'magic', 'name', 'x')))$$, 'check constraint');
select pg_temp.expect_error($$select public.save_estimate('11111111-1111-1111-1111-111111110a00', 12, 18, 92,
  jsonb_build_array(jsonb_build_object('line_id', gen_random_uuid(), 'kind', 'material', 'name', 'x')))$$, 'isn''t on this takeoff');
select pg_temp.expect_error($$insert into public.estimate_components (line_id, org_id, kind, name) values (current_setting('t.la')::uuid, current_setting('t.ng')::uuid, 'material', 'x')$$, 'permission denied');
-- a deleted line takes its components with it
delete from public.takeoff_lines where unit = 'load';
select pg_temp.check((select count(*) from public.takeoff_lines) = 3, 'lines can be deleted');

-- another company sees none of it and can't touch it
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from public.takeoff_lines) = 0, 'other companies see no takeoff');
select pg_temp.check((select count(*) from public.estimates) + (select count(*) from public.estimate_components) = 0, 'other companies see no estimate');
update public.takeoff_lines set quantity = 0 where tag = 'A';
delete from public.takeoff_lines;
select pg_temp.expect_error($$select public.save_estimate('11111111-1111-1111-1111-111111110a00', 12, 18, 92,
  jsonb_build_array(jsonb_build_object('line_id', current_setting('t.la'), 'kind', 'material', 'name', 'x')))$$, 'isn''t on this takeoff');
select pg_temp.check(public.import_takeoff(current_setting('t.doc')::uuid) = 3, 'another company imports its own copy');
select pg_temp.check((select count(*) from public.takeoff_lines) = 3, 'their copy only');

-- without estimate.manage: read the takeoff, change nothing
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select public.set_role_permissions('{"pm": ["project.assign"]}') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009b0';
select pg_temp.check((select count(*) from public.takeoff_lines) = 3, 'teammates read the takeoff');
select pg_temp.check((select count(*) from public.estimate_components) = 0, 'costs hidden without prices.view');
select pg_temp.expect_error($$select public.import_takeoff(current_setting('t.doc')::uuid, true)$$, 'not allowed');
select pg_temp.expect_error($$select public.save_estimate('11111111-1111-1111-1111-111111110a00', 12, 18, 92, '[]')$$, 'not allowed');
select pg_temp.expect_error($$insert into public.takeoff_lines (project_id, description) values ('11111111-1111-1111-1111-111111110a00', 'x')$$, 'row-level security');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000009a0';
select public.set_role_permissions('{}') is not null;
select pg_temp.check((select quantity from public.takeoff_lines where tag = 'A') = 24, 'the other company changed nothing');
select pg_temp.check((select count(*) from public.estimate_components) = 1, 'team admin sees the costs');

-- customers and suppliers never see takeoffs
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from public.takeoff_lines) + (select count(*) from public.estimates) = 0, 'customers see no takeoff or estimate');
select pg_temp.expect_error($$insert into public.takeoff_lines (project_id, description) values ('11111111-1111-1111-1111-111111110a00', 'x')$$, 'Only vendor teams');
select pg_temp.expect_error($$select public.import_takeoff(current_setting('t.doc')::uuid)$$, 'not allowed');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from public.takeoff_lines) = 0, 'suppliers see no takeoff');
reset role;

set role anon;
select pg_temp.expect_error($$select * from public.takeoff_lines$$, 'permission denied');
select pg_temp.expect_error($$select public.import_takeoff(current_setting('t.doc')::uuid)$$, 'permission denied');
reset role;
