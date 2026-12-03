-- VERIFY — FASE 3D / LOTE 3: alinhamento de granularidade (SOMENTE LEITURA)
-- Data: 03/12/2026 (remontado após reauditoria de chaves faltantes)
-- Rode DEPOIS do FORWARD-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql.
--
-- Prova:
--   1. CATALOGO: as 15 chaves novas existem em public.permissions.
--   2. GRANTS: quantos perfis, por ambiente, receberam cada chave.
--   3. PARIDADE: toda perfil que tem a chave de referencia tambem tem a nova
--      chave (paridade_pendente deve ser []).
--   4. PERFIS: matriz por perfil/ambiente das chaves novas.
--
-- Somente leitura: begin ... rollback, uma linha JSONB em "verify".

begin;

with
novas(slug) as (
  values
    ('audit.delete'),
    ('tasks.read'),
    ('tasks.create'),
    ('tasks.update'),
    ('tasks.delete'),
    ('products.delete'),
    ('diseases.read'),
    ('diseases.create'),
    ('diseases.update'),
    ('diseases.delete'),
    ('indicators.create'),
    ('indicators.update'),
    ('indicators.delete'),
    ('doc_templates.delete'),
    ('prazos.delete')
),
catalogo as (
  select n.slug,
         exists(select 1 from public.permissions p where p.slug = n.slug) as existe
    from novas n
),
grant_counts as (
  select p.slug, r.environment, count(*) as perfis
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
    join public.roles r on r.id = rp.role_id
   where p.slug in (select slug from novas)
   group by p.slug, r.environment
),
paridade(reference_slug, new_slug) as (
  values
    ('audit.read',      'audit.delete'),
    ('dashboard.read',  'tasks.read'),
    ('dashboard.read',  'tasks.create'),
    ('dashboard.read',  'tasks.update'),
    ('dashboard.read',  'tasks.delete'),
    ('products.update', 'products.delete'),
    ('products.read',   'diseases.read'),
    ('products.create', 'diseases.create'),
    ('products.update', 'diseases.update'),
    ('products.update', 'diseases.delete'),
    ('indicators.read', 'indicators.create'),
    ('indicators.read', 'indicators.update'),
    ('indicators.read', 'indicators.delete'),
    ('documents.delete','doc_templates.delete'),
    ('prazos.update',   'prazos.delete')
),
paridade_pendente as (
  select r.environment, r.name as perfil, pp.reference_slug, pp.new_slug
    from paridade pp
    join public.permissions pref on pref.slug = pp.reference_slug
    join public.role_permissions rp on rp.permission_id = pref.id
    join public.roles r on r.id = rp.role_id
   where not exists (
     select 1
       from public.role_permissions rp2
       join public.permissions p2 on p2.id = rp2.permission_id
      where rp2.role_id = rp.role_id
        and p2.slug = pp.new_slug
   )
),
perfis as (
  select r.environment,
         r.name as perfil,
         count(*) filter (where p.slug = 'audit.delete')        as audit_delete,
         count(*) filter (where p.slug = 'tasks.read')          as tasks_read,
         count(*) filter (where p.slug = 'tasks.create')        as tasks_create,
         count(*) filter (where p.slug = 'tasks.update')        as tasks_update,
         count(*) filter (where p.slug = 'tasks.delete')        as tasks_delete,
         count(*) filter (where p.slug = 'products.delete')     as products_delete,
         count(*) filter (where p.slug = 'diseases.read')       as diseases_read,
         count(*) filter (where p.slug = 'diseases.create')     as diseases_create,
         count(*) filter (where p.slug = 'diseases.update')     as diseases_update,
         count(*) filter (where p.slug = 'diseases.delete')     as diseases_delete,
         count(*) filter (where p.slug = 'indicators.create')   as indicators_create,
         count(*) filter (where p.slug = 'indicators.update')   as indicators_update,
         count(*) filter (where p.slug = 'indicators.delete')   as indicators_delete,
         count(*) filter (where p.slug = 'doc_templates.delete') as doc_templates_delete,
         count(*) filter (where p.slug = 'prazos.delete')       as prazos_delete
    from public.roles r
    left join public.role_permissions rp on rp.role_id = r.id
    left join public.permissions p on p.id = rp.permission_id
   group by r.environment, r.name
)
select jsonb_build_object(
  'catalogo', (
    select coalesce(jsonb_agg(to_jsonb(c) order by c.slug), '[]'::jsonb)
      from catalogo c
  ),
  'grants', (
    select coalesce(jsonb_agg(to_jsonb(g) order by g.slug, g.environment), '[]'::jsonb)
      from grant_counts g
  ),
  'paridade_pendente', (
    select coalesce(jsonb_agg(to_jsonb(p) order by p.environment, p.perfil, p.new_slug), '[]'::jsonb)
      from paridade_pendente p
  ),
  'perfis', (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.environment, x.perfil), '[]'::jsonb)
      from perfis x
  )
) as verify;

rollback;
