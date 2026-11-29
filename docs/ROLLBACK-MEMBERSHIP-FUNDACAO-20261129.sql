-- ROLLBACK — Item 4 / Fase 1: fundacao de membership
-- Data: 29/11/2026
-- Desfaz somente objetos criados pelo FORWARD. NAO apaga a tabela de backup
-- backup_user_organizations_20261129 e NAO altera dados de negocio.
-- Atenção: se a Fase 3 (codigo) ja tiver sido publicada, revertê-la antes.
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.

begin;

-- 1. Policies
drop policy if exists "members leem seus vinculos" on public.user_organizations;
drop policy if exists "admins inserem vinculos" on public.user_organizations;
drop policy if exists "admins alteram vinculos" on public.user_organizations;
drop policy if exists "admins removem vinculos" on public.user_organizations;

-- 2. RPCs
drop function if exists public.app_switch_organization(uuid, uuid);
drop function if exists public.app_my_organizations(uuid);

-- 3. Helpers e schema privado
drop function if exists private.user_admin_org_ids();
drop function if exists private.user_org_ids();
drop schema if exists private cascade;

-- 4. Colunas aditivas
alter table public.user_sessions drop column if exists organization_id;

alter table public.user_organizations
  drop column if exists is_default,
  drop column if exists invited_by,
  drop column if exists is_active,
  drop column if exists role_key;

-- 5. Indices e constraint (graças ao drop das colunas, indices dependentes somem;
--    os comandos abaixo garantem limpeza caso existam)
drop index if exists public.idx_user_organizations_user_id_20261129;
drop index if exists public.idx_user_organizations_org_user_20261129;

do $guard$
begin
  if exists (select 1 from pg_constraint where conname='ck_user_organizations_role_key_20261129') then
    alter table public.user_organizations
      drop constraint ck_user_organizations_role_key_20261129;
  end if;
end
$guard$;

-- Backup preservado para auditoria
select count(*) as linhas_preservadas_no_backup
  from public.backup_user_organizations_20261129;

commit;
