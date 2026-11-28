-- ROLLBACK — volta _rls_organization_id() à definição anterior
-- 27/11/2026 — PREPARADO, NÃO EXECUTADO

begin;

do $$
declare
  r record;
begin
  for r in
    select definition
      from public.backup_func_org_id_cast_20261127
     where id = 1
  loop
    execute r.definition;
  end loop;
end $$;

revoke all on function public._rls_organization_id() from public, anon, authenticated;
grant execute on function public._rls_organization_id() to anon, authenticated;

select current_database() as database,
       (select count(*) from pg_proc p
         where p.pronamespace = 'public'::regnamespace
           and p.proname = '_rls_organization_id'
           and pg_get_functiondef(p.oid) like '%invalid_text_representation%') as cast_seguro_restante;

commit;
