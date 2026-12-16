-- ============================================================================
-- COFRE — CATÁLOGO GLOBAL: ROLLBACK.
-- Restaura environment/organization_id originais dos slugs vault.* a partir
-- de public._cofre_catalogo_backup_20261216. Não mexe em concessão nenhuma.
-- ============================================================================
begin;

update public.permissions p
   set environment = b.environment,
       organization_id = b.organization_id
  from public._cofre_catalogo_backup_20261216 b
 where b.slug = p.slug;

commit;

-- Depois: rode o VERIFY e confira a origem de volta.
