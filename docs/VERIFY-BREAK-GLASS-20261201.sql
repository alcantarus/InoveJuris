-- VERIFY — Passo 9.3 Break-glass (somente leitura). 01/12/2026
-- Saida unica JSONB. Termina em rollback.

begin;

with
tbl as (
  select to_regclass('public.break_glass_audits') is not null as existe
),
cols as (
  select count(*) filter (where column_name in (
    'id','admin_user_id','organization_id','environment','reason','started_at','expires_at','ended_at','created_at'
  )) as n
  from information_schema.columns
  where table_schema='public' and table_name='break_glass_audits'
),
rls as (
  select coalesce((select relrowsecurity from pg_class where oid='public.break_glass_audits'::regclass), false) as rls_on
),
pols as (
  select count(*) as total,
         count(*) filter (where not polpermissive) as restritivas,
         count(*) filter (where polcmd='r') as sel,
         count(*) filter (where polcmd='a') as ins,
         count(*) filter (where polcmd='w') as upd,
         count(*) filter (where polcmd='d') as del
    from pg_policy
   where polrelid='public.break_glass_audits'::regclass
),
funcs as (
  select
    to_regprocedure('public.app_break_glass_open(uuid,uuid,text,integer)') is not null as open_ok,
    to_regprocedure('public.app_break_glass_close(uuid,uuid)') is not null as close_ok
),
grants as (
  select
    has_table_privilege('authenticated','public.break_glass_audits','SELECT') as auth_select,
    not has_table_privilege('anon','public.break_glass_audits','SELECT') as anon_no_select,
    has_function_privilege('authenticated','public.app_break_glass_open(uuid,uuid,text,integer)','EXECUTE') as auth_open,
    has_function_privilege('authenticated','public.app_break_glass_close(uuid,uuid)','EXECUTE') as auth_close
)
select jsonb_build_object(
  'database', current_database(),
  'break_glass_audits_existe', (select existe from tbl),
  'colunas_n', (select n from cols),
  'rls_ativa', (select rls_on from rls),
  'policies_total', (select total from pols),
  'policies_restritivas', (select restritivas from pols),
  'policy_select', (select sel from pols),
  'policy_insert', (select ins from pols),
  'policy_update', (select upd from pols),
  'policy_delete', (select del from pols),
  'app_break_glass_open', (select open_ok from funcs),
  'app_break_glass_close', (select close_ok from funcs),
  'auth_select', (select auth_select from grants),
  'anon_no_select', (select anon_no_select from grants),
  'auth_exec_open', (select auth_open from grants),
  'auth_exec_close', (select auth_close from grants),
  'situacao', case when
    (select existe from tbl)
    and (select n from cols) >= 9
    and (select rls_on from rls)
    and (select restritivas from pols) >= 4
    and (select open_ok from funcs)
    and (select close_ok from funcs)
    and (select auth_select from grants)
    and (select anon_no_select from grants)
    and (select auth_open from grants)
    and (select auth_close from grants)
  then 'OK' else 'FALHA' end
) as resultado;

rollback;