-- DIAGNOSTICO — FASE 3: quem diverge na homologacao (somente leitura) — 01/12/2026
-- Lista os membros ativos da demo e, para cada um, compara:
--   desejado = aliases CRUD das chaves pN concedidas em demo_permissions
--   efetivo  = user_permissions_for(usuario, demo)
-- Mostra faltando/sobrando para nao precisar comparar arrays na mao.
--
-- Divergentes aparecem primeiro (confere = false).
-- Se os divergentes forem superadmins, e esperado: user_permissions_for
-- devolve todas as permissoes para superadmin, e a RLS tambem os libera
-- antes de checar chave (_rls_is_superadmin). O gate deve exclui-los.

with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
membros as (
  select distinct
         u.id,
         u.name,
         u.email,
         coalesce(u.is_superadmin, false) as is_superadmin
    from public.users u
    join public.user_organizations uo
      on uo.user_id = u.id
     and uo.organization_id = (select id from demo)
     and uo.is_active
),
dados as (
  select
    m.id,
    m.name,
    m.email,
    m.is_superadmin,
    (select r.name
       from public.user_organizations uo
       left join public.roles r on r.id = uo.role_id
      where uo.user_id = m.id
        and uo.organization_id = (select id from demo)
        and uo.is_active
      order by uo.id desc
      limit 1) as perfil,
    (select uo.role_key
       from public.user_organizations uo
      where uo.user_id = m.id
        and uo.organization_id = (select id from demo)
        and uo.is_active
      order by uo.id desc
      limit 1) as cargo,
    coalesce((
      select array_agg(distinct a.new_slug order by a.new_slug)
        from public.demo_permissions dp
        join public.permission_aliases a on a.legacy_slug = dp.permission_key
       where dp.user_id = m.id
         and dp.organization_id = (select id from demo)
    ), '{}'::text[]) as desejado,
    public.user_permissions_for(m.id, (select id from demo)) as efetivo
  from membros m
)
select
  name,
  email,
  is_superadmin,
  perfil,
  cargo,
  desejado,
  efetivo,
  array(
    select x from unnest(desejado) x
    except
    select y from unnest(efetivo) y
  ) as faltando,
  array(
    select y from unnest(efetivo) y
    except
    select x from unnest(desejado) x
  ) as sobrando,
  (desejado is not distinct from efetivo) as confere
from dados
order by (desejado is not distinct from efetivo), name;
