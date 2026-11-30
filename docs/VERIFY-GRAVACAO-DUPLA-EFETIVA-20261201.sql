-- VERIFY — acesso EFETIVO das chaves legadas para TODOS os usuarios (01/12/2026)
-- Somente leitura.
--
-- Por que este arquivo existe:
--   O VERIFY anterior exigia uma linha em user_permission_overrides para cada
--   chave legada. Isso esta errado: public.user_can() resolve nesta ordem
--      1) superadmin  -> true
--      2) role_permissions do vinculo ativo (perfil Administrador/Advogado/...)
--      3) user_permission_overrides (allow/deny)
--      4) default do perfil
--   Logo, um superadmin ou um Administrador pode ter p2 marcado e NAO ter
--   nenhum override — o acesso vem do perfil. Nao e falha, e o desenho.
--
-- Este arquivo mede o que realmente importa: para cada chave legada marcada,
-- o usuario TEM o acesso CRUD equivalente? (superadmin OU perfil OU override)

-- 1) Quadro por usuario/chave legada: de onde vem o acesso CRUD equivalente
with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
pares as (
  select dp.id as dp_id, dp.user_id, dp.permission_key as legado, a.new_slug
  from public.demo_permissions dp
  join public.permission_aliases a on a.legacy_slug = dp.permission_key
)
select
  u.name,
  p.legado,
  p.new_slug,
  coalesce(u.is_superadmin,false) as via_superadmin,
  exists (
    select 1 from public.user_organizations uo
      join public.role_permissions rp on rp.role_id = uo.role_id
      join public.permissions perm on perm.id = rp.permission_id
     where uo.user_id = p.user_id
       and uo.organization_id = (select id from demo)
       and uo.is_active
       and perm.slug = p.new_slug
  ) as via_perfil,
  exists (
    select 1 from public.user_permission_overrides o
     where o.user_id = p.user_id
       and o.organization_id = (select id from demo)
       and o.permission_slug = p.new_slug
       and o.allow
       and (o.expires_at is null or o.expires_at > now())
  ) as via_override,
  exists (
    select 1 from public.user_permission_overrides o
     where o.user_id = p.user_id
       and o.organization_id = (select id from demo)
       and o.permission_slug = p.new_slug
       and not o.allow
       and (o.expires_at is null or o.expires_at > now())
  ) as deny_explicito
from pares p
join public.users u on u.id = p.user_id
order by u.name, p.legado, p.new_slug;

-- 2) Somente as LACUNAS REAIS: chave legada marcada, nenhuma fonte de acesso,
--    sem deny explicito. Se voltar vazio, nada a corrigir.
with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
pares as (
  select dp.user_id, dp.permission_key as legado, a.new_slug
  from public.demo_permissions dp
  join public.permission_aliases a on a.legacy_slug = dp.permission_key
)
select u.name, u.email, p.legado, p.new_slug
from pares p
join public.users u on u.id = p.user_id
where not coalesce(u.is_superadmin,false)
  and not exists (
    select 1 from public.user_organizations uo
      join public.role_permissions rp on rp.role_id = uo.role_id
      join public.permissions perm on perm.id = rp.permission_id
     where uo.user_id = p.user_id
       and uo.organization_id = (select id from demo)
       and uo.is_active
       and perm.slug = p.new_slug
  )
  and not exists (
    select 1 from public.user_permission_overrides o
     where o.user_id = p.user_id
       and o.organization_id = (select id from demo)
       and o.permission_slug = p.new_slug
       and o.allow
       and (o.expires_at is null or o.expires_at > now())
  )
order by u.name, p.legado, p.new_slug;

-- 3) Situacao final: OK se nao houver lacuna real (consulta 2 vazia)
with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
pares as (
  select dp.user_id, dp.permission_key as legado, a.new_slug
  from public.demo_permissions dp
  join public.permission_aliases a on a.legacy_slug = dp.permission_key
),
lacunas as (
  select p.user_id, p.legado, p.new_slug
  from pares p
  join public.users u on u.id = p.user_id
  where not coalesce(u.is_superadmin,false)
    and not exists (
      select 1 from public.user_organizations uo
        join public.role_permissions rp on rp.role_id = uo.role_id
        join public.permissions perm on perm.id = rp.permission_id
       where uo.user_id = p.user_id
         and uo.organization_id = (select id from demo)
         and uo.is_active
         and perm.slug = p.new_slug
    )
    and not exists (
      select 1 from public.user_permission_overrides o
       where o.user_id = p.user_id
         and o.organization_id = (select id from demo)
         and o.permission_slug = p.new_slug
         and o.allow
         and (o.expires_at is null or o.expires_at > now())
    )
)
select case when not exists (select 1 from lacunas) then 'OK' else 'FALHA' end as situacao,
       (select count(*) from lacunas) as lacunas;
