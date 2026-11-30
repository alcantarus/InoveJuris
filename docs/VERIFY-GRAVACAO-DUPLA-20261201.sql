-- VERIFY — gravacao dupla (CRUD + 12 chaves) apos "Salvar acesso" (01/12/2026)
-- Somente leitura. Substitua 'julia' pelo nome do usuario testado, se diferente.

-- 1) Pessoa e sua empresa demo
select u.id, u.name, u.email
from public.users u
where lower(u.name) like '%julia%';

-- 2) Lado CRUD: overrides gravados na empresa demo
select
  u.name, o.name as empresa, ov.permission_slug, ov.allow, ov.reason, ov.created_at
from public.user_permission_overrides ov
join public.users u on u.id=ov.user_id
join public.organizations o on o.id=ov.organization_id
where lower(u.name) like '%julia%'
order by ov.allow desc, ov.permission_slug;

-- 3) Lado legado: 12 chaves em demo_permissions
select
  u.name, dp.permission_key, dp.granted_at
from public.demo_permissions dp
join public.users u on u.id=dp.user_id
where lower(u.name) like '%julia%'
order by dp.permission_key;

-- 4) Equivalencia esperada: para cada chave legada marcada, as CRUD deveriam existir
with marcadas as (
  select dp.permission_key as legado
  from public.demo_permissions dp
  join public.users u on u.id=dp.user_id
  where lower(u.name) like '%julia%'
)
select m.legado,
       count(a.new_slug) as equivalencias_no_aliases,
       count(ov.permission_slug) filter (where ov.permission_slug is not null and ov.allow) as equivalencias_gravadas,
       string_agg(a.new_slug, ', ' order by a.new_slug) as chaves_crud
from marcadas m
left join public.permission_aliases a on a.legacy_slug=m.legado
left join public.user_permission_overrides ov
       on ov.permission_slug=a.new_slug
      and ov.user_id=(select id from public.users where lower(name) like '%julia%' limit 1)
      and ov.allow
group by m.legado
order by m.legado;

-- 5) Auditoria da operacao
select a.table_name, a.action, a.performed_at, a.organization_id, a.new_data
from public.audit_logs a
where a.action in ('access_overrides_saved','demo_permissions_changed')
  and a.performed_at > now() - interval '1 hour'
order by a.performed_at desc
limit 20;

-- 6) Situacao final: lado CRUD gravado?
select case
  when exists (
    select 1 from public.user_permission_overrides ov
    join public.users u on u.id=ov.user_id
    where lower(u.name) like '%julia%' and ov.allow
  )
  then 'OK' else 'FALHA'
end as situacao;
