-- PARCEIROS F3 — VERIFY (somente leitura).
select count(*) filter (where valid_until is null) as vigentes,
       count(*) filter (where valid_until is not null) as encerrados_com_historico,
       count(*) filter (where valid_until is not null and end_reason is null) as encerrados_sem_motivo
  from public.client_relationships;

select grantee, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and table_name = 'client_relationships'
 order by grantee, privilege_type;

select indexname, indexdef from pg_indexes
 where schemaname = 'public' and tablename = 'client_relationships';
