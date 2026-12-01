-- VERIFY — Correcao Fase 3 acesso demo (somente leitura). 01/12/2026
-- Saida unica JSONB. Termina em rollback.

begin;

with demo as (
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
alvos as (
  select u.id, u.email, u.name
    from public.users u
    join public.user_organizations uo on uo.user_id=u.id and uo.organization_id=(select id from demo) and uo.is_active
   where lower(u.email) in ('demo@demo.com','heitor@gmail.com','anderson123@gmail.com','marcos@gmail.com')
),
check_28 as (
  select u.email, u.name,
         public.user_permissions_for(u.id, (select id from demo)) as efetivo,
         (select slugs from expected_28) as esperado,
         (public.user_permissions_for(u.id, (select id from demo)) is not distinct from (select slugs from expected_28)) as confere
    from alvos u
   where lower(u.email) in ('demo@demo.com','heitor@gmail.com','anderson123@gmail.com')
),
check_marcos as (
  select u.email, u.name,
         public.user_permissions_for(u.id, (select id from demo)) as efetivo,
         (select slugs from expected_marcos) as esperado,
         (public.user_permissions_for(u.id, (select id from demo)) is not distinct from (select slugs from expected_marcos)) as confere
    from alvos u
   where lower(u.email) = 'marcos@gmail.com'
),
superadmins as (
  select u.email, u.name, coalesce(u.is_superadmin,false) as is_superadmin
    from public.users u
    join public.user_organizations uo on uo.user_id=u.id and uo.organization_id=(select id from demo) and uo.is_active
   where coalesce(u.is_superadmin,false)
),
bkp as (
  select
    to_regclass('public.backup_correcao_fase3_acesso_demo_20261201') is not null as existe,
    case when to_regclass('public.backup_correcao_fase3_acesso_demo_20261201') is not null
      then (select count(*) from public.backup_correcao_fase3_acesso_demo_20261201) else null end as linhas
)
select jsonb_build_object(
  'database', current_database(),
  'demo_org', (select id::text from demo),
  'backup_correcao_existe', (select existe from bkp),
  'backup_correcao_linhas', (select linhas from bkp),
  'alvos_28', coalesce((select jsonb_agg(jsonb_build_object('email',email,'name',name,'confere',confere,'efetivo_n',coalesce(array_length(efetivo,1),0)) order by email) from check_28), '[]'::jsonb),
  'marcos', coalesce((select jsonb_agg(jsonb_build_object('email',email,'name',name,'confere',confere,'efetivo_n',coalesce(array_length(efetivo,1),0)) order by email) from check_marcos), '[]'::jsonb),
  'superadmins_ativos_demo', coalesce((select jsonb_agg(jsonb_build_object('email',email,'name',name,'is_superadmin',is_superadmin) order by email) from superadmins), '[]'::jsonb),
  'situacao', case
    when (select bool_and(confere) from check_28)
     and (select bool_and(confere) from check_marcos)
     and (select existe from bkp)
    then 'OK' else 'FALHA'
  end
) as resultado;

rollback;