-- FORWARD — Item 4 / Fase 1: fundacao de membership (ADITIVO)
-- Data: 29/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: user_organizations ganha cargo/status/vinculo; user_sessions ganha
--   a organizacao ativa; helpers privados e RPCs de listagem/troca.
-- O que NAO muda: nenhuma linha de negocio e alterada; nenhuma policy de dominio
--   existente e removida; nenhuma coluna de tabela de dominio e criada.
-- Antes: org ativa derivada de users.organization_id / ambiente.
-- Depois: org ativa passa a ser validada por membership (ativa quando o codigo
--   de sessao for migrado na Fase 3).
-- Para desfazer: ROLLBACK-MEMBERSHIP-FUNDACAO-20261129.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.
-- GATE 0b: as policies usam "to authenticated". Confirmar que
-- SUPABASE_JWT_ROLE = authenticated em Production (Development confirmado em
-- 29/11). Se estiver "anon", substituir "to authenticated" por "to anon" nas
-- policies e nos grants deste arquivo antes de executar.

begin;

-- Gate: deve existir exatamente uma organizacao de homologacao
do $guard$
declare
  v_demo integer;
begin
  select count(*) into v_demo from public.organizations where is_demo = true;
  if v_demo <> 1 then
    raise exception 'Abortado: esperada exatamente 1 organizacao demo, encontradas %', v_demo;
  end if;
end
$guard$;

-- Backup da estrutura/dados atuais de user_organizations (mantido no rollback)
create table if not exists public.backup_user_organizations_20261129 as
  select * from public.user_organizations;

-- 1. Colunas aditivas. Valores padrao evitam UPDATE em dados existentes.
alter table public.user_organizations
  add column if not exists role_key text,
  add column if not exists is_active boolean not null default true,
  add column if not exists invited_by bigint,
  add column if not exists is_default boolean not null default false;

-- role_key nulo = legado, tratado como viewer ate decisao de backfill
do $guard$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'ck_user_organizations_role_key_20261129'
  ) then
    alter table public.user_organizations
      add constraint ck_user_organizations_role_key_20261129
      check (role_key is null or role_key in ('admin','lawyer','assistant','viewer'));
  end if;
end
$guard$;

create index if not exists idx_user_organizations_user_id_20261129
  on public.user_organizations (user_id);
create index if not exists idx_user_organizations_org_user_20261129
  on public.user_organizations (organization_id, user_id);

-- 2. Organizacao ativa da sessao
alter table public.user_sessions
  add column if not exists organization_id uuid;

-- 3. Helpers em schema privado (fora dos schemas expostos da API)
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.user_org_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select uo.organization_id
    from public.user_organizations uo
   where uo.user_id = public._rls_user_id()
     and uo.is_active
$$;

create or replace function private.user_admin_org_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select uo.organization_id
    from public.user_organizations uo
   where uo.user_id = public._rls_user_id()
     and uo.is_active
     and uo.role_key = 'admin'
$$;

revoke all on function private.user_org_ids() from public;
revoke all on function private.user_admin_org_ids() from public;
grant execute on function private.user_org_ids() to authenticated;
grant execute on function private.user_admin_org_ids() to authenticated;

-- 4. RLS da tabela de vínculos (catalogo global: sem coluna environment)
alter table public.user_organizations enable row level security;
revoke all on table public.user_organizations from anon, authenticated;
grant select, insert, update, delete on table public.user_organizations to authenticated;

drop policy if exists "members leem seus vinculos" on public.user_organizations;
create policy "members leem seus vinculos"
on public.user_organizations for select to authenticated
using (
  public._rls_session_valid()
  and (
    user_id = public._rls_user_id()
    or organization_id in (select private.user_admin_org_ids())
    or public._rls_is_superadmin()
  )
);

drop policy if exists "admins inserem vinculos" on public.user_organizations;
create policy "admins inserem vinculos"
on public.user_organizations for insert to authenticated
with check (
  public._rls_is_superadmin()
  or organization_id in (select private.user_admin_org_ids())
);

drop policy if exists "admins alteram vinculos" on public.user_organizations;
create policy "admins alteram vinculos"
on public.user_organizations for update to authenticated
using (
  public._rls_is_superadmin()
  or organization_id in (select private.user_admin_org_ids())
)
with check (
  public._rls_is_superadmin()
  or organization_id in (select private.user_admin_org_ids())
);

drop policy if exists "admins removem vinculos" on public.user_organizations;
create policy "admins removem vinculos"
on public.user_organizations for delete to authenticated
using (
  public._rls_is_superadmin()
  or organization_id in (select private.user_admin_org_ids())
);

-- 5. RPCs de sessao: listar e trocar organizacao ativa
create or replace function public.app_my_organizations(p_session_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'id', o.id,
             'name', o.name,
             'is_demo', o.is_demo,
             'role_key', coalesce(uo.role_key, 'viewer'),
             'is_default', uo.is_default
           ) order by o.is_demo desc, o.name
         )
    into v_result
    from public.user_organizations uo
    join public.organizations o on o.id = uo.organization_id
   where uo.user_id = (v_payload->>'id')::bigint
     and uo.is_active;

  return jsonb_build_object(
    'success', true,
    'organizations', coalesce(v_result, '[]'::jsonb)
  );
end;
$$;

create or replace function public.app_switch_organization(
  p_session_id uuid,
  p_organization_id uuid
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_valido boolean;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  select exists (
    select 1 from public.user_organizations
     where user_id = (v_payload->>'id')::bigint
       and organization_id = p_organization_id
       and is_active
  ) into v_valido;

  if not v_valido then
    return jsonb_build_object('success', false, 'error', 'Vínculo ativo não encontrado.');
  end if;

  update public.user_sessions
     set organization_id = p_organization_id,
         last_seen_at = now()
   where id = p_session_id and logout_at is null;

  return jsonb_build_object('success', true, 'organization_id', p_organization_id);
end;
$$;

revoke all on function public.app_my_organizations(uuid) from public;
revoke all on function public.app_switch_organization(uuid, uuid) from public;
grant execute on function public.app_my_organizations(uuid) to authenticated;
grant execute on function public.app_switch_organization(uuid, uuid) to authenticated;

commit;
