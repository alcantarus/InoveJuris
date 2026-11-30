-- VERIFY — RPCs da Fase 2 (somente leitura)

select p.proname,
       pg_get_function_arguments(p.oid) as argumentos,
       has_function_privilege('authenticated', p.oid::regprocedure, 'EXECUTE') as auth_executa
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname like 'app_unified_%'
order by p.proname;

select count(*) as total_rpcs,
       count(*) filter (where has_function_privilege('authenticated', p.oid::regprocedure,'EXECUTE')) as com_grant
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname like 'app_unified_%';

-- 0 linhas e esperado na primeira execucao: nao havia RPCs app_unified_* antigas.
select count(*) as backup_linhas
from public.backup_modulo_fase2_rpcs_20261201;

select case
  when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname like 'app_unified_%') = 7
   and (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname like 'app_unified_%'
           and has_function_privilege('authenticated',p.oid::regprocedure,'EXECUTE')) = 7
   and to_regclass('public.backup_modulo_fase2_rpcs_20261201') is not null
  then 'OK' else 'FALHA'
end as situacao;
