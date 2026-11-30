-- VERIFY — Item 4 / Fase C: gestao de membros
-- Somente leitura. Termina em rollback.

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- 1. RPCs criadas
select p.proname as funcao,
       pg_get_function_identity_arguments(p.oid) as argumentos
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in (
     'app_org_members',
     'app_org_invite_member',
     'app_org_update_member_role',
     'app_org_remove_member'
   )
 order by p.proname;

-- 2. Permissoes de execucao
select p.proname as funcao,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_pode_executar,
       has_function_privilege('anon', p.oid, 'execute') as anon_pode_executar
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in (
     'app_org_members',
     'app_org_invite_member',
     'app_org_update_member_role',
     'app_org_remove_member'
   )
 order by p.proname;

-- 3. RLS e policies de user_organizations (nao podem ter sido afetadas)
select relrowsecurity as rls_ativa,
       (select count(*) from pg_policy
         where polrelid = 'public.user_organizations'::regclass) as policies
  from pg_class
 where oid = 'public.user_organizations'::regclass;

-- 4. Vinculos atuais (medicao, nao altera nada)
select organization_id,
       count(*) as vinculos,
       count(*) filter (where is_active) as ativos,
       count(*) filter (where is_active and role_key = 'admin') as admins
  from public.user_organizations
 group by organization_id
 order by organization_id;

-- 5. Situacao consolidada
with funcs as (
  select count(*) as n
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'app_org_members',
       'app_org_invite_member',
       'app_org_update_member_role',
       'app_org_remove_member'
     )
)
select case when n = 4 then 'OK' else 'FALHA' end as situacao
  from funcs;

rollback;
