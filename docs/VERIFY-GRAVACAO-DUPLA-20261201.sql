-- VERIFY — gravacao dupla (CRUD + 12 chaves) para TODOS os usuarios (01/12/2026)
-- Somente leitura. Nenhum nome de usuario e assumido.

-- 1) Usuarios e suas empresas ativas (fonte de verdade)
select u.id, u.name, u.email,
       count(uo.id) filter (where uo.is_active and not o.is_demo) as vinculos_producao,
       count(uo.id) filter (where uo.is_active and o.is_demo) as vinculos_demo
from public.users u
left join public.user_organizations uo on uo.user_id=u.id
left join public.organizations o on o.id=uo.organization_id
group by u.id, u.name, u.email
order by u.name;

-- 2) Lado CRUD: overrides por usuario/empresa
select u.name, o.name as empresa, o.is_demo,
       ov.permission_slug, ov.allow, ov.reason, ov.created_at
from public.user_permission_overrides ov
join public.users u on u.id=ov.user_id
join public.organizations o on o.id=ov.organization_id
order by u.name, ov.allow desc, ov.permission_slug;

-- 3) Lado legado: 12 chaves por usuario
select u.name, dp.permission_key, dp.granted_at
from public.demo_permissions dp
join public.users u on u.id=dp.user_id
order by u.name, dp.permission_key;

-- 4) Equivalencia: para cada chave legada marcada, quantas CRUD correspondentes
--    existem no alias e quantas foram realmente gravadas como allow.
with marcadas as (
  select u.id as user_id, u.name, dp.permission_key as legado
  from public.demo_permissions dp
  join public.users u on u.id=dp.user_id
)
select m.name, m.legado,
       count(a.new_slug) as equivalencias_no_aliases,
       count(ov.permission_slug) filter (where ov.allow) as equivalencias_gravadas,
       string_agg(a.new_slug, ', ' order by a.new_slug) as chaves_crud
from marcadas m
left join public.permission_aliases a on a.legacy_slug=m.legado
left join public.user_permission_overrides ov
       on ov.permission_slug=a.new_slug
      and ov.user_id=m.user_id
      and ov.allow
group by m.name, m.legado
order by m.name, m.legado;

-- 5) Auditoria das gravacoes
select a.table_name, a.action, a.performed_at, a.organization_id, a.new_data
from public.audit_logs a
where a.action in ('access_overrides_saved','demo_permissions_changed','access_overrides_saved')
   or a.table_name in ('user_permission_overrides','demo_permissions')
order by a.performed_at desc
limit 30;

-- 6) Situacao: acesso EFETIVO ao CRUD equivalente de cada chave legada.
--    Mesma ordem de public.user_can(): superadmin -> perfil -> override.
--    Nao basta "ter override": Administrador/superadmin acessa pelo perfil,
--    e isso e o desenho correto (nao e falha).
--    Ver tambem VERIFY-GRAVACAO-DUPLA-EFETIVA-20261201.sql (quadro detalhado).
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
