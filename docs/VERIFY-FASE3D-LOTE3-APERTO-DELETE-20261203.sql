-- VERIFY — FASE 3D / LOTE 3: aperto de deletes fora de Administrador (SOMENTE LEITURA)
-- Data: 03/12/2026
-- Rode DEPOIS do FORWARD-FASE3D-LOTE3-APERTO-DELETE-20261203.sql.
--
-- Esperado:
--   - delete_fora_admin = [] para os slugs do aperto.
--   - admin_deletes intactos.
--
-- Somente leitura: begin ... rollback, uma linha JSONB em "verify".

begin;

with alvo_slugs(slug) as (
  values ('indicators.delete'), ('prazos.delete'), ('tasks.delete')
),
delete_fora_admin as (
  select r.environment, r.name as perfil, p.slug
    from public.role_permissions rp
    join public.roles r on r.id = rp.role_id
    join public.permissions p on p.id = rp.permission_id
   where p.slug in (select slug from alvo_slugs)
     and r.name not like 'Administr%'
),
admin_deletes as (
  select r.environment, r.name as perfil, p.slug
    from public.role_permissions rp
    join public.roles r on r.id = rp.role_id
    join public.permissions p on p.id = rp.permission_id
   where p.slug in (select slug from alvo_slugs)
     and r.name like 'Administr%'
),
backup_rows as (
  select environment, role_name as perfil, slug
    from public.backup_fase3d_lote3_aperto_delete_20261203
)
select jsonb_build_object(
  'delete_fora_admin', (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.environment, x.perfil, x.slug), '[]'::jsonb)
      from delete_fora_admin x
  ),
  'admin_deletes', (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.environment, x.perfil, x.slug), '[]'::jsonb)
      from admin_deletes x
  ),
  'backup_rows', (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.environment, x.perfil, x.slug), '[]'::jsonb)
      from backup_rows x
  )
) as verify;

rollback;
