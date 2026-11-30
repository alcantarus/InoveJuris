-- VERIFY — FASE 3 (somente leitura). 01/12/2026
-- Rode DEPOIS de HELPERS + BACKFILL + RLS-DEMO.
-- Gate final: situacao = OK.
--
-- SUPERADMIN: excluido da equivalencia de proposito.
--   public.user_permissions_for devolve TODAS as permissoes para superadmin,
--   e public._rls_demo_allowed tambem libera superadmin antes de checar chave
--   (_rls_is_superadmin). Portanto "efetivo == aliases das chaves pN" nao se
--   aplica a eles: a divergencia seria esperada e nao indica defeito.
--   A secao 3b mostra quantos foram excluidos (superadmins_excluidos).

-- 1) Helpers e grants
select
  to_regprocedure('public.user_can_for(bigint,uuid,text)') is not null as user_can_for,
  to_regprocedure('public.user_can_any_for(bigint,uuid,text[])') is not null as user_can_any_for,
  to_regprocedure('public.user_permissions_for(bigint,uuid)') is not null as user_permissions_for,
  to_regprocedure('public.user_alias_slugs(text)') is not null as user_alias_slugs,
  to_regprocedure('public.app_my_permissions(uuid)') is not null as app_my_permissions,
  to_regprocedure('public.app_unified_replace_access(uuid,bigint,uuid,text[])') is not null as replace_access,
  has_function_privilege('authenticated','public.app_my_permissions(uuid)','EXECUTE') as auth_le_my_permissions,
  has_function_privilege('authenticated','public.app_unified_replace_access(uuid,bigint,uuid,text[])','EXECUTE') as auth_grava_acesso,
  not has_function_privilege('authenticated','public.user_can_for(bigint,uuid,text)','EXECUTE') as cliente_nao_le_outros;

-- 2) Backups criados
select
  (select count(*) from public.backup_fase3_overrides_20261201) as overrides_backup,
  (select count(*) from public.backup_fase3_rls_20261201) as rls_backup,
  (select count(*) from public.user_permission_overrides where reason like 'backfill fase 3%') as overrides_backfill;

-- 3) Equivalencia na homologacao: efetivo == aliases das chaves concedidas
--    (superadmins ficam de fora; ver nota no topo)
with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
membros as (
  select distinct u.id, u.name
    from public.users u
    join public.user_organizations uo
      on uo.user_id = u.id and uo.organization_id = (select id from demo) and uo.is_active
   where not coalesce(u.is_superadmin, false)
),
comparado as (
  select
    m.name,
    coalesce((
      select array_agg(distinct a.new_slug order by a.new_slug)
        from public.demo_permissions dp
        join public.permission_aliases a on a.legacy_slug = dp.permission_key
       where dp.user_id = m.id and dp.organization_id = (select id from demo)
    ), '{}'::text[]) as desejado,
    public.user_permissions_for(m.id, (select id from demo)) as efetivo
  from membros m
)
select name, desejado, efetivo,
       (desejado is not distinct from efetivo) as confere
from comparado
order by name;

-- 3b) Quantos membros divergem (deve ser 0) e quantos superadmins foram
--     excluidos da comparacao (informativo)
with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
membros as (
  select distinct u.id
    from public.users u
    join public.user_organizations uo
      on uo.user_id = u.id and uo.organization_id = (select id from demo) and uo.is_active
   where not coalesce(u.is_superadmin, false)
),
comparado as (
  select m.id,
    coalesce((
      select array_agg(distinct a.new_slug order by a.new_slug)
        from public.demo_permissions dp
        join public.permission_aliases a on a.legacy_slug = dp.permission_key
       where dp.user_id = m.id and dp.organization_id = (select id from demo)
    ), '{}'::text[]) as desejado,
    public.user_permissions_for(m.id, (select id from demo)) as efetivo
  from membros m
)
select count(*) filter (where desejado is distinct from efetivo) as membros_divergentes,
       count(*) as membros_demo,
       (select count(distinct u.id)
          from public.users u
          join public.user_organizations uo
            on uo.user_id = u.id
           and uo.organization_id = (select id from demo)
           and uo.is_active
         where coalesce(u.is_superadmin, false)) as superadmins_excluidos
from comparado;

-- 4) Policies intactas: continuam chamando o helper (nenhuma foi reescrita)
select count(*) as policies_com_helper
from pg_policy p
where pg_get_expr(p.polqual, p.polrelid) like '%_rls_demo_allowed%'
   or pg_get_expr(p.polwithcheck, p.polrelid) like '%_rls_demo_allowed%';

-- 5) Producao intacta: nenhum override de backfill fora da demo
select count(*) as backfill_fora_da_demo
from public.user_permission_overrides o
join public.organizations org on org.id = o.organization_id
where o.reason like 'backfill fase 3%' and not org.is_demo;

-- 6) Helper realmente CRUD (fonte contem permission_aliases)
select pg_get_functiondef('public._rls_demo_allowed(text)'::regprocedure)
       like '%permission_aliases%' as helper_usa_crud;

-- 7) Flags continuam existindo (nao foram removidas)
select count(*) as colunas_canaccess
from information_schema.columns
where table_schema='public' and table_name='users' and column_name like 'canAccess%';

-- 8) Gate final
with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
comparado as (
  select m.id,
    coalesce((
      select array_agg(distinct a.new_slug order by a.new_slug)
        from public.demo_permissions dp
        join public.permission_aliases a on a.legacy_slug = dp.permission_key
       where dp.user_id = m.id and dp.organization_id = (select id from demo)
    ), '{}'::text[]) as desejado,
    public.user_permissions_for(m.id, (select id from demo)) as efetivo
  from (
    select distinct u.id
      from public.users u
      join public.user_organizations uo
        on uo.user_id = u.id and uo.organization_id = (select id from demo) and uo.is_active
     where not coalesce(u.is_superadmin, false)
  ) m
),
numeros as (
  select
    (select count(*) from comparado where desejado is distinct from efetivo) as divergentes,
    (select count(*) from public.backup_fase3_rls_20261201) as rls_backup,
    (select count(*) from public.backup_fase3_overrides_20261201) as ovr_backup
)
select case
  when to_regprocedure('public.user_can_for(bigint,uuid,text)') is not null
   and to_regprocedure('public.user_permissions_for(bigint,uuid)') is not null
   and to_regprocedure('public.app_my_permissions(uuid)') is not null
   and to_regprocedure('public.app_unified_replace_access(uuid,bigint,uuid,text[])') is not null
   and divergentes = 0
   and rls_backup >= 1
   -- Pode ser 0: a demo pode nao ter nenhum override antes do backfill
   -- (era o caso: a demo usava demo_permissions). A tabela existir e o que
   -- importa para o rollback, e isso a consulta 2 ja confirma.
   and ovr_backup >= 0
   and (select pg_get_functiondef('public._rls_demo_allowed(text)'::regprocedure)
               like '%permission_aliases%')
   and not exists (
     select 1 from public.user_permission_overrides o
     join public.organizations org on org.id = o.organization_id
     where o.reason like 'backfill fase 3%' and not org.is_demo
   )
  then 'OK' else 'FALHA'
end as situacao
from numeros;
