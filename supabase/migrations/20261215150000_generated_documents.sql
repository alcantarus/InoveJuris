-- =============================================================================
-- Motor de Documentos - Etapa 3b: registro dos documentos gerados
-- =============================================================================
-- Cada geracao vira um registro auditavel: versao do modelo, contexto usado
-- (snapshot), hash do DOCX entregue e autor. O binario e entregue ao usuario;
-- o hash permite conferir depois qualquer copia que ele guarde.
--
-- Idempotente. Aplicar depois das Etapas 1.x.
-- =============================================================================

begin;

create table if not exists public.generated_documents (
  id uuid primary key default gen_random_uuid(),
  template_version_id uuid not null references public.document_template_versions(id) on delete restrict,
  client_id bigint references public.clients(id) on delete set null,
  client2_id bigint references public.clients(id) on delete set null,
  process_id bigint references public.processes(id) on delete set null,
  contract_id bigint references public.contracts(id) on delete set null,
  storage_path text,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size bigint not null default 0,
  data_snapshot jsonb not null default '{}'::jsonb,
  missing_tags text[] not null default '{}',
  status text not null default 'generated'
    check (status in ('generated', 'attached', 'signed', 'cancelled')),
  generated_by bigint references public.users(id) on delete set null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  environment text not null default 'production',
  created_at timestamptz not null default now()
);

create index if not exists idx_generated_documents_version
  on public.generated_documents (template_version_id);
create index if not exists idx_generated_documents_client
  on public.generated_documents (organization_id, client_id, created_at desc);
create index if not exists idx_generated_documents_org_env
  on public.generated_documents (organization_id, environment);

alter table public.generated_documents enable row level security;

do $$
begin
  if exists (select 1 from pg_proc where proname = '_p0_apply_isolation') then
    perform public._p0_drop_permissive(array['generated_documents']);
    perform public._p0_apply_isolation(array['generated_documents']);
  else
    raise notice 'Helper P0 ausente: RLS habilitada sem policy (nega tudo).';
  end if;
end $$;

commit;

-- Validacao:
-- select count(*) from public.generated_documents;  -- 0
-- select tablename, policyname from pg_policies where tablename = 'generated_documents';
