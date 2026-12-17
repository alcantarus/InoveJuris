-- ============================================================================
-- GOOGLE PASTAS CACHE — FORWARD (17/12/2026).
--
-- PRÉ-REQUISITO: VERIFY antes, com a última linha = PRONTO_PARA_FORWARD
-- (ou APLICADO_OK, se for reaplicação — este FORWARD é idempotente).
-- Faça backup do banco antes, como em toda virada.
--
-- O que cria, numa transação só (divergiu, aborta tudo):
--  tenant_google_folders: cache persistente de IDs de pasta do Drive,
--  uma linha por organization_id + environment + path_key (path_key é
--  hash opaco do caminho lógico, calculado pelo servidor; não guarda
--  caminho nem nome de cliente). folder_id é a pasta que a conexão do
--  escritório criou/encontrou; google_account_fingerprint guarda só o
--  hash SHA-256 do email da conta (fingerprint do status público; o
--  sub não sai do servidor e o email em claro não é gravado) — conta
--  trocou, o servidor ignora o cache e resolve
--  de novo (pasta de outro cliente OAuth é invisível ao drive.file, e
--  resolver só por busca por nome criava duplicada, ex.: 'Produção').
--  RLS ativada SEM política e sem grant para anon/authenticated:
--  o navegador nunca lê esta tabela; só o servidor (service_role),
--  com o escopo da sessão conferido, acessa.
--
-- O que NÃO faz: não concede nada a ninguém (nenhum slug, nenhum
-- INSERT em role_permissions nem vínculo de pessoa), não cria/move/
-- apaga pasta nenhuma no Drive, não toca em tenant_google_connections
-- nem em rotina existente. Cache é descartável por desenho: perder as
-- linhas só faz a próxima resolução voltar à busca por nome — por isso
-- não há tabela de backup do estado anterior aqui. O código
-- (lib/google/folder-cache.ts) falha suave sem esta tabela, então ele
-- pode subir antes deste SQL.
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- Guardas: a realidade tem de ser a esperada, senão nada é aplicado.
-- ---------------------------------------------------------------------------
do $$
declare
  v_colunas text[];
  v_pk text;
begin
  if to_regclass('public.organizations') is null then
    raise exception 'Abortado: public.organizations ausente. Rode o VERIFY e mande a saída.';
  end if;

  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'organizations'
       and column_name = 'id'
       and data_type = 'uuid'
  ) then
    raise exception 'Abortado: organizations.id não é uuid. Rode o VERIFY e mande a saída.';
  end if;

  -- Reaplicação só é aceita sobre a forma exata do desenho; tabela
  -- homônima com outra forma é divergência, não algo para "consertar"
  -- por cima em silêncio.
  if to_regclass('public.tenant_google_folders') is not null then
    select array_agg(column_name order by column_name) into v_colunas
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'tenant_google_folders';
    if v_colunas is distinct from array[
      'created_at', 'environment', 'folder_id', 'folder_name',
      'google_account_fingerprint', 'organization_id', 'parent_folder_id',
      'path_key', 'updated_at'] then
      raise exception 'Abortado: tenant_google_folders já existe com colunas diferentes do desenho (%). Rode o VERIFY e mande a saída.', v_colunas;
    end if;

    select pg_get_indexdef(i.indexrelid) into v_pk
      from pg_index i
      join pg_class t on t.oid = i.indrelid
      join pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public'
       and t.relname = 'tenant_google_folders'
       and i.indisprimary;
    if v_pk is null
       or v_pk not like '%(organization_id, environment, path_key)%' then
      raise exception 'Abortado: tenant_google_folders já existe sem a PK (organization_id, environment, path_key). Rode o VERIFY e mande a saída.';
    end if;
  end if;

  -- A função de updated_at é só desta tabela; se algum trigger de outra
  -- tabela a usa, o nome já pertence a outro desenho.
  if exists (
    select 1 from pg_trigger tr
      join pg_class t on t.oid = tr.tgrelid
      join pg_namespace n on n.oid = t.relnamespace
      join pg_proc f on f.oid = tr.tgfoid
      join pg_namespace fn on fn.oid = f.pronamespace
     where fn.nspname = 'public'
       and f.proname = '_tenant_google_folders_touch'
       and not (n.nspname = 'public'
                and t.relname = 'tenant_google_folders')
       and not tr.tgisinternal
  ) then
    raise exception 'Abortado: _tenant_google_folders_touch já é usada por trigger de outra tabela. Rode o VERIFY e mande a saída.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Tabela do cache (única por organização + ambiente + caminho).
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_google_folders (
  organization_id uuid not null
    references public.organizations(id) on delete restrict,
  environment text not null check (environment in ('production', 'test')),
  path_key text not null
    check (char_length(path_key) between 1 and 512),
  folder_id text not null
    check (char_length(folder_id) between 1 and 512),
  parent_folder_id text
    check (parent_folder_id is null
           or char_length(parent_folder_id) between 1 and 512),
  folder_name text
    check (folder_name is null or char_length(folder_name) <= 1024),
  google_account_fingerprint text
    check (google_account_fingerprint is null
           or google_account_fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, environment, path_key)
);

-- RLS fechada: nenhuma política, nenhum grant de navegador.
alter table public.tenant_google_folders enable row level security;
revoke all on table public.tenant_google_folders
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.tenant_google_folders to service_role;

create or replace function public._tenant_google_folders_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tenant_google_folders_touch
  on public.tenant_google_folders;
create trigger tenant_google_folders_touch
  before update on public.tenant_google_folders
  for each row execute function public._tenant_google_folders_touch();

notify pgrst, 'reload schema';
commit;

-- Depois: rode o VERIFY de novo — última linha tem de ser APLICADO_OK.
select
  to_regclass('public.tenant_google_folders') is not null as tabela_criada,
  (select count(*) from pg_policies pol
    where pol.schemaname = 'public'
      and pol.tablename = 'tenant_google_folders') as politicas,
  (select count(*) from information_schema.role_table_grants g
    where g.table_schema = 'public'
      and g.table_name = 'tenant_google_folders'
      and g.grantee in ('anon', 'authenticated', 'PUBLIC'))
    as grants_navegador;
