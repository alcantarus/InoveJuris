-- FORWARD — FASE 3, PARTE 1: helpers aditivos. 01/12/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
--
-- O que muda: cria funcoes novas. Nenhuma policy, coluna, flag ou dado.
--   1) user_can_for(user, empresa, chave)  -> mesma regra de user_can(),
--      mas com usuario/empresa explicitos (para servidor e verificacao).
--   2) user_can_any_for(user, empresa, chaves[])
--   3) user_permissions_for(user, empresa) -> conjunto efetivo de slugs.
--   4) user_alias_slugs(chave_legada)      -> aliases CRUD de p1..p12.
--   5) app_my_permissions(sessao)          -> payload do menu/prévia.
--   6) app_unified_replace_access(...)     -> editor de acesso com semantica
--      de SUBSTITUICAO (corrige o bug de desmarcar uma chave e ela continuar).
--
-- Ordem de resolucao (identica a user_can):
--   superadmin -> deny explicito -> allow explicito -> role_permissions
--
-- O que NAO muda: comportamento visivel. Nada chama estas funcoes ainda.
-- Para desfazer: ROLLBACK-FASE3-HELPERS-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare v integer;
begin
  select count(*) into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('user_can','_rls_demo_allowed');
  if v <> 2 then
    raise exception 'Abortado: execute antes a Fase 1 (user_can) e o endurecimento (_rls_demo_allowed).';
  end if;
end
$guard$;

-- 1) Permissao efetiva de um usuario numa empresa, para uma chave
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

-- 2) Qualquer uma das chaves (OR)
create or replace function public.user_can_any_for(
  p_user_id bigint,
  p_organization_id uuid,
  p_slugs text[]
)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(bool_or(public.user_can_for(p_user_id, p_organization_id, s)), false)
    from unnest(coalesce(p_slugs, '{}'::text[])) s;
$$;

-- 3) Conjunto efetivo de chaves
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

-- 4) Aliases CRUD de uma chave legada
create or replace function public.user_alias_slugs(p_legacy text)
returns text[]
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(array_agg(a.new_slug order by a.new_slug), '{}'::text[])
    from public.permission_aliases a
   where a.legacy_slug = lower(btrim(coalesce(p_legacy, '')));
$$;

-- Backup de definicoes que podem ja existir (rollback seguro)
create table if not exists public.backup_fase3_helpers_defs_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  proname text not null,
  identity_args text not null,
  definicao text not null
);

do $bkp_defs$
declare r record;
begin
  for r in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args,
           pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public'
       and p.proname in ('app_my_permissions','app_unified_replace_access')
  loop
    if not exists (
      select 1 from public.backup_fase3_helpers_defs_20261201 b
       where b.proname=r.proname and b.identity_args=r.args
    ) then
      insert into public.backup_fase3_helpers_defs_20261201(proname, identity_args, definicao)
      values (r.proname, r.args, r.def);
    end if;
  end loop;
end
$bkp_defs$;

-- 5) Payload de permissoes da sessao (menu, prévia, rota)
create or replace function public.app_my_permissions(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user bigint;
  v_org uuid;
  v_env text;
begin
  select s.user_id, s.organization_id, s.environment
    into v_user, v_org, v_env
    from public.user_sessions s
   where s.id = p_session_id and s.logout_at is null;

  if v_user is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  return jsonb_build_object(
    'success', true,
    'organization_id', v_org,
    'environment', v_env,
    'is_superadmin', exists (
      select 1 from public.users u
       where u.id = v_user and coalesce(u.is_superadmin, false)
    ),
    'is_demo', exists (
      select 1 from public.organizations o
       where o.id = v_org and o.is_demo
    ),
    'permissions', to_jsonb(public.user_permissions_for(v_user, v_org))
  );
end $$;

-- 6) Editor de acesso com substituicao completa
--    Diferente de app_unified_set_access (que so mexe nas chaves informadas),
--    esta versao deixa o efetivo EXATAMENTE igual a p_allow:
--      * apaga todos os overrides da pessoa naquela empresa;
--      * concede p_allow;
--      * nega o que o perfil concede e nao esta em p_allow.
--    Foi escrita para o botao "Salvar acesso" da aba Acesso (12 chaves).
create or replace function public.app_unified_replace_access(
  p_session_id uuid,
  p_user_id bigint,
  p_organization_id uuid,
  p_allow text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_super boolean;
  v_uid bigint;
  v_key text;
  v_n integer := 0;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_uid := (v_payload->>'id')::bigint;

  if not v_super and not exists (
    select 1 from public.user_organizations
     where user_id = v_uid
       and organization_id = p_organization_id
       and is_active
       and role_key = 'admin'
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  for v_key in select distinct unnest(coalesce(p_allow, '{}'::text[])) loop
    if not exists (select 1 from public.permissions where slug = v_key) then
      return jsonb_build_object('success', false, 'error', 'Permissão desconhecida: ' || v_key);
    end if;
  end loop;

  delete from public.user_permission_overrides o
   where o.user_id = p_user_id
     and o.organization_id = p_organization_id;

  insert into public.user_permission_overrides
    (user_id, organization_id, permission_slug, allow, granted_by, reason)
  select p_user_id, p_organization_id, k, true, v_uid, 'editor de acesso unificado'
    from unnest(coalesce(p_allow, '{}'::text[])) k
  union all
  select distinct p_user_id, p_organization_id, p.slug, false, v_uid,
         'fora do conjunto do editor'
    from public.user_organizations uo
    join public.role_permissions rp on rp.role_id = uo.role_id
    join public.permissions p on p.id = rp.permission_id
   where uo.user_id = p_user_id
     and uo.organization_id = p_organization_id
     and uo.is_active
     and p.slug <> all (coalesce(p_allow, '{}'::text[]));
  get diagnostics v_n = row_count;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, new_data, performed_at)
  values (
    'user_permission_overrides', p_user_id::text, 'access_replaced', v_uid,
    public._rls_environment(),
    jsonb_build_object('organization_id', p_organization_id, 'allow', p_allow),
    now()
  );

  return jsonb_build_object('success', true, 'saved', v_n, 'allow', p_allow);
end $$;

-- Grants: consultas por usuario/empresa ficam FORA do alcance do cliente.
revoke all on function public.user_can_for(bigint, uuid, text) from public, anon, authenticated;
revoke all on function public.user_can_any_for(bigint, uuid, text[]) from public, anon, authenticated;
revoke all on function public.user_permissions_for(bigint, uuid) from public, anon, authenticated;
revoke all on function public.user_alias_slugs(text) from public, anon, authenticated;

revoke all on function public.app_my_permissions(uuid) from public;
grant execute on function public.app_my_permissions(uuid) to authenticated;

revoke all on function public.app_unified_replace_access(uuid, bigint, uuid, text[]) from public;
grant execute on function public.app_unified_replace_access(uuid, bigint, uuid, text[]) to authenticated;

-- service_role (servidor) precisa das consultas explicitas
do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.user_can_for(bigint, uuid, text) to service_role;
    grant execute on function public.user_can_any_for(bigint, uuid, text[]) to service_role;
    grant execute on function public.user_permissions_for(bigint, uuid) to service_role;
    grant execute on function public.user_alias_slugs(text) to service_role;
  end if;
end
$grants$;

notify pgrst, 'reload schema';

commit;
