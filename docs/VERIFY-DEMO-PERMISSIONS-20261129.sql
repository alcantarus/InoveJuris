-- VERIFY Fase D/3 corrigido: D demo membros * + _rls_demo_allowed estao em public.user_organizations,
-- NAO em public.demo_permissions. Saida unica JSONB. Somente leitura + rollback.

begin;

with
tabelas as (
  select
    to_regclass('public.demo_permissions') is not null as demo_permissions_ok,
    to_regclass('public.lgpd_consents') is not null as lgpd_consents_ok,
    to_regclass('public.break_glass_audits') is not null as break_glass_audits_ok,
    to_regclass('public.audit_logs') is not null as audit_logs_ok,
    to_regclass('public.user_organizations') is not null as user_organizations_ok
),
demo_cols as (
  select count(*) filter (where column_name in ('user_id','organization_id','permission_key','granted_by','granted_at')) as n
    from information_schema.columns
   where table_schema='public' and table_name='demo_permissions'
),
demo_constraint as (
  select count(*) as n from pg_constraint where conname='ck_demo_permission_key_20261129'
),
demo_rls as (
  select coalesce((select relrowsecurity from pg_class where oid='public.demo_permissions'::regclass), false) as rls_on
),
-- policies D demo membros + _rls_demo_allowed estao em user_organizations
uo_pols as (
  select count(*) filter (where polname='D demo membros select') as sel,
         count(*) filter (where polname='D demo membros insert') as ins,
         count(*) filter (where polname='D demo membros update') as upd,
         count(*) filter (where polname='D demo membros delete') as del,
         count(*) filter (where not polpermissive) as restritivas,
         count(*) filter (where pg_get_expr(polqual, polrelid) like '%_rls_demo_allowed%' or coalesce(pg_get_expr(polwithcheck, polrelid),'') like '%_rls_demo_allowed%') as usa_rls_demo_allowed,
         count(*) as total_uo
    from pg_policy
   where polrelid='public.user_organizations'::regclass
),
demo_perm_pols as (
  select count(*) filter (where polname='usuarios leem suas permissoes demo') as usuarios_leem_suas_permissoes_demo,
         count(*) as total_demo_permissions
    from pg_policy
   where polrelid='public.demo_permissions'::regclass
),
funcs as (
  select
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='user_demo_permission') as user_demo_permission,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_demo_targets') as app_demo_targets,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_my_demo_permissions') as app_my_demo_permissions,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_set_demo_permissions') as app_set_demo_permissions,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_demo_grant') as app_demo_grant,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_demo_revoke') as app_demo_revoke,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_demo_keys') as app_demo_keys,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_my_permissions') as app_my_permissions,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_demo_grants') as app_demo_grants,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='_rls_demo_allowed') as rls_demo_allowed
),
trg as (
  select exists(select 1 from pg_trigger where tgname='trg_demo_guard_profile' and not tgisinternal) as trg_demo_guard_profile
)
select jsonb_build_object(
  'database', current_database(),
  'demo_permissions_ok', (select demo_permissions_ok from tabelas),
  'user_organizations_ok', (select user_organizations_ok from tabelas),
  'lgpd_consents_ok', (select lgpd_consents_ok from tabelas),
  'break_glass_audits_ok', (select break_glass_audits_ok from tabelas),
  'audit_logs_ok', (select audit_logs_ok from tabelas),
  'demo_cols_n', (select n from demo_cols),
  'ck_demo_permission_key_20261129', (select n from demo_constraint)=1,
  'rls_demo_permissions', (select rls_on from demo_rls),
  -- extras reais de user_organizations (NAO derrubam OK, sao informativos)
  'D_demo_membros_select', (select sel from uo_pols)=1,
  'D_demo_membros_insert', (select ins from uo_pols)=1,
  'D_demo_membros_update', (select upd from uo_pols)=1,
  'D_demo_membros_delete', (select del from uo_pols)=1,
  'D_demo_membros_restritivas', (select restritivas from uo_pols),
  'D_demo_membros_usa_rls_demo_allowed', (select usa_rls_demo_allowed from uo_pols),
  'user_organizations_total', (select total_uo from uo_pols),
  'usuarios_leem_suas_permissoes_demo', (select usuarios_leem_suas_permissoes_demo from demo_perm_pols)=1,
  'demo_permissions_total', (select total_demo_permissions from demo_perm_pols),
  '_rls_demo_allowed', (select rls_demo_allowed from funcs),
  'private.user_demo_permission', (select user_demo_permission from funcs),
  'app_demo_targets', (select app_demo_targets from funcs),
  'app_my_demo_permissions', (select app_my_demo_permissions from funcs),
  'app_set_demo_permissions', (select app_set_demo_permissions from funcs),
  'app_demo_grant', (select app_demo_grant from funcs),
  'app_demo_revoke', (select app_demo_revoke from funcs),
  'app_demo_keys', (select app_demo_keys from funcs),
  'app_my_permissions', (select app_my_permissions from funcs),
  'app_demo_grants', (select app_demo_grants from funcs),
  'trg_demo_guard_profile', (select trg_demo_guard_profile from trg),
  -- OK minimo Fase D; extras Fase3D + lgpd/break_glass reportados, nao derrubam.
  'situacao',
  case when
    (select demo_permissions_ok from tabelas)
    and (select n from demo_cols) >= 5
    and (select n from demo_constraint)=1
    and (select rls_on from demo_rls)
    and (select user_demo_permission from funcs)
    and (select app_demo_targets from funcs)
    and (select app_my_demo_permissions from funcs)
    and (select app_set_demo_permissions from funcs)
    and (select usuarios_leem_suas_permissoes_demo from demo_perm_pols)=1
  then 'OK' else 'FALHA' end
) as resultado;

rollback;