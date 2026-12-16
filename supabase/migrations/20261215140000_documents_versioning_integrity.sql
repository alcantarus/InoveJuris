-- =============================================================================
-- Motor de Documentos - Etapa 1.2: integridade do versionamento
-- =============================================================================
-- Garante no banco o que a API promete:
--   - no maximo UMA versao publicada por modelo/ambiente;
--   - versao publicada sempre tem hash (documento identificavel).
--
-- Idempotente. Aplicar depois da Etapa 1.1.
-- =============================================================================

begin;

create unique index if not exists uq_dtv_one_published
  on public.document_template_versions (template_id, environment)
  where status = 'published';

alter table public.document_template_versions
  drop constraint if exists dtv_published_requires_hash;

alter table public.document_template_versions
  add constraint dtv_published_requires_hash
  check (status <> 'published' or sha256 is not null);

commit;

-- Validacao:
-- select template_id, environment, count(*)
-- from public.document_template_versions
-- where status = 'published'
-- group by 1, 2 having count(*) > 1;  -- esperado: 0 linhas
