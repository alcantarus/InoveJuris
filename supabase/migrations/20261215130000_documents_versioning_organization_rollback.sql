-- =============================================================================
-- Rollback - Etapa 1.1 (organization_id no versionamento)
-- =============================================================================

begin;

alter table if exists public.template_variable_bindings drop column if exists organization_id;
alter table if exists public.document_template_versions drop column if exists organization_id;

commit;
