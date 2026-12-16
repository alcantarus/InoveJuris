-- ============================================================================
-- COFRE — CATÁLOGO GLOBAL: FORWARD (16/12/2026).
--
-- Problema: liberar cadeado do cofre em homologação gravava e a conferência
-- relida não batia (restauração funcionava). Os slugs vault.* nasceram com
-- environment='production' e organization_id da organização de produção,
-- porque o SQL do cofre replicou o escopo de clients.read. Mas
-- permissions.slug é único GLOBAL (permissions_slug_key): não existe slug
-- por ambiente/organização, e environment/organization_id na linha são só
-- registro de origem. Qualquer leitura/gravação que filtre o catálogo por
-- ambiente/organização enxerga o cofre em produção e não em homologação.
--
-- Correção: origem nula nos slugs vault.* = catálogo global explícito.
-- NÃO concede acesso a ninguém: concessão continua por pessoa ×
-- organização × ambiente (app_unified_set_access / user_can_for).
-- Banco único: alcança production e test; linhas de concessão isoladas por
-- environment + organization_id não são tocadas.
-- Pré-requisito: VERIFY antes mostrando environment/organization_id
-- anuláveis (is_nullable = YES). Backup da origem em
-- public._cofre_catalogo_backup_20261216 para o ROLLBACK.
-- ============================================================================
begin;

create table if not exists public._cofre_catalogo_backup_20261216 (
  slug text primary key,
  environment text,
  organization_id uuid,
  backed_up_at timestamptz not null default now()
);

insert into public._cofre_catalogo_backup_20261216 (slug, environment, organization_id)
select slug, environment, organization_id
  from public.permissions
 where slug like 'vault.%'
   and (environment is not null or organization_id is not null)
on conflict (slug) do nothing;

update public.permissions
   set environment = null,
       organization_id = null
 where slug like 'vault.%'
   and (environment is not null or organization_id is not null);

commit;

-- Depois: rode o VERIFY — vault_com_origem tem de ser 0 e vault_global
-- igual a vault_total. Aí libere o cofre em homologação pela tela.
