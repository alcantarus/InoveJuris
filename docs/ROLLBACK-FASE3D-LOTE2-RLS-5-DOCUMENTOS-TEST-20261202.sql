-- ROLLBACK — Fase 3D Lote 2 RLS Onda 5 (Documentos/TEST) — 02/12/2026
-- Cobertura: document_templates, template_variables, client_documents (12 policies).
begin;
drop policy if exists "L2 test crud document_templates select" on public.document_templates;
drop policy if exists "L2 test crud document_templates insert" on public.document_templates;
drop policy if exists "L2 test crud document_templates update" on public.document_templates;
drop policy if exists "L2 test crud document_templates delete" on public.document_templates;
drop policy if exists "L2 test crud template_variables select" on public.template_variables;
drop policy if exists "L2 test crud template_variables insert" on public.template_variables;
drop policy if exists "L2 test crud template_variables update" on public.template_variables;
drop policy if exists "L2 test crud template_variables delete" on public.template_variables;
drop policy if exists "L2 test crud client_documents select" on public.client_documents;
drop policy if exists "L2 test crud client_documents insert" on public.client_documents;
drop policy if exists "L2 test crud client_documents update" on public.client_documents;
drop policy if exists "L2 test crud client_documents delete" on public.client_documents;
notify pgrst, 'reload schema';
commit;
