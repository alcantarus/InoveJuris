-- =============================================================================
-- Motor de Documentos - Etapa 1: versionamento de modelos e contrato de variaveis
-- =============================================================================
-- Objetivo
--   Guardar cada modelo .docx como uma VERSAO IMUTAVEL (com hash), e cada tag
--   do modelo como um BINDING tipado para um campo do catalogo.
--
-- Regras
--   - Idempotente: pode rodar mais de uma vez.
--   - Nao altera as tabelas legadas (document_templates / template_variables).
--   - RLS por ambiente usando o mesmo helper P0 das demais tabelas.
--
-- Observacao sobre sha256
--   O hash do arquivo so pode ser calculado lendo o binario no storage. Por
--   isso o backfill deixa sha256 nulo; o app preenche na primeira leitura de
--   cada versao (script de hash). Ver validacao no fim do arquivo.
-- =============================================================================

begin;

-- 1. Versoes de modelo --------------------------------------------------------
create table if not exists public.document_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.document_templates(id) on delete cascade,
  version integer not null check (version >= 1),
  storage_path text not null,
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'draft'
    check (status in ('draft', 'review', 'published', 'retired', 'legacy')),
  created_by bigint references public.users(id) on delete set null,
  approved_by bigint references public.users(id) on delete set null,
  approved_at timestamptz,
  environment text not null default 'production',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (template_id, version)
);

create index if not exists idx_dtv_template_status
  on public.document_template_versions (template_id, status);
create index if not exists idx_dtv_environment
  on public.document_template_versions (environment);
create index if not exists idx_dtv_sha256
  on public.document_template_versions (sha256);

-- 2. Bindings de variaveis por versao ----------------------------------------
create table if not exists public.template_variable_bindings (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.document_template_versions(id) on delete cascade,
  tag text not null,
  source_key text,
  data_type text not null default 'string',
  is_required boolean not null default false,
  formatter text,
  validation jsonb,
  default_value text,
  environment text not null default 'production',
  created_at timestamptz not null default now(),
  unique (version_id, tag)
);

create index if not exists idx_tvb_version
  on public.template_variable_bindings (version_id);
create index if not exists idx_tvb_source_key
  on public.template_variable_bindings (source_key);
create index if not exists idx_tvb_environment
  on public.template_variable_bindings (environment);

-- 3. Backfill ----------------------------------------------------------------
-- Cada modelo existente vira versao 1 publicada.
insert into public.document_template_versions
  (template_id, version, storage_path, status, environment, created_at)
select
  t.id,
  1,
  t.file_url,
  'published',
  coalesce(t.environment, 'production'),
  coalesce(t.created_at, now())
from public.document_templates t
where not exists (
  select 1 from public.document_template_versions v
  where v.template_id = t.id and v.version = 1
);

-- Variaveis legadas viram bindings da versao 1.
-- unique(version_id, tag) descarta duplicatas antigas da mesma tag.
insert into public.template_variable_bindings
  (version_id, tag, source_key, data_type, environment)
select
  v.id,
  tv.variable_tag,
  tv.data_source_path,
  coalesce(nullif(tv.data_type, ''), 'string'),
  coalesce(tv.environment, 'production')
from public.template_variables tv
join public.document_template_versions v
  on v.template_id = tv.template_id and v.version = 1
where not exists (
  select 1 from public.template_variable_bindings b
  where b.version_id = v.id and b.tag = tv.variable_tag
);

-- 4. RLS ---------------------------------------------------------------------
alter table public.document_template_versions enable row level security;
alter table public.template_variable_bindings enable row level security;

-- Usa o helper P0 quando ele existe; se nao existir, fica RLS ligada sem
-- policy (nega tudo, que e o padrao seguro) em vez de falhar a migration.
do $$
begin
  if exists (select 1 from pg_proc where proname = '_p0_apply_isolation') then
    perform public._p0_drop_permissive(array[
      'document_template_versions', 'template_variable_bindings'
    ]);
    perform public._p0_apply_isolation(array[
      'document_template_versions', 'template_variable_bindings'
    ]);
  else
    raise notice 'Helper P0 ausente: RLS habilitada sem policy (nega tudo).';
  end if;
end $$;

commit;

-- =============================================================================
-- Validacao (rodar separadamente, depois da migration)
-- =============================================================================
-- 1) Contagens: modelos = versoes 1; bindings <= variaveis legadas.
-- select
--   (select count(*) from public.document_templates)              as modelos,
--   (select count(*) from public.document_template_versions where version = 1) as versoes_1,
--   (select count(*) from public.template_variables)              as variaveis_legado,
--   (select count(*) from public.template_variable_bindings)      as bindings;
--
-- 2) Modelo sem versao 1 (esperado: 0 linhas).
-- select t.id, t.name
-- from public.document_templates t
-- left join public.document_template_versions v
--   on v.template_id = t.id and v.version = 1
-- where v.id is null;
--
-- 3) Versoes ainda sem hash (preencher com o script do app).
-- select count(*) from public.document_template_versions where sha256 is null;
--
-- 4) Policies criadas.
-- select tablename, policyname, cmd
-- from pg_policies
-- where schemaname = 'public'
--   and tablename in ('document_template_versions', 'template_variable_bindings')
-- order by tablename, policyname;
