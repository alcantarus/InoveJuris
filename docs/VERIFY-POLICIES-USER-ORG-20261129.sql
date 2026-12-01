-- VERIFY (somente leitura) — diagnóstico consolidado de policies de user_organizations
-- Item 4 / Fase 1. Não altera nada. Termina em rollback.
-- Saída única com tudo; não depende de ver várias tabelas separadas.

begin;

with rls as (
  select relrowsecurity as rls_ativa,
         relforcerowsecurity as force_rls
    from pg_class
   where oid = 'public.user_organizations'::regclass
),
pols as (
  select polname as policy,
         polcmd::text as comando,
         polpermissive as permissiva,
         polroles::text as roles,
         pg_get_expr(polqual, polrelid) as using_expr,
         pg_get_expr(polwithcheck, polrelid) as with_check_expr
    from pg_policy
   where polrelid = 'public.user_organizations'::regclass
),
names as (
  select
    count(*) filter (where policy = 'members leem seus vinculos') as tem_members_leem,
    count(*) filter (where policy = 'admins inserem vinculos') as tem_admins_inserem,
    count(*) filter (where policy = 'admins alteram vinculos') as tem_admins_alteram,
    count(*) filter (where policy = 'admins removem vinculos') as tem_admins_removem,
    count(*) as total
  from pols
),
extras as (
  select jsonb_agg(policy order by policy) as extras
    from pols
   where policy not in (
     'members leem seus vinculos',
     'admins inserem vinculos',
     'admins alteram vinculos',
     'admins removem vinculos'
   )
),
lista as (
  select jsonb_agg(
           jsonb_build_object(
             'policy', policy,
             'comando', comando,
             'permissiva', permissiva,
             'roles', roles,
             'using_expr', using_expr,
             'with_check_expr', with_check_expr
           ) order by policy
         ) as policies
    from pols
)
select jsonb_build_object(
         'database', current_database(),
         'rls_ativa', coalesce((select rls_ativa from rls), false),
         'force_rls', coalesce((select force_rls from rls), false),
         'policies_encontradas', (select total from names),
         'policies_esperadas', 4,
         'tem_members_leem', (select tem_members_leem from names),
         'tem_admins_inserem', (select tem_admins_inserem from names),
         'tem_admins_alteram', (select tem_admins_alteram from names),
         'tem_admins_removem', (select tem_admins_removem from names),
         'policies_extras_alem_das_4_esperadas', coalesce((select extras from extras), '[]'::jsonb),
         'policies', coalesce((select policies from lista), '[]'::jsonb),
         'policies_ok',
         coalesce((select rls_ativa from rls), false)
           and (select total from names) = 4
           and (select tem_members_leem from names) = 1
           and (select tem_admins_inserem from names) = 1
           and (select tem_admins_alteram from names) = 1
           and (select tem_admins_removem from names) = 1
       ) as resultado;

rollback;