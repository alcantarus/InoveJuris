-- VERIFY somente leitura Passo 9 gestao de membros + unificado + demo.
-- Saida unica JSONB. Termina em rollback. Nao altera nada.
-- Verifica app_unified_link_member + app_unified_set_member_profile + app_unified_set_access;
-- app_org_* so se FORWARD-MEMBERSHIP-GESTAO tiver sido aplicado; nao substitui unificado.

begin;

with funcs as (
  select
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_unified_link_member') as app_unified_link_member,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_unified_set_member_profile') as app_unified_set_member_profile,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_unified_set_access') as app_unified_set_access,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_unified_replace_access') as app_unified_replace_access,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_my_permissions') as app_my_permissions,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_org_members') as app_org_members,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_org_invite_member') as app_org_invite_member,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_org_update_member_role') as app_org_update_member_role,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='app_org_remove_member') as app_org_remove_member
),
rls as (
  select coalesce((select relrowsecurity from pg_class where oid='public.user_organizations'::regclass),false) as rls_on
),
pols as (
  select count(*) as total,
         count(*) filter (where polname='members leem seus vinculos') as members_leem,
         count(*) filter (where polname='admins inserem vinculos') as admins_inserem,
         count(*) filter (where polname='admins alteram vinculos') as admins_alteram,
         count(*) filter (where polname='admins removem vinculos') as admins_removem,
         count(*) filter (where polname='D demo membros select') as d_sel,
         count(*) filter (where polname='D demo membros insert') as d_ins,
         count(*) filter (where polname='D demo membros update') as d_upd,
         count(*) filter (where polname='D demo membros delete') as d_del,
         count(*) filter (where not polpermissive) as restritivas
    from pg_policy
   where polrelid='public.user_organizations'::regclass
),
uo as (
  select count(*) as total,
         count(*) filter (where is_active=true) as ativos,
         count(*) filter (where is_active=false or is_active is null) as inativos,
         count(*) filter (where role_id is null) as role_id_null,
         count(*) filter (where role_key is null) as role_key_null,
         count(*) filter (where role_key is not null and role_key not in ('admin','lawyer','assistant','viewer')) as role_key_invalido
    from public.user_organizations
),
por_org as (
  select coalesce(jsonb_agg(jsonb_build_object(
           'organization_id', organization_id,
           'vinculos', vinculos, 'ativos', ativos, 'admins', admins
         ) order by organization_id), '[]'::jsonb) as lista
    from (
      select organization_id, count(*) as vinculos,
             count(*) filter (where is_active) as ativos,
             count(*) filter (where is_active and role_key='admin') as admins
        from public.user_organizations group by organization_id
    ) s
),
org_inv as (
  select count(*) as n from public.user_organizations uo
   where not exists (select 1 from public.organizations o where o.id=uo.organization_id)
),
user_inv as (
  select count(*) as n from public.user_organizations uo
   where not exists (select 1 from public.users u where u.id=uo.user_id)
)
select jsonb_build_object(
  'database', current_database(),
  'rls_ativa', (select rls_on from rls),
  'app_unified_link_member', (select app_unified_link_member from funcs),
  'app_unified_set_member_profile', (select app_unified_set_member_profile from funcs),
  'app_unified_set_access', (select app_unified_set_access from funcs),
  'app_unified_replace_access', (select app_unified_replace_access from funcs),
  'app_my_permissions', (select app_my_permissions from funcs),
  'app_org_members', (select app_org_members from funcs),
  'app_org_invite_member', (select app_org_invite_member from funcs),
  'app_org_update_member_role', (select app_org_update_member_role from funcs),
  'app_org_remove_member', (select app_org_remove_member from funcs),
  'app_org_total', (select app_org_members::int + app_org_invite_member::int + app_org_update_member_role::int + app_org_remove_member::int from funcs),
  'policies_total', (select total from pols),
  'members_leem', (select members_leem from pols)=1,
  'admins_inserem', (select admins_inserem from pols)=1,
  'admins_alteram', (select admins_alteram from pols)=1,
  'admins_removem', (select admins_removem from pols)=1,
  'D_demo_membros_select', (select d_sel from pols)=1,
  'D_demo_membros_insert', (select d_ins from pols)=1,
  'D_demo_membros_update', (select d_upd from pols)=1,
  'D_demo_membros_delete', (select d_del from pols)=1,
  'D_demo_membros_restritivas', (select restritivas from pols),
  'uo_total', (select total from uo),
  'uo_ativos', (select ativos from uo),
  'uo_inativos', (select inativos from uo),
  'uo_role_id_null', (select role_id_null from uo),
  'uo_role_key_null', (select role_key_null from uo),
  'uo_role_key_invalido', (select role_key_invalido from uo),
  'por_organizacao', (select lista from por_org),
  'membership_org_invalida', (select n from org_inv),
  'membership_user_invalido', (select n from user_inv),
  'situacao',
  case when
    (select rls_on from rls)
    and (select app_unified_link_member from funcs)
    and (select app_unified_set_member_profile from funcs)
    and (select app_unified_set_access from funcs)
    and (select members_leem from pols)=1
    and (select admins_inserem from pols)=1
    and (select admins_alteram from pols)=1
    and (select admins_removem from pols)=1
    and (select d_sel from pols)=1
    and (select d_ins from pols)=1
    and (select d_upd from pols)=1
    and (select d_del from pols)=1
    and (select total from pols) >= 8
    and (select role_id_null from uo)=0
    and (select n from org_inv)=0
    and (select n from user_inv)=0
  then 'OK' else 'FALHA' end
) as resultado;

rollback;