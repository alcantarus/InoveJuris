-- =============================================================================
-- Rollback - Etapa 1 do Motor de Documentos
-- =============================================================================
-- Remove apenas o que a migration 20261215120000 criou.
-- As tabelas legadas (document_templates / template_variables) NAO sao tocadas.
-- =============================================================================

begin;

drop table if exists public.template_variable_bindings;
drop table if exists public.document_template_versions;

commit;

-- Conferencia: estas tabelas devem continuar existindo e com os dados antigos.
-- select count(*) from public.document_templates;
-- select count(*) from public.template_variables;
