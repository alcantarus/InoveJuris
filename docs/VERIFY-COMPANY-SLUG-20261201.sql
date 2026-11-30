-- VERIFY — ajuste de slug (somente leitura)
select
  pg_get_function_arguments(p.oid) as argumentos,
  pg_get_functiondef(p.oid) like '%v_slug%' as gera_slug,
  has_function_privilege('authenticated', p.oid::regprocedure,'EXECUTE') as auth_executa
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_save_company';

select count(*) as backup_linhas
from public.backup_app_unified_save_company_20261201;

select case
  when exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public' and p.proname='app_unified_save_company'
       and pg_get_function_arguments(p.oid) like '%p_slug%'
  ) and (select count(*) from public.backup_app_unified_save_company_20261201) >= 1
  then 'OK' else 'FALHA'
end as situacao;
