-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 5 (Documentos) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L3 prod crud document_templates select" on public.document_templates;
drop policy if exists "L3 prod crud document_templates insert" on public.document_templates;
drop policy if exists "L3 prod crud document_templates update" on public.document_templates;
drop policy if exists "L3 prod crud document_templates delete" on public.document_templates;
drop policy if exists "L3 prod crud template_variables select" on public.template_variables;
drop policy if exists "L3 prod crud template_variables insert" on public.template_variables;
drop policy if exists "L3 prod crud template_variables update" on public.template_variables;
drop policy if exists "L3 prod crud template_variables delete" on public.template_variables;
drop policy if exists "L3 prod crud client_documents select" on public.client_documents;
drop policy if exists "L3 prod crud client_documents insert" on public.client_documents;
drop policy if exists "L3 prod crud client_documents update" on public.client_documents;
drop policy if exists "L3 prod crud client_documents delete" on public.client_documents;

notify pgrst, 'reload schema';

commit;
