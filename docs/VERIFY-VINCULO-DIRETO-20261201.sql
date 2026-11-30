-- VERIFY — vinculo direto (somente leitura)
select
  pg_get_function_arguments(p.oid) as argumentos,
  has_function_privilege('authenticated',p.oid::regprocedure,'EXECUTE') as auth_executa
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_link_member';

select count(*) as backup_linhas
from public.backup_vinculo_direto_20261201;

select case
  when to_regprocedure('public.app_unified_link_member(uuid,bigint,uuid)') is not null
   and (select count(*) from public.backup_vinculo_direto_20261201)>=1
  then 'OK' else 'FALHA'
end as situacao;
