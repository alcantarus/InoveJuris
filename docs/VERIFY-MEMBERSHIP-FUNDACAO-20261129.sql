-- VERIFY — Item 4 / Fase 1: fundacao de membership
-- Somente leitura. Nao altera nada. Termina em rollback.
-- Item 4 / Fase 1. Data: 29/11/2026

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- 1. Catalogo de organizacoes (global, sem environment, por desenho)
select count(*) filter (where is_demo = true) as organizacoes_demo,
       count(*) as organizacoes_total
  from public.organizations;

-- 2. Colunas aditivas
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'user_organizations' and column_name in
         ('role_key','is_active','invited_by','is_default'))
        or (table_name = 'user_sessions' and column_name = 'organization_id'))
 order by table_name, column_name;

-- 3. Constraint de cargo
select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conname = 'ck_user_organizations_role_key_20261129';

-- 4. Indices
select indexname from pg_indexes
 where schemaname = 'public'
   and indexname in ('idx_user_organizations_user_id_20261129',
                     'idx_user_organizations_org_user_20261129')
 order by indexname;

-- 5. Helpers em schema privado
select n.nspname as schema, p.proname as funcao,
       pg_get_function_result(p.oid) as retorno
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private'
   and p.proname in ('user_org_ids','user_admin_org_ids')
 order by p.proname;

select has_schema_privilege('authenticated', 'private', 'usage') as authenticated_pode_usar_private,
       has_function_privilege('authenticated', 'private.user_org_ids()', 'execute') as pode_executar_user_org_ids,
       has_function_privilege('authenticated', 'private.user_admin_org_ids()', 'execute') as pode_executar_user_admin_org_ids;

-- 6. Policies da tabela de vinculos
select polname as policy, polcmd as comando,
       polroles::text as roles
  from pg_policy
 where polrelid = 'public.user_organizations'::regclass
 order by polname;

select relrowsecurity as rls_ativa from pg_class where oid = 'public.user_organizations'::regclass;

-- 7. RPCs de sessao
select p.proname as funcao, pg_get_function_identity_arguments(p.oid) as argumentos
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_my_organizations','app_switch_organization')
 order by p.proname;

select has_function_privilege('authenticated', 'public.app_my_organizations(uuid)', 'execute') as pode_listar,
       has_function_privilege('authenticated', 'public.app_switch_organization(uuid, uuid)', 'execute') as pode_trocar;

-- 8. Medicao legada: role_key nulo exige decisao de backfill (nao fazer UPDATE automatico)
select count(*) as vinculos_total,
       count(*) filter (where role_key is null) as role_key_nulo,
       count(*) filter (where is_active) as vinculos_ativos
  from public.user_organizations;

-- 9. Backup preservado
select count(*) as linhas_no_backup
  from public.backup_user_organizations_20261129;

-- 10. Situacao consolidada
with checks as (
  select
    (select count(*) from public.organizations where is_demo = true) = 1 as org_demo_ok,
    (select count(*) from information_schema.columns
      where table_schema='public' and table_name='user_organizations'
        and column_name in ('role_key','is_active','invited_by','is_default')) = 4 as colunas_uo_ok,
    (select count(*) from information_schema.columns
      where table_schema='public' and table_name='user_sessions'
        and column_name='organization_id') = 1 as coluna_sessao_ok,
    (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='private' and p.proname in ('user_org_ids','user_admin_org_ids')) = 2 as helpers_ok,
    (select count(*) from pg_policy where polrelid='public.user_organizations'::regclass) = 4 as policies_ok,
    (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in ('app_my_organizations','app_switch_organization')) = 2 as rpcs_ok
)
select case when org_demo_ok and colunas_uo_ok and coluna_sessao_ok
                 and helpers_ok and policies_ok and rpcs_ok
            then 'OK' else 'FALHA' end as situacao,
       org_demo_ok, colunas_uo_ok, coluna_sessao_ok,
       helpers_ok, policies_ok, rpcs_ok
  from checks;

rollback;
