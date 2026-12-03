-- DIAGNÓSTICO — Consolidação Segurança/RLS Produção (Fase D/E) — 03/12/2026
-- Somente leitura. Execute CADA BLOCO separadamente no SQL Editor (o editor pode mostrar só o último resultado).

-- BLOCO 1: Inventário geral de tabelas public + RLS + coluna environment/organization_id
select
  c.relname as tabela,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced,
  exists (
    select 1 from information_schema.columns ic
    where ic.table_schema='public' and ic.table_name=c.relname and ic.column_name='environment'
  ) as tem_environment,
  exists (
    select 1 from information_schema.columns ic
    where ic.table_schema='public' and ic.table_name=c.relname and ic.column_name='organization_id'
  ) as tem_organization_id,
  (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname) as policies_total,
  (select count(*) from pg_policies p
    where p.schemaname='public' and p.tablename=c.relname
      and p.policyname like 'L3 prod %') as policies_l3_prod,
  (select count(*) from pg_policies p
    where p.schemaname='public' and p.tablename=c.relname
      and p.permissive='RESTRICTIVE') as policies_restrictive
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind in ('r','p')
order by
  (case when c.relrowsecurity then 0 else 1 end),
  policies_l3_prod asc,
  c.relname;

-- BLOCO 2: Tabelas com environment mas SEM policy L3 prod (candidatas a gap)
select
  c.relname as tabela,
  c.relrowsecurity as rls_enabled,
  (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname) as policies_total,
  (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname and p.permissive='RESTRICTIVE') as restrictive_total
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind in ('r','p')
  and exists (
    select 1 from information_schema.columns ic
    where ic.table_schema='public' and ic.table_name=c.relname and ic.column_name='environment'
  )
  and not exists (
    select 1 from pg_policies p
    where p.schemaname='public' and p.tablename=c.relname and p.policyname like 'L3 prod %'
  )
order by c.relname;

-- BLOCO 3: Policies de tabelas sensíveis/RBAC/auth (detalhe)
select tablename, policyname, permissive, cmd, roles, qual, with_check
from pg_policies
where schemaname='public'
  and tablename in (
    'notifications','break_glass_audits','lgpd_consents',
    'login_attempts','trusted_devices','user_sessions',
    'permissions','role_permissions','roles','user_roles',
    'user_organizations','users',
    'client_onboarding_tokens','indicator_tokens',
    'legal_contracts','legal_contract_workflow',
    'organizations','system_settings','audit_logs'
  )
order by tablename, permissive, cmd, policyname;

-- BLOCO 4: Grants perigosos em tabelas public (anon/authenticated) - visão rápida
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema='public'
  and grantee in ('anon','authenticated')
  and table_name in (
    'break_glass_audits','login_attempts','trusted_devices','user_sessions',
    'notifications','organizations','users','user_organizations',
    'permissions','role_permissions','roles','user_roles',
    'audit_logs','system_settings'
  )
order by table_name, grantee, privilege_type;

-- BLOCO 5: RLS desabilitada em tabelas com environment (alerta)
select c.relname as tabela, c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r'
  and c.relrowsecurity = false
  and exists (
    select 1 from information_schema.columns ic
    where ic.table_schema='public' and ic.table_name=c.relname and ic.column_name='environment'
  )
order by c.relname;