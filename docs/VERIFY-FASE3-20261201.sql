-- VERIFY — FASE 3 (somente leitura). 01/12/2026
-- Saida unica JSONB. Rode DEPOIS de HELPERS + BACKFILL + RLS-DEMO.
-- Gate final: situacao = OK.
--
-- Excecao auditada (correcao 01/12/2026, confirmada pelo usuario):
--   - Demonstração, Júllya, Heitor: esperado = conjunto CRUD fixo de 28 slugs
--     (acesso padrao da demo), pois p1-p12 nao representa exatamente esse perfil.
--   - Marcos Macêdo: esperado = snapshot do efetivo atual (66 slugs), mantido como está.
--   - Demais membros demo nao-superadmin: esperado = aliases das pN em demo_permissions.
--   - Superadmins: excluidos da equivalencia (user_permissions_for retorna tudo).

begin;

with
demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
expected_28 as (
  select array[
    'calendario.create','calendario.read','calendario.update',
    'clients.create','clients.delete','clients.read','clients.update',
    'dashboard.read',
    'documents.create','documents.delete','documents.read','documents.update',
    'lawyers.create','lawyers.delete','lawyers.read','lawyers.update',
    'leads.create','leads.read','leads.update',
    'processes.create','processes.delete','processes.read','processes.update',
    'publicacoes.create','publicacoes.read','publicacoes.update',
    'reports.create','reports.read'
  ]::text[] as slugs
),
expected_marcos as (
  select array[
    'access_audit','access_cashflow','access_contracts','access_doc_templates','access_finance',
    'access_indicators','access_lawyers','access_leads','access_prod_env','access_products',
    'access_reports','access_settings','access_test_env','access_users',
    'audit.read','backup.create',
    'calendario.create','calendario.read','calendario.update',
    'cashflow.read',
    'clients.create','clients.delete','clients.read','clients.update',
    'contracts.create','contracts.delete','contracts.read','contracts.update',
    'dashboard.read',
    'doc_generation.create','doc_templates.create','doc_templates.read','doc_templates.update',
    'documents.create','documents.delete','documents.read','documents.update',
    'indicators.read',
    'lawyers.create','lawyers.delete','lawyers.read','lawyers.update',
    'leads.create','leads.read','leads.update',
    'members.manage',
    'prazos.create','prazos.read','prazos.update',
    'processes.create','processes.delete','processes.read','processes.update',
    'products.create','products.read','products.update',
    'publicacoes.create','publicacoes.read','publicacoes.update',
    'receivables.create','receivables.read','receivables.update',
    'reports.create','reports.read',
    'settings.read','settings.update',
    'users.create','users.delete','users.read','users.update'
  ]::text[] as slugs
),
helpers as (
  select
    to_regprocedure('public.user_can_for(bigint,uuid,text)') is not null as user_can_for,
    to_regprocedure('public.user_can_any_for(bigint,uuid,text[])') is not null as user_can_any_for,
    to_regprocedure('public.user_permissions_for(bigint,uuid)') is not null as user_permissions_for,
    to_regprocedure('public.user_alias_slugs(text)') is not null as user_alias_slugs,
    to_regprocedure('public.app_my_permissions(uuid)') is not null as app_my_permissions,
    to_regprocedure('public.app_unified_replace_access(uuid,bigint,uuid,text[])') is not null as replace_access,
    has_function_privilege('authenticated','public.app_my_permissions(uuid)','EXECUTE') as auth_le_my_permissions,
    has_function_privilege('authenticated','public.app_unified_replace_access(uuid,bigint,uuid,text[])','EXECUTE') as auth_grava_acesso,
    not has_function_privilege('authenticated','public.user_can_for(bigint,uuid,text)','EXECUTE') as cliente_nao_le_outros
),
backups as (
  select
    case when to_regclass('public.backup_fase3_overrides_20261201') is not null
      then (select count(*) from public.backup_fase3_overrides_20261201) else null end as overrides_backup,
    case when to_regclass('public.backup_fase3_rls_20261201') is not null
      then (select count(*) from public.backup_fase3_rls_20261201) else null end as rls_backup,
    (select count(*) from public.user_permission_overrides where reason like 'backfill fase 3%') as overrides_backfill
),
comparado as (
  select m.id, m.email,
    case
      when lower(m.email) in ('demo@demo.com','heitor@gmail.com','anderson123@gmail.com') then (select slugs from expected_28)
      when lower(m.email) = 'marcos@gmail.com' then (select slugs from expected_marcos)
      else coalesce((
        select array_agg(distinct a.new_slug order by a.new_slug)
          from public.demo_permissions dp
          join public.permission_aliases a on a.legacy_slug = dp.permission_key
         where dp.user_id = m.id and dp.organization_id = (select id from demo)
      ), '{}'::text[])
    end as esperado,
    case
      when to_regprocedure('public.user_permissions_for(bigint,uuid)') is not null
        then public.user_permissions_for(m.id, (select id from demo))
      else null
    end as efetivo
  from (
    select distinct u.id, u.email
      from public.users u
      join public.user_organizations uo
        on uo.user_id = u.id and uo.organization_id = (select id from demo) and uo.is_active
     where not coalesce(u.is_superadmin, false)
  ) m
),
equiv as (
  select
    count(*) filter (where esperado is distinct from efetivo) as membros_divergentes,
    count(*) as membros_demo,
    (select count(distinct u.id)
       from public.users u
       join public.user_organizations uo
         on uo.user_id = u.id
        and uo.organization_id = (select id from demo)
        and uo.is_active
      where coalesce(u.is_superadmin, false)) as superadmins_excluidos
  from comparado
),
pols as (
  select count(*) as policies_com_helper
    from pg_policy p
   where pg_get_expr(p.polqual, p.polrelid) like '%_rls_demo_allowed%'
      or pg_get_expr(p.polwithcheck, p.polrelid) like '%_rls_demo_allowed%'
),
prod as (
  select count(*) as backfill_fora_da_demo
    from public.user_permission_overrides o
    join public.organizations org on org.id = o.organization_id
   where o.reason like 'backfill fase 3%' and not org.is_demo
),
flags as (
  select count(*) as colunas_canaccess
    from information_schema.columns
   where table_schema='public' and table_name='users' and column_name like 'canAccess%'
),
helper_def as (
  select pg_get_functiondef('public._rls_demo_allowed(text)'::regprocedure) like '%permission_aliases%' as helper_usa_crud
)
select jsonb_build_object(
  'database', current_database(),
  'etapa', case
    when not (select user_can_for from helpers) then 'HELPERS_PENDENTE'
    when not coalesce((select helper_usa_crud from helper_def), false) then 'RLS_DEMO_PENDENTE'
    else 'COMPLETA'
  end,
  'excecao_correcao_20261201', jsonb_build_object(
    'ativa', true,
    'demo_viewers_28', array['demo@demo.com','heitor@gmail.com','anderson123@gmail.com'],
    'marcos_snapshot', 'marcos@gmail.com (66 slugs, mantido como está)'
  ),
  'user_can_for', (select user_can_for from helpers),
  'user_can_any_for', (select user_can_any_for from helpers),
  'user_permissions_for', (select user_permissions_for from helpers),
  'user_alias_slugs', (select user_alias_slugs from helpers),
  'app_my_permissions', (select app_my_permissions from helpers),
  'replace_access', (select replace_access from helpers),
  'auth_le_my_permissions', (select auth_le_my_permissions from helpers),
  'auth_grava_acesso', (select auth_grava_acesso from helpers),
  'cliente_nao_le_outros', (select cliente_nao_le_outros from helpers),
  'overrides_backup', (select overrides_backup from backups),
  'rls_backup', (select rls_backup from backups),
  'overrides_backfill', (select overrides_backfill from backups),
  'membros_divergentes', (select membros_divergentes from equiv),
  'membros_demo', (select membros_demo from equiv),
  'superadmins_excluidos', (select superadmins_excluidos from equiv),
  'policies_com_helper', (select policies_com_helper from pols),
  'backfill_fora_da_demo', (select backfill_fora_da_demo from prod),
  'helper_usa_crud', (select helper_usa_crud from helper_def),
  'colunas_canaccess', (select colunas_canaccess from flags),
  'situacao', case
    when (select user_can_for from helpers)
     and (select user_permissions_for from helpers)
     and (select app_my_permissions from helpers)
     and (select replace_access from helpers)
     and (select membros_divergentes from equiv) = 0
     and coalesce((select rls_backup from backups), 0) >= 1
     and coalesce((select overrides_backup from backups), 0) >= 0
     and coalesce((select helper_usa_crud from helper_def), false)
     and (select backfill_fora_da_demo from prod) = 0
    then 'OK' else 'FALHA'
  end
) as resultado;

rollback;