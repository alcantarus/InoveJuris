-- VERIFY — correcao do ambiente em app_unified_link_member (somente leitura)
select
  pg_get_functiondef(p.oid) like '%is_demo%' as usa_is_demo,
  pg_get_functiondef(p.oid) like '%o.environment%' as ainda_usa_environment_inexistente
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_link_member';

select case
  when exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname='app_unified_link_member'
                  and pg_get_functiondef(p.oid) like '%is_demo%'
                  and pg_get_functiondef(p.oid) not like '%o.environment%')
  then 'OK' else 'FALHA'
end as situacao;
