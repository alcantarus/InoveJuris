-- =============================================================================
-- Armazenamento de arquivos no Google Drive · indice no Postgres
-- =============================================================================
-- O binario vive no Drive; esta tabela guarda o ponteiro e a integridade.
-- NAO aplicada automaticamente: revisar o RLS contra o modelo de auth do
-- projeto, fazer backup e aplicar em janela autorizada.
-- =============================================================================

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  environment text not null check (environment in ('production', 'test')),
  module text not null check (char_length(module) between 1 and 40),
  document_type text check (document_type is null or char_length(document_type) <= 60),
  client_id bigint references public.clients(id) on delete set null,
  name text not null check (char_length(name) between 1 and 255),
  mime text not null check (char_length(mime) between 3 and 120),
  size bigint not null check (size >= 0 and size <= 2147483648),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  drive_file_id text not null unique check (char_length(drive_file_id) between 10 and 200),
  drive_folder_id text not null check (char_length(drive_folder_id) between 10 and 200),
  status text not null default 'active' check (status in ('active', 'quarantine', 'deleted')),
  uploaded_by bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint files_deleted_at_coerente check ((status = 'deleted') = (deleted_at is not null))
);

create index if not exists files_org_client_idx
  on public.files (organization_id, client_id, created_at desc);
create index if not exists files_org_module_idx
  on public.files (organization_id, module, created_at desc);
create index if not exists files_drive_idx
  on public.files (drive_file_id);

alter table public.files enable row level security;

-- Leitura: membro ativo da organizacao dona do arquivo.
-- Escrita: nenhuma policy para authenticated. A API do servidor (service role)
-- e o unico caminho que cria, move ou exclui registros.
drop policy if exists files_select_member on public.files;
create policy files_select_member on public.files
  for select to authenticated
  using (
    exists (
      select 1
      from public.user_organizations uo
      where uo.organization_id = files.organization_id
        and uo.is_active
        and uo.user_id::text = (select auth.uid())::text
    )
  );

revoke all on public.files from anon, authenticated;
grant select on public.files to authenticated;

comment on table public.files is
  'Indice de arquivos armazenados no Google Drive. O binario nunca fica no banco; drive_file_id aponta para ele.';
