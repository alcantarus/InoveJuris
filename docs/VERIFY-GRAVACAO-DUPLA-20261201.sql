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

-- 6) Situacao: cada usuario com chave legada tem override CRUD correspondente?
--    (Usuarios sem chave legada nao entram na conta — o CRUD pode vir do assistente.)
with consistencia as (
  select m.user_id, m.legado,
         count(a.new_slug) as esperadas,
         count(ov.permission_slug) filter (where ov.allow) as gravadas
  from public.demo_permissions m
  left join public.permission_aliases a on a.legacy_slug=m.permission_key
  left join public.user_permission_overrides ov
         on ov.permission_slug=a.new_slug and ov.user_id=m.user_id and ov.allow
  group by m.user_id, m.legado
)
select case
  when not exists (select 1 from consistencia where esperadas > 0 and gravadas = 0)
  then 'OK' else 'FALHA'
end as situacao;
