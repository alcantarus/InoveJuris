-- Diagnostico somente leitura da RPC de vinculo (01/12/2026)
select
  p.oid::regprocedure as assinatura,
  pg_get_functiondef(p.oid) as definicao
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_link_member';

-- Grants atuais
select
  has_function_privilege('authenticated', p.oid::regprocedure, 'EXECUTE') as auth_executa,
  has_function_privilege('anon', p.oid::regprocedure, 'EXECUTE') as anon_executa,
  pg_get_userbyid(p.proowner) as owner
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='app_unified_link_member';

-- Tabela de aliases (para a tela de integracao)
select count(*) as aliases from public.permission_aliases;
