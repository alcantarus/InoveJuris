-- VERIFY — Item 4 / Fase D: permissoes granulares da homologacao
-- Somente leitura. Termina em rollback.

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- 1. Tabela e colunas
select table_name, column_name, data_type
  from information_schema.columns
 where table_schema = 'public' and table_name = 'demo_permissions'
 order by ordinal_position;

-- 2. Constraint do catalogo e indice por usuario
select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conname = 'ck_demo_permission_key_20261129';

select indexname from pg_indexes
 where schemaname = 'public'
   and indexname in ('idx_demo_permissions_user_20261129',
                     'idx_demo_permissions_org_user_20261129')
 order by indexname;

-- 3. RLS e policy
select relrowsecurity as rls_ativa,
       (select count(*) from pg_policy
         where polrelid = 'public.demo_permissions'::regclass) as policies
  from pg_class
 where oid = 'public.demo_permissions'::regclass;

-- 4. Helper e RPCs
select n.nspname as schema, p.proname as funcao
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where (n.nspname = 'private' and p.proname = 'user_demo_permission')
    or (n.nspname = 'public' and p.proname in (
         'app_demo_targets','app_my_demo_permissions','app_set_demo_permissions'))
 order by n.nspname, p.proname;

select has_function_privilege('authenticated',
       'public.app_set_demo_permissions(uuid, bigint, text[])', 'execute') as pode_gravar,
       has_function_privilege('public',
       'private.user_demo_permission(text)', 'execute') as publico_pode_chamar_helper;

-- 5. Permissoes concedidas ate agora (medicao)
select organization_id,
       count(*) as permissoes_concedidas,
       count(distinct user_id) as usuarios_com_acesso
  from public.demo_permissions
 group by organization_id
 order by organization_id;

-- 6. Situacao consolidada
with checks as (
  select
    (select count(*) from information_schema.columns
      where table_schema='public' and table_name='demo_permissions') = 5 as tabela_ok,
    (select count(*) from pg_constraint
      where conname='ck_demo_permission_key_20261129') = 1 as constraint_ok,
    (select relrowsecurity from pg_class
      where oid='public.demo_permissions'::regclass) = true as rls_ok,
    (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where (n.nspname='private' and p.proname='user_demo_permission')
         or (n.nspname='public' and p.proname in
             ('app_demo_targets','app_my_demo_permissions','app_set_demo_permissions'))) = 4 as funcoes_ok
)
select case when tabela_ok and constraint_ok and rls_ok and funcoes_ok
            then 'OK' else 'FALHA' end as situacao,
       tabela_ok, constraint_ok, rls_ok, funcoes_ok
  from checks;

rollback;
