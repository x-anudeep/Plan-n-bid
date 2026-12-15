-- ===== Phase 8: door projects
reset role; set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into public.projects (id, title, type) values ('11111111-1111-1111-1111-1111111108d0', 'Office doors', 'door');
select pg_temp.check((select type::text from public.projects where id = '11111111-1111-1111-1111-1111111108d0') = 'door', 'clients can create door projects');
delete from public.projects where id = '11111111-1111-1111-1111-1111111108d0';
reset role;
