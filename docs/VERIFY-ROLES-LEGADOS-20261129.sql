-- VERIFY somente leitura: medir vinculos legados ANTES de qualquer backfill role_key.
-- Nao executa UPDATE/DELETE. Termina em rollback. Saida unica JSONB.
-- Cobre role_key/is_active/invited_by/is_default, role_id->role_key, nulos, invalidos,
-- usuarios ativos sem membership, org invalida, organizacoes reais e user_sessions.

begin;

with
uo as (
  select uo.*,
         o.id as org_exists,
         u.id as user_exists,
         u.is_superadmin as user_is_superadmin
    from public.user_organizations uo
    left join public.organizations o on o.id = uo.organization_id
    left join public.users u on u.id = uo.user_id
),
orgs as (
  select count(*) as total,
         count(*) filter (where is_demo=true) as demo,
         count(*) filter (where is_demo=false or is_demo is null) as producao
    from public.organizations
),
uo_cols as (
  select count(*) filter (where column_name in ('role_key','is_active','invited_by','is_default','role_id','organization_id','user_id')) as n
    from information_schema.columns
   where table_schema='public' and table_name='user_organizations'
),
role_map as (
  select coalesce(jsonb_agg(jsonb_build_object('role_id', role_id, 'role_key', role_key, 'n', n) order by role_id nulls last), '[]'::jsonb) as map
    from (
      select role_id, role_key, count(*) as n
        from public.user_organizations
       group by role_id, role_key
    ) s
),
role_dist as (
  select coalesce(jsonb_agg(jsonb_build_object('role_key', role_key, 'n', n) order by role_key nulls last), '[]'::jsonb) as d
    from (
      select role_key, count(*) as n from public.user_organizations group by role_key
    ) s
),
ativos_sem_membership as (
  select coalesce(jsonb_agg(jsonb_build_object('user_id', id, 'email', email, 'is_superadmin', is_superadmin) order by id), '[]'::jsonb) as lista
    from public.users u
   where (u.expiration_date is null or u.expiration_date >= current_date)
     and not exists (
       select 1 from public.user_organizations uo
        where uo.user_id = u.id and uo.is_active = true
     )
),
org_invalida as (
  select coalesce(jsonb_agg(jsonb_build_object('user_organizations_id', uo.id, 'user_id', uo.user_id, 'organization_id', uo.organization_id)), '[]'::jsonb) as lista
    from public.user_organizations uo
   where not exists (select 1 from public.organizations o where o.id = uo.organization_id)
),
organizacoes as (
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'name', name, 'is_demo', is_demo,
           'slug', slug, 'documento', documento, 'cidade', cidade, 'uf', uf
         ) order by is_demo desc nulls last, name), '[]'::jsonb) as lista
    from public.organizations
)
select jsonb_build_object(
  'database', current_database(),
  'ambiente_declarado', 'production + test (unico banco; environment em tabelas de dominio)',
  'medido_em', now(),
  -- estrutura
  'user_organizations_cols_ok', (select n from uo_cols) >= 7,
  'user_organizations_total', (select count(*) from public.user_organizations),
  'organizacoes_total', (select total from orgs),
  'organizacoes_demo', (select demo from orgs),
  'organizacoes_producao', (select producao from orgs),
  'user_sessions_organization_id_ok',
    exists(select 1 from information_schema.columns where table_schema='public' and table_name='user_sessions' and column_name='organization_id'),
  -- membership
  'is_active_true', (select count(*) from public.user_organizations where is_active=true),
  'is_active_false', (select count(*) from public.user_organizations where is_active=false or is_active is null),
  'role_id_null', (select count(*) from public.user_organizations where role_id is null),
  'role_key_null', (select count(*) from public.user_organizations where role_key is null),
  'role_key_invalido', (select count(*) from public.user_organizations where role_key is not null and role_key not in ('admin','lawyer','assistant','viewer')),
  'role_key_distribuicao', (select d from role_dist),
  'role_id_para_role_key', (select map from role_map),
  -- pendencias reais
  'usuarios_ativos_sem_membership', (select count(*) from public.users u where (u.expiration_date is null or u.expiration_date >= current_date) and not exists (select 1 from public.user_organizations uo where uo.user_id=u.id and uo.is_active=true)),
  'usuarios_ativos_sem_membership_lista', (select lista from ativos_sem_membership),
  'membership_org_invalida', (select count(*) from public.user_organizations uo where not exists (select 1 from public.organizations o where o.id=uo.organization_id)),
  'membership_org_invalida_lista', (select lista from org_invalida),
  'membership_user_invalido', (select count(*) from public.user_organizations uo where not exists (select 1 from public.users u where u.id=uo.user_id)),
  -- catalogo organizacoes
  'organizacoes', (select lista from organizacoes),
  -- recomendacao
  'pode_backfill_role_key',
    (select count(*) from public.user_organizations where role_key is null) > 0
    and (select count(*) from public.user_organizations where role_key is not null and role_key not in ('admin','lawyer','assistant','viewer')) = 0,
  'observacao', 'role_key null = legado; tratado como viewer ate decisao de backfill. NAO backfill automatico. Decidir mapeamento role_id->role_key com usuario.'
) as resultado;

rollback;