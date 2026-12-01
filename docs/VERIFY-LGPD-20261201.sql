-- VERIFY — Passo 9.4 LGPD (somente leitura). 01/12/2026
-- Saida unica JSONB. Termina em rollback.

begin;

with
tbl as (
  select to_regclass('public.lgpd_consents') is not null as existe
),
cols as (
  select count(*) filter (where column_name in (
    'id','user_id','organization_id','environment','purpose','version','granted_at','revoked_at','created_at'
  )) as n
  from information_schema.columns
  where table_schema='public' and table_name='lgpd_consents'
),
rls as (
  select coalesce((select relrowsecurity from pg_class where oid='public.lgpd_consents'::regclass), false) as rls_on
),
pols as (
  select count(*) as total,
         count(*) filter (where not polpermissive) as restritivas
    from pg_policy
   where polrelid='public.lgpd_consents'::regclass
),
funcs as (
  select
    to_regprocedure('public.app_lgpd_register_consent(uuid,text,text)') is not null as register_ok,
    to_regprocedure('public.app_export_my_data(uuid)') is not null as export_ok,
    to_regprocedure('public.app_my_access_report(uuid)') is not null as report_ok,
    to_regprocedure('public.app_delete_my_data(uuid,text)') is not null as delete_ok
),
grants as (
  select
    has_table_privilege('authenticated','public.lgpd_consents','SELECT') as auth_select,
    not has_table_privilege('anon','public.lgpd_consents','SELECT') as anon_no_select,
    has_function_privilege('authenticated','public.app_export_my_data(uuid)','EXECUTE') as auth_export,
    has_function_privilege('authenticated','public.app_my_access_report(uuid)','EXECUTE') as auth_report,
    has_function_privilege('authenticated','public.app_delete_my_data(uuid,text)','EXECUTE') as auth_delete
)
select jsonb_build_object(
  'database', current_database(),
  'lgpd_consents_existe', (select existe from tbl),
  'colunas_n', (select n from cols),
  'rls_ativa', (select rls_on from rls),
  'policies_total', (select total from pols),
  'policies_restritivas', (select restritivas from pols),
  'app_lgpd_register_consent', (select register_ok from funcs),
  'app_export_my_data', (select export_ok from funcs),
  'app_my_access_report', (select report_ok from funcs),
  'app_delete_my_data', (select delete_ok from funcs),
  'auth_select', (select auth_select from grants),
  'anon_no_select', (select anon_no_select from grants),
  'auth_exec_export', (select auth_export from grants),
  'auth_exec_report', (select auth_report from grants),
  'auth_exec_delete', (select auth_delete from grants),
  'situacao', case when
    (select existe from tbl)
    and (select n from cols) >= 9
    and (select rls_on from rls)
    and (select restritivas from pols) >= 4
    and (select export_ok from funcs)
    and (select report_ok from funcs)
    and (select delete_ok from funcs)
    and (select auth_select from grants)
    and (select anon_no_select from grants)
    and (select auth_export from grants)
    and (select auth_report from grants)
    and (select auth_delete from grants)
  then 'OK' else 'FALHA' end
) as resultado;

rollback;