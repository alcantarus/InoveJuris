-- FORWARD — FASE 3D / LOTE 1B-OVERRIDES: limpar overrides órfãos + endurecer helpers
-- Data: 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Problema medido no Lote 1A: o usuário 80 (Heitor) tem 5 overrides em
--   produção (Alcântara Advocacia) com vínculo is_active=false. Os helpers
--   user_can_for / user_permissions_for / user_can aplicavam override mesmo
--   sem vínculo ativo, então essas chaves continuavam valendo.
--
-- O que muda:
--   1) BACKUP: guarda os overrides órfãos de produção e a definição atual
--      das 3 funções (para ROLLBACK exato).
--   2) LIMPEZA: remove overrides de organizações NÃO-demo cujo usuário não
--      tem vínculo ativo naquela empresa.
--   3) ENDURECIMENTO: override só é considerado com vínculo ativo.
--      - user_can_for: consulta overrides só se houver role_id ativo.
--      - user_permissions_for: sem vínculo ativo retorna '{}'.
--      - user_can: consulta overrides só se houver role_id ativo.
--
-- O que NÃO muda: nenhuma policy, flag, empresa ou perfil; a homologação
--   (is_demo) não é tocada na limpeza; superadmin continua com acesso total;
--   overrides legítimos (de quem tem vínculo ativo, inclusive na demo)
--   continuam valendo. Nenhuma chave de role_permissions é alterada.
--
-- Para desfazer: ROLLBACK-FASE3D-LOTE1B-OVERRIDES-20261202.sql
-- Conferir com: VERIFY-FASE3D-LOTE1B-OVERRIDES-20261202.sql

begin;

-- ---------------------------------------------------------------------------
-- 0) Backups (service_role only)
-- ---------------------------------------------------------------------------
create table if not exists public.backup_fase3d_lote1b_overrides_20261202 (
  user_id bigint not null,
  organization_id uuid not null,
  permission_slug text not null,
  allow boolean not null,
  expires_at timestamptz,
  granted_by bigint,
  reason text,
  created_at timestamptz,
  capturado_em timestamptz not null default now(),
  primary key (user_id, organization_id, permission_slug)
);
alter table public.backup_fase3d_lote1b_overrides_20261202 enable row level security;
revoke all on table public.backup_fase3d_lote1b_overrides_20261202
  from anon, authenticated;

create table if not exists public.backup_fase3d_lote1b_fn_defs_20261202 (
  proname text primary key,
  definicao text not null,
  capturado_em timestamptz not null default now()
);
alter table public.backup_fase3d_lote1b_fn_defs_20261202 enable row level security;
revoke all on table public.backup_fase3d_lote1b_fn_defs_20261202
  from anon, authenticated;

-- Definições atuais (antes de endurecer).
insert into public.backup_fase3d_lote1b_fn_defs_20261202 (proname, definicao)
select p.proname, pg_get_functiondef(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('user_can', 'user_can_for', 'user_permissions_for')
on conflict (proname) do nothing;

-- Overrides órfãos de produção (sem vínculo ativo).
insert into public.backup_fase3d_lote1b_overrides_20261202
  (user_id, organization_id, permission_slug, allow, expires_at, granted_by, reason, created_at)
select o.user_id, o.organization_id, o.permission_slug, o.allow,
       o.expires_at, o.granted_by, o.reason, o.created_at
  from public.user_permission_overrides o
  join public.organizations org on org.id = o.organization_id
 where not coalesce(org.is_demo, false)
   and not exists (
     select 1
       from public.user_organizations uo
      where uo.user_id = o.user_id
        and uo.organization_id = o.organization_id
        and uo.is_active
   )
on conflict (user_id, organization_id, permission_slug) do nothing;

-- ---------------------------------------------------------------------------
-- 1) Limpeza dos overrides órfãos de produção
-- ---------------------------------------------------------------------------
delete from public.user_permission_overrides o
 using public.organizations org
 where org.id = o.organization_id
   and not coalesce(org.is_demo, false)
   and not exists (
     select 1
       from public.user_organizations uo
      where uo.user_id = o.user_id
        and uo.organization_id = o.organization_id
        and uo.is_active
   );

-- ---------------------------------------------------------------------------
-- 2) Endurecimento — user_can_for
-- ---------------------------------------------------------------------------
create or replace function public.user_can_for(
  p_user_id bigint,
  p_organization_id uuid,
  p_slug text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_key text := lower(btrim(coalesce(p_slug, '')));
  v_role_id bigint;
  v_role_allow boolean := false;
  v_allow boolean := false;
  v_deny boolean := false;
begin
  if v_key = '' or p_user_id is null then return false; end if;

  if exists (
    select 1 from public.users u
     where u.id = p_user_id and coalesce(u.is_superadmin, false)
  ) then
    return true;
  end if;

  if p_organization_id is not null then
    select uo.role_id into v_role_id
      from public.user_organizations uo
     where uo.user_id = p_user_id
       and uo.organization_id = p_organization_id
       and uo.is_active
     order by uo.id desc
     limit 1;

    -- [LOTE1B-OVERRIDES] override exige vinculo ativo: so consulta com role_id.
    if v_role_id is not null then
      select
        coalesce(bool_or(o.allow), false),
        coalesce(bool_or(not o.allow), false)
        into v_allow, v_deny
        from public.user_permission_overrides o
       where o.user_id = p_user_id
         and o.organization_id = p_organization_id
         and o.permission_slug = v_key
         and (o.expires_at is null or o.expires_at > now());
    end if;
  end if;

  if v_deny then return false; end if;
  if v_allow then return true; end if;

  if v_role_id is not null then
    select exists (
      select 1
        from public.role_permissions rp
        join public.permissions p on p.id = rp.permission_id
       where rp.role_id = v_role_id
         and p.slug = v_key
    ) into v_role_allow;
  end if;

  return coalesce(v_role_allow, false);
end $$;

-- ---------------------------------------------------------------------------
-- 3) Endurecimento — user_permissions_for
-- ---------------------------------------------------------------------------
create or replace function public.user_permissions_for(
  p_user_id bigint,
  p_organization_id uuid
)
returns text[]
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_result text[];
begin
  if p_user_id is null then return '{}'::text[]; end if;

  if exists (
    select 1 from public.users u
     where u.id = p_user_id and coalesce(u.is_superadmin, false)
  ) then
    select array_agg(p.slug order by p.slug) into v_result from public.permissions p;
    return coalesce(v_result, '{}'::text[]);
  end if;

  if p_organization_id is null then return '{}'::text[]; end if;

  -- [LOTE1B-OVERRIDES] override exige vinculo ativo: sem vinculo, nada.
  if not exists (
    select 1 from public.user_organizations uo
     where uo.user_id = p_user_id
       and uo.organization_id = p_organization_id
       and uo.is_active
  ) then
    return '{}'::text[];
  end if;

  with base as (
    select p.slug
      from public.user_organizations uo
      join public.role_permissions rp on rp.role_id = uo.role_id
      join public.permissions p on p.id = rp.permission_id
     where uo.user_id = p_user_id
       and uo.organization_id = p_organization_id
       and uo.is_active
  ),
  ovr as (
    select o.permission_slug as slug,
           coalesce(bool_or(o.allow), false) as allow,
           coalesce(bool_or(not o.allow), false) as deny
      from public.user_permission_overrides o
     where o.user_id = p_user_id
       and o.organization_id = p_organization_id
       and (o.expires_at is null or o.expires_at > now())
     group by o.permission_slug
  ),
  uniao as (
    select b.slug from base b
    union
    select o.slug from ovr o where o.allow
  )
  select array_agg(x.slug order by x.slug) into v_result
    from uniao x
   where not exists (select 1 from ovr d where d.slug = x.slug and d.deny);

  return coalesce(v_result, '{}'::text[]);
end $$;

-- ---------------------------------------------------------------------------
-- 4) Endurecimento — user_can (usado pela RLS da demo)
-- ---------------------------------------------------------------------------
create or replace function public.user_can(p_slug text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_key text := lower(btrim(coalesce(p_slug, '')));
  v_user bigint;
  v_org uuid;
  v_role_id bigint;
  v_allow boolean := false;
  v_deny boolean := false;
  v_allow_ext boolean := false;
begin
  if v_key = '' then return false; end if;
  if public._rls_is_superadmin() then return true; end if;

  v_user := public._rls_user_id();
  if v_user is null then return false; end if;
  v_org := public._rls_organization_id();

  if v_org is not null then
    select uo.role_id into v_role_id
      from public.user_organizations uo
     where uo.user_id = v_user
       and uo.organization_id = v_org
       and uo.is_active
     order by uo.id desc
     limit 1;
  end if;

  if v_role_id is not null then
    select exists (
      select 1
        from public.role_permissions rp
        join public.permissions p on p.id = rp.permission_id
       where rp.role_id = v_role_id
         and p.slug = v_key
    ) into v_allow;
  end if;

  -- [LOTE1B-OVERRIDES] override exige vinculo ativo.
  if v_org is not null and v_role_id is not null then
    select
      coalesce(bool_or(o.allow), false),
      coalesce(bool_or(not o.allow), false)
      into v_allow_ext, v_deny
      from public.user_permission_overrides o
     where o.user_id = v_user
       and o.organization_id = v_org
       and o.permission_slug = v_key
       and (o.expires_at is null or o.expires_at > now());

    if v_deny then return false; end if;
    if v_allow_ext then return true; end if;
  end if;

  return coalesce(v_allow, false);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5) Grants (idempotente, igual ao estado anterior)
-- ---------------------------------------------------------------------------
revoke all on function public.user_can_for(bigint, uuid, text)
  from public, anon, authenticated;
revoke all on function public.user_can_any_for(bigint, uuid, text[])
  from public, anon, authenticated;
revoke all on function public.user_permissions_for(bigint, uuid)
  from public, anon, authenticated;

revoke all on function public.user_can(text) from public;
grant execute on function public.user_can(text) to anon, authenticated;

revoke all on function public.app_my_permissions(uuid) from public;
grant execute on function public.app_my_permissions(uuid) to authenticated;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.user_can_for(bigint, uuid, text) to service_role;
    grant execute on function public.user_can_any_for(bigint, uuid, text[]) to service_role;
    grant execute on function public.user_permissions_for(bigint, uuid) to service_role;
  end if;
end
$grants$;

notify pgrst, 'reload schema';

commit;

-- Resumo (somente leitura).
select 'overrides_orfaos_backupados' as item,
       count(*)::text as valor
  from public.backup_fase3d_lote1b_overrides_20261202
union all
select 'overrides_orfaos_restantes', count(*)::text
  from public.user_permission_overrides o
  join public.organizations org on org.id = o.organization_id
 where not coalesce(org.is_demo, false)
   and not exists (
     select 1 from public.user_organizations uo
      where uo.user_id = o.user_id
        and uo.organization_id = o.organization_id
        and uo.is_active
   )
union all
select 'funcoes_backupadas', count(*)::text
  from public.backup_fase3d_lote1b_fn_defs_20261202;
