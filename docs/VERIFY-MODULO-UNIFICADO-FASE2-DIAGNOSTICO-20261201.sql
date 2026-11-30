-- Diagnostico do FALHA das RPCs da Fase 2 — somente leitura.
select 'rpcs_totais_=7' as criterio,
       (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname like 'app_unified_%') as valor,
       ((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname like 'app_unified_%')=7) as passou
union all
select 'rpcs_com_grant_=7',
       (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname like 'app_unified_%'
           and has_function_privilege('authenticated',p.oid::regprocedure,'EXECUTE')),
       ((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and p.proname like 'app_unified_%'
            and has_function_privilege('authenticated',p.oid::regprocedure,'EXECUTE'))=7)
union all
select 'backup_>=1',
       (select count(*) from public.backup_modulo_fase2_rpcs_20261201),
       ((select count(*) from public.backup_modulo_fase2_rpcs_20261201)>=1)
order by criterio;

select p.proname, pg_get_function_arguments(p.oid) as argumentos
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname like 'app_unified_%'
order by p.proname;
