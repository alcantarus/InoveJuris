-- ============================================================================
-- INTEGRAÇÕES GOOGLE TENANT — FORWARD (17/12/2026). Fundação dormente.
--
-- PRÉ-REQUISITO: VERIFY antes, com a última linha = PRONTO_PARA_FORWARD
-- (ou APLICADO_OK, se for reaplicação — este FORWARD é idempotente).
-- Faça backup do banco antes, como em toda virada.
--
-- O que cria, numa transação só (divergiu, aborta tudo):
--  1) Backup do estado anterior (slugs/tabela, se existirem) em
--     _integrations_google_tenant_backup_20261217, com RLS fechada.
--  2) tenant_google_connections: uma conexão por organization_id +
--     environment; refresh token só como ciphertext+iv+tag (AES-256-GCM
--     no servidor, chave INTEGRACOES_CHAVE_MESTRA fora do banco); pastas
--     Acervo/Backup da conta do escritório; status connected/error/
--     revoked/needs_reconnect; trilha de quem conectou/testou/desconectou.
--     RLS ativada SEM política e sem grant para anon/authenticated:
--     o navegador nunca lê esta tabela; só o servidor (service_role),
--     com o escopo da sessão conferido, acessa.
--  3) Slugs integrations.google.read/.connect no catálogo GLOBAL
--     (environment/organization_id nulos no estado final), SEM conceder a
--     papel nem a pessoa nenhuma: concessão é decisão posterior, pela tela
--     de Acessos. Como fn_fill_organization_id_on_insert() aborta INSERT
--     com origem nula, cada slug nasce como production + organização de
--     produção e o ON CONFLICT zera a origem na mesma transação (mesmo
--     contorno já usado para invite.create).
--
-- O que NÃO faz: não migra Backup/Acervo, não desliga o legado, não toca
-- em system_settings nem em rotina existente. Backup do sistema não
-- exporta esta tabela (não está em BACKUP_DATA_TABLES): restaurar exige
-- reconectar a conta — comportamento esperado.
-- ============================================================================
begin;

-- ---------------------------------------------------------------------------
-- Guardas: a realidade tem de ser a esperada, senão nada é aplicado.
-- ---------------------------------------------------------------------------
do $$
declare
  v_colunas text[];
begin
  if to_regclass('public.organizations') is null
     or to_regclass('public.users') is null
     or to_regclass('public.permissions') is null
     or to_regclass('public.audit_logs') is null then
    raise exception 'Abortado: tabela pré-requisito ausente (organizations/users/permissions/audit_logs). Rode o VERIFY e mande a saída.';
  end if;

  select array_agg(column_name) into v_colunas
    from information_schema.columns
   where table_schema = 'public' and table_name = 'permissions';
  if not (v_colunas @> array['slug', 'description', 'environment', 'organization_id']) then
    raise exception 'Abortado: public.permissions sem as colunas do catálogo (slug/description/environment/organization_id). Rode o VERIFY e mande a saída.';
  end if;

  if not exists (
    select 1 from pg_index i
      join pg_class t on t.oid = i.indrelid
      join pg_namespace n on n.oid = t.relnamespace
     where n.nspname = 'public' and t.relname = 'permissions'
       and i.indisunique
       and pg_get_indexdef(i.indexrelid) like '%(slug)%'
  ) then
    raise exception 'Abortado: permissions.slug não é único global. Rode o VERIFY e mande a saída.';
  end if;

  if not exists (
    select 1 from public.organizations
     where id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid
  ) then
    raise exception 'Abortado: organização de produção (eaf29983-1998-40a4-bd07-03ea09b4adfa) ausente; ela é a origem temporária dos slugs globais. Rode o VERIFY e mande a saída.';
  end if;

  if exists (
    select 1 from public.permissions
     where slug in ('integrations.google.read', 'integrations.google.connect')
       and (environment is not null or organization_id is not null)
  ) then
    raise exception 'Abortado: slug da integração já existe fora do catálogo global (origem não nula). Rode o VERIFY e mande a saída.';
  end if;

  if to_regclass('public.tenant_google_connections') is not null then
    select array_agg(column_name) into v_colunas
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'tenant_google_connections';
    if not (v_colunas @> array[
      'organization_id', 'environment', 'google_account_email',
      'google_account_sub', 'scopes', 'refresh_token_ciphertext',
      'refresh_token_iv', 'refresh_token_tag', 'acervo_folder_id',
      'backup_folder_id', 'status', 'connected_by', 'connected_at',
      'last_test_at', 'last_error']) then
      raise exception 'Abortado: tenant_google_connections já existe com forma diferente da esperada. Rode o VERIFY e mande a saída.';
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1) Backup do estado anterior (idempotente; RLS fechada).
-- ---------------------------------------------------------------------------
create table if not exists public._integrations_google_tenant_backup_20261217 (
  objeto text primary key,
  definicao text not null,
  backed_up_at timestamptz not null default now()
);
alter table public._integrations_google_tenant_backup_20261217
  enable row level security;
