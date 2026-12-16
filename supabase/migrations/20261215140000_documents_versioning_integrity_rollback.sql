-- =============================================================================
-- Rollback - Etapa 1.2 (integridade do versionamento)
-- =============================================================================

begin;

alter table if exists public.document_template_versions
  drop constraint if exists dtv_published_requires_hash;

drop index if exists public.uq_dtv_one_published;

commit;