revoke all on table public._integrations_google_tenant_backup_20261217
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public._integrations_google_tenant_backup_20261217
  to service_role;

insert into public._integrations_google_tenant_backup_20261217 (objeto, definicao)
values ('marker',
        'tenant_google_connections + slugs integrations.google.read/.connect (fundação dormente)')
on conflict (objeto) do nothing;

insert into public._integrations_google_tenant_backup_20261217 (objeto, definicao)
select 'slug:' || slug,
       jsonb_build_object('slug', slug, 'description', description,
                          'environment', environment,
                          'organization_id', organization_id)::text
  from public.permissions
 where slug in ('integrations.google.read', 'integrations.google.connect')
on conflict (objeto) do nothing;

-- ---------------------------------------------------------------------------
-- 2) Tabela da conexão por escritório (única por organização+ambiente).
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_google_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations(id) on delete restrict,
  environment text not null check (environment in ('production', 'test')),
  google_account_email text
    check (google_account_email is null
           or char_length(google_account_email) between 3 and 320),
  google_account_sub text,
  google_account_name text,
  google_account_picture text,
  scopes text[] not null default '{}',
  refresh_token_ciphertext text,
  refresh_token_iv text,
  refresh_token_tag text,
  acervo_folder_id text,
  acervo_folder_name text,
  backup_folder_id text,
  backup_folder_name text,
  status text not null default 'needs_reconnect'
    check (status in ('connected', 'error', 'revoked', 'needs_reconnect')),
  connected_by bigint references public.users(id) on delete set null,
  connected_at timestamptz,
  disconnected_by bigint references public.users(id) on delete set null,
  disconnected_at timestamptz,
  last_test_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_google_connections_scope_unique
    unique (organization_id, environment),
  -- Ciphertext, IV e tag andam juntos ou não existem.
  check ((refresh_token_ciphertext is null)
         = (refresh_token_iv is null)
         and (refresh_token_ciphertext is null)
         = (refresh_token_tag is null)),
  -- Conectado exige token guardado e conta identificada; revogado, sem token.
  check (status <> 'connected'
         or (refresh_token_ciphertext is not null
             and google_account_email is not null
             and google_account_sub is not null)),
  check (status <> 'revoked' or refresh_token_ciphertext is null)
);

-- RLS fechada: nenhuma política, nenhum grant de navegador.
alter table public.tenant_google_connections enable row level security;
revoke all on table public.tenant_google_connections
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.tenant_google_connections to service_role;

create or replace function public._tenant_google_connections_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tenant_google_connections_touch
  on public.tenant_google_connections;
create trigger tenant_google_connections_touch
  before update on public.tenant_google_connections
  for each row execute function public._tenant_google_connections_touch();

-- ---------------------------------------------------------------------------
-- 3) Slugs no catálogo global, SEM concessão automática.
--    Nenhum INSERT em role_permissions (nem em vínculo de pessoa) aqui de
--    propósito: quem recebe é decisão posterior, pela tela de Acessos.
--    A linha proposta leva production + organização de produção só para
--    atravessar fn_fill_organization_id_on_insert(); o conflito (inclusive
--    na reaplicação, quando o slug já está global) zera a origem. Se o
--    slug ainda não existe, o UPDATE logo abaixo zera a origem recém-
--    inserida — tudo na mesma transação, sem estado intermediário visível.
-- ---------------------------------------------------------------------------
insert into public.permissions (slug, description, environment, organization_id)
values
  ('integrations.google.read',
   'Ver a conta Google conectada do escritório (status e pastas)',
   'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
  ('integrations.google.connect',
   'Conectar, trocar, testar e desconectar a conta Google do escritório',
   'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid)
on conflict (slug) do update
  set description = excluded.description,
      environment = null,
      organization_id = null;

update public.permissions
   set environment = null,
       organization_id = null
 where slug in ('integrations.google.read', 'integrations.google.connect')
   and environment = 'production'
   and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid;

notify pgrst, 'reload schema';
commit;

-- Depois: rode o VERIFY de novo — última linha tem de ser APLICADO_OK.
select
  (select count(*) from public.permissions
    where slug in ('integrations.google.read', 'integrations.google.connect')
      and environment is null and organization_id is null) as slugs_globais,
  (select count(*) from public.role_permissions rp
     join public.permissions p on p.id = rp.permission_id
    where p.slug in ('integrations.google.read',
                     'integrations.google.connect')) as concessoes_em_papeis;
