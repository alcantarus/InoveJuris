-- FORWARD — SEGURANÇA: proteger vínculo de superadmin contra não-superadmin
-- Data: 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Bug: um admin da organização (não-superadmin) conseguia revogar/alterar
-- vínculo de um superadmin global, porque as RPCs só protegiam "último admin
-- da empresa" por role_key, sem checar users.is_superadmin do alvo.
--
-- O que muda:
--   1) app_org_remove_member: bloqueia alvo superadmin para chamador não-superadmin.
--   2) app_org_update_member_role: idem.
--   3) app_org_invite_member: idem (reativação/convite não pode alterar superadmin).
--   4) app_unified_set_member_profile: idem.
--   5) app_unified_set_access: idem.
--   6) app_unified_replace_access: idem.
--   7) app_unified_access: expõe is_superadmin por membro (defesa em profundidade UI).
--
-- O que NÃO muda: políticas RLS, grants, flags, tabelas de negócio. Superadmin
-- continua podendo gerenciar; proteção de "último admin da empresa" mantida.
-- Para desfazer: ROLLBACK-SEGURANCA-SUPERADMIN-MEMBRO-20261202.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_seguranca_superadmin_membro_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  proname text not null,
  identity_args text not null,
  definicao text not null
);

do $bkp$
declare r record;
begin
  for r in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args,
           pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and (
         (p.proname = 'app_org_remove_member' and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_user_id bigint')
         or (p.proname = 'app_org_update_member_role' and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_user_id bigint, p_role_key text')
         or (p.proname = 'app_org_invite_member' and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_email text, p_role_key text')
         or (p.proname = 'app_unified_set_member_profile' and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_user_id bigint, p_organization_id uuid, p_role_id bigint')
         or (p.proname = 'app_unified_set_access' and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_user_id bigint, p_organization_id uuid, p_allow text[], p_deny text[]')
         or (p.proname = 'app_unified_replace_access' and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_user_id bigint, p_organization_id uuid, p_allow text[]')
         or (p.proname = 'app_unified_access' and pg_get_function_identity_arguments(p.oid) = 'p_session_id uuid, p_organization_id uuid')
       )
  loop
    if not exists (
      select 1 from public.backup_seguranca_superadmin_membro_20261202 b
       where b.proname = r.proname and b.identity_args = r.args
    ) then
      insert into public.backup_seguranca_superadmin_membro_20261202 (proname, identity_args, definicao)
      values (r.proname, r.args, r.def);
    end if;
  end loop;
end
$bkp$;

-- 1) app_org_remove_member
create or replace function public.app_org_remove_member(
  p_session_id uuid,
  p_user_id bigint
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_org uuid;
  v_env text;
  v_role_anterior text;
  v_admins integer;
  v_target_super boolean;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Organização ativa não encontrada.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_org
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select role_key into v_role_anterior
    from public.user_organizations
   where user_id = p_user_id and organization_id = v_org and is_active;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Membro não encontrado nesta empresa.');
  end if;

  select coalesce(u.is_superadmin, false) into v_target_super
    from public.users u
   where u.id = p_user_id;

  if coalesce(v_target_super, false) and not v_super then
    return jsonb_build_object(
      'success', false,
      'error', 'Somente superadministradores podem revogar o vínculo de um superadministrador.'
    );
  end if;

  -- Nao remover o ultimo admin (inclusive a si mesmo)
  if coalesce(v_role_anterior, '') = 'admin' then
    select count(*) into v_admins
      from public.user_organizations
     where organization_id = v_org and is_active and role_key = 'admin';

    if v_admins <= 1 then
      return jsonb_build_object(
        'success', false,
        'error', 'Não é possível remover o último administrador da empresa.'
      );
    end if;
  end if;

  update public.user_organizations
     set is_active = false
   where user_id = p_user_id and organization_id = v_org and is_active;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    old_data, new_data, performed_at, organization_id
  )
  values (
    'user_organizations', p_user_id::text, 'member_removed', v_caller,
    v_env,
    jsonb_build_object('role_key', v_role_anterior, 'is_active', true),
    jsonb_build_object('is_active', false),
    now(), v_org
  );

  return jsonb_build_object('success', true, 'user_id', p_user_id);
end;
$$;

-- 2) app_org_update_member_role
create or replace function public.app_org_update_member_role(
  p_session_id uuid,
  p_user_id bigint,
  p_role_key text
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_org uuid;
  v_env text;
  v_role_anterior text;
  v_admins integer;
  v_role text := lower(btrim(coalesce(p_role_key, '')));
  v_target_super boolean;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null or v_role not in ('admin','lawyer','assistant','viewer') then
    return jsonb_build_object('success', false, 'error', 'Organização ou cargo inválido.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_org
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select role_key into v_role_anterior
    from public.user_organizations
   where user_id = p_user_id and organization_id = v_org and is_active;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Membro não encontrado nesta empresa.');
  end if;

  select coalesce(u.is_superadmin, false) into v_target_super
    from public.users u
   where u.id = p_user_id;

  if coalesce(v_target_super, false) and not v_super then
    return jsonb_build_object(
      'success', false,
      'error', 'Somente superadministradores podem alterar o vínculo de um superadministrador.'
    );
  end if;

  -- Nao rebaixar o ultimo admin da empresa
  if coalesce(v_role_anterior, '') = 'admin' and v_role <> 'admin' then
    select count(*) into v_admins
      from public.user_organizations
     where organization_id = v_org and is_active and role_key = 'admin';

    if v_admins <= 1 then
      return jsonb_build_object(
        'success', false,
        'error', 'Não é possível rebaixar o último administrador da empresa.'
      );
    end if;
  end if;

  update public.user_organizations
     set role_key = v_role
   where user_id = p_user_id and organization_id = v_org and is_active;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    old_data, new_data, performed_at, organization_id
  )
  values (
    'user_organizations', p_user_id::text, 'member_role_changed', v_caller,
    v_env,
    jsonb_build_object('role_key', v_role_anterior),
    jsonb_build_object('role_key', v_role),
    now(), v_org
  );

  return jsonb_build_object('success', true, 'user_id', p_user_id, 'role_key', v_role);
end;
$$;

-- 3) app_org_invite_member (base: FORWARD-CORRECAO-CONVITE-20261201, + guarda superadmin alvo)
create or replace function public.app_org_invite_member(
  p_session_id uuid,
  p_email text,
  p_role_key text
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_org uuid;
  v_env text;
  v_target bigint;
  v_existe boolean;
  v_role_id bigint;
  v_nome_perfil text;
  v_role text := lower(btrim(coalesce(p_role_key, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_target_super boolean;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null or v_role not in ('admin','lawyer','assistant','viewer') then
    return jsonb_build_object('success', false, 'error', 'Organização ou cargo inválido.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_org
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  v_nome_perfil := case v_role
    when 'admin' then 'Administrador'
    when 'lawyer' then 'Advogado'
    when 'assistant' then 'Estagiário'
    when 'viewer' then 'Estagiário'
  end;

  select id into v_role_id
    from public.roles
   where lower(name) = lower(v_nome_perfil)
     and environment = v_env
   order by case when organization_id = v_org then 0 else 1 end
   limit 1;

  if v_role_id is null and v_role = 'lawyer' then
    select id into v_role_id
      from public.roles
     where lower(name) = lower('Estagiário')
       and environment = v_env
     order by case when organization_id = v_org then 0 else 1 end
     limit 1;
  end if;

  if v_role_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'Perfil legado não encontrado para o ambiente. Contate o administrador.'
    );
  end if;

  select id, coalesce(is_superadmin, false) into v_target, v_target_super
    from public.users where lower(email) = v_email;
  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'Usuário não encontrado. Cadastre-o em Usuários antes de convidar.'
    );
  end if;

  if coalesce(v_target_super, false) and not v_super then
    return jsonb_build_object(
      'success', false,
      'error', 'Somente superadministradores podem alterar o vínculo de um superadministrador.'
    );
  end if;

  select exists(
    select 1 from public.user_organizations
     where user_id = v_target and organization_id = v_org
  ) into v_existe;

  if v_existe then
    update public.user_organizations
       set is_active = true,
           role_key = v_role,
           role_id = v_role_id,
           invited_by = v_caller
     where user_id = v_target and organization_id = v_org and is_active = false;

    if not found then
      return jsonb_build_object('success', false, 'error', 'Este usuário já é membro ativo.');
    end if;
  else
    insert into public.user_organizations (user_id, organization_id, role_id, role_key, is_active, invited_by)
    values (v_target, v_org, v_role_id, v_role, true, v_caller);
  end if;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    new_data, performed_at, organization_id
  )
  values (
    'user_organizations', v_target::text, 'member_invited', v_caller,
    v_env,
    jsonb_build_object(
      'organization_id', v_org, 'role_key', v_role,
      'role_id', v_role_id, 'email', v_email
    ),
    now(), v_org
  );

  return jsonb_build_object('success', true, 'user_id', v_target, 'role_key', v_role);
end;
$$;

-- 4) app_unified_set_member_profile (base: FORWARD-PERFIL-VINCULO-20261201, + guarda superadmin alvo)
create or replace function public.app_unified_set_member_profile(
  p_session_id uuid,
  p_user_id bigint,
  p_organization_id uuid,
  p_role_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_super boolean;
  v_caller bigint;
  v_org uuid;
  v_env text;
  v_is_demo boolean;
  v_name text;
  v_target bigint;
  v_target_name text;
  v_role_key text;
  v_old_role bigint;
  v_old_key text;
  v_old_name text;
  v_admins integer;
  v_target_super boolean;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_caller := (v_payload->>'id')::bigint;

  select o.id,
         case when coalesce(o.is_demo, false) then 'test' else 'production' end,
         coalesce(o.is_demo, false)
    into v_org, v_env, v_is_demo
    from public.organizations o
   where o.id = p_organization_id;

  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Empresa não encontrada.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations uo
       where uo.user_id = v_caller
         and uo.organization_id = v_org
         and uo.is_active
         and uo.role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select lower(btrim(r.name)) into v_name
    from public.roles r
   where r.id = p_role_id;

  if v_name is null then
    return jsonb_build_object('success', false, 'error', 'Perfil não encontrado.');
  end if;

  select r.id, r.name into v_target, v_target_name
    from public.roles r
   where lower(btrim(r.name)) = v_name
     and r.environment = v_env
   order by case when r.organization_id = v_org then 0 else 1 end, r.id
   limit 1;

  if v_target is null then
    select r.id, r.name into v_target, v_target_name
      from public.roles r
     where lower(btrim(r.name)) = v_name
     order by case when r.environment = v_env then 0 else 1 end,
              case when r.organization_id = v_org then 0 else 1 end,
              r.id
     limit 1;
  end if;

  if v_target is null then
    return jsonb_build_object(
      'success', false,
      'error', 'Perfil não encontrado para o ambiente desta empresa.'
    );
  end if;

  v_role_key := case
    when v_name like '%administrador%' then 'admin'
    when v_name like '%advogado%' then 'lawyer'
    when v_name like '%estagi%' then 'assistant'
    else 'viewer'
  end;

  select uo.role_id, uo.role_key into v_old_role, v_old_key
    from public.user_organizations uo
   where uo.user_id = p_user_id
     and uo.organization_id = v_org
     and uo.is_active
   order by uo.id desc
   limit 1;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Membro não encontrado nesta empresa.');
  end if;

  select coalesce(u.is_superadmin, false) into v_target_super
    from public.users u
   where u.id = p_user_id;

  if coalesce(v_target_super, false) and not v_super then
    return jsonb_build_object(
      'success', false,
      'error', 'Somente superadministradores podem alterar o vínculo de um superadministrador.'
    );
  end if;

  select r.name into v_old_name from public.roles r where r.id = v_old_role;

  if coalesce(v_old_key, '') = 'admin' and v_role_key <> 'admin' then
    select count(*) into v_admins
      from public.user_organizations
     where organization_id = v_org and is_active and role_key = 'admin';

    if v_admins <= 1 then
      return jsonb_build_object(
        'success', false,
        'error', 'Não é possível rebaixar o último administrador da empresa.'
      );
    end if;
  end if;

  update public.user_organizations
     set role_id = v_target,
         role_key = v_role_key
   where user_id = p_user_id
     and organization_id = v_org
     and is_active;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment,
     old_data, new_data, performed_at, organization_id)
  values (
    'user_organizations', p_user_id::text, 'member_profile_changed', v_caller, v_env,
    jsonb_build_object('role_id', v_old_role, 'profile', v_old_name, 'role_key', v_old_key),
    jsonb_build_object('role_id', v_target, 'profile', v_target_name, 'role_key', v_role_key),
    now(), v_org
  );

  return jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'role_id', v_target,
    'role_key', v_role_key,
    'profile', v_target_name
  );
end;
$$;

-- 5) app_unified_set_access (base: FORWARD-MODULO-UNIFICADO-FASE2, + guarda superadmin alvo)
create or replace function public.app_unified_set_access(
  p_session_id uuid, p_user_id bigint, p_organization_id uuid,
  p_allow text[], p_deny text[]
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_super boolean; v_uid bigint; v_key text; v_n int := 0;
  v_target_super boolean;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean,false);
  v_uid := (v_payload->>'id')::bigint;
  if not v_super and not exists (
      select 1 from public.user_organizations
       where user_id=v_uid and organization_id=p_organization_id
         and is_active and role_key='admin') then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;

  select coalesce(u.is_superadmin, false) into v_target_super
    from public.users u where u.id = p_user_id;
  if coalesce(v_target_super, false) and not v_super then
    return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem alterar o acesso de um superadministrador.');
  end if;

  for v_key in select distinct unnest(coalesce(p_allow,'{}'::text[]) || coalesce(p_deny,'{}'::text[])) loop
    if not exists (select 1 from public.permissions where slug=v_key) then
      return jsonb_build_object('success',false,'error','Permissão desconhecida: '||v_key);
    end if;
  end loop;

  delete from public.user_permission_overrides o
   where o.user_id=p_user_id and o.organization_id=p_organization_id
     and o.permission_slug = any(coalesce(p_allow,'{}'::text[]) || coalesce(p_deny,'{}'::text[]));

  insert into public.user_permission_overrides (user_id,organization_id,permission_slug,allow,granted_by,reason)
  select p_user_id,p_organization_id,k,true,v_uid,'concedida pela UI unificada'
    from unnest(coalesce(p_allow,'{}'::text[])) k
  union all
  select p_user_id,p_organization_id,k,false,v_uid,'negada pela UI unificada'
    from unnest(coalesce(p_deny,'{}'::text[])) k;
  get diagnostics v_n = row_count;

  insert into public.audit_logs (table_name,record_id,action,performed_by,environment,new_data,performed_at)
  values ('user_permission_overrides',p_user_id::text,'access_overrides_saved',v_uid,
          public._rls_environment(),jsonb_build_object('organization_id',p_organization_id,
          'allow',p_allow,'deny',p_deny),now());

  return jsonb_build_object('success',true,'saved',v_n);
end;
$$;

-- 6) app_unified_replace_access (base: FORWARD-FASE3-HELPERS-20261201, + guarda superadmin alvo)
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
  v_target_super boolean;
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

  select coalesce(u.is_superadmin, false) into v_target_super
    from public.users u where u.id = p_user_id;
  if coalesce(v_target_super, false) and not v_super then
    return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem alterar o acesso de um superadministrador.');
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
end;
$$;

-- 7) app_unified_access (base: FORWARD-MODULO-UNIFICADO-FASE2, + is_superadmin no payload)
create or replace function public.app_unified_access(p_session_id uuid, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_super boolean; v_uid bigint; v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean,false);
  v_uid := (v_payload->>'id')::bigint;
  if not v_super and not exists (
      select 1 from public.user_organizations
       where user_id=v_uid and organization_id=p_organization_id
         and is_active and role_key='admin') then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;

  select jsonb_agg(jsonb_build_object(
           'user_id',u.id,'name',u.name,'email',u.email,
           'is_superadmin',coalesce(u.is_superadmin,false),
           'role_key',coalesce(uo.role_key,'viewer'),
           'profile',(select r.name from public.roles r where r.id=uo.role_id),
           'role_id',uo.role_id,
           'keys',coalesce((
             select jsonb_agg(p.slug order by p.slug)
               from public.role_permissions rp join public.permissions p on p.id=rp.permission_id
              where rp.role_id=uo.role_id),'[]'::jsonb),
           'overrides',coalesce((
             select jsonb_agg(jsonb_build_object('key',o.permission_slug,'allow',o.allow))
               from public.user_permission_overrides o
              where o.user_id=u.id and o.organization_id=p_organization_id),'[]'::jsonb)
         ) order by u.name)
    into v_result
    from public.user_organizations uo
    join public.users u on u.id=uo.user_id
   where uo.organization_id=p_organization_id and uo.is_active;

  return jsonb_build_object('success',true,'members',coalesce(v_result,'[]'::jsonb));
end;
$$;

-- Grants: preservar os grants existentes (idempotente)
revoke all on function public.app_org_remove_member(uuid, bigint) from public;
revoke all on function public.app_org_update_member_role(uuid, bigint, text) from public;
revoke all on function public.app_org_invite_member(uuid, text, text) from public;
revoke all on function public.app_unified_set_member_profile(uuid, bigint, uuid, bigint) from public, anon;
revoke all on function public.app_unified_set_access(uuid, bigint, uuid, text[], text[]) from public;
revoke all on function public.app_unified_replace_access(uuid, bigint, uuid, text[]) from public;
revoke all on function public.app_unified_access(uuid, uuid) from public;

grant execute on function public.app_org_remove_member(uuid, bigint) to authenticated;
grant execute on function public.app_org_update_member_role(uuid, bigint, text) to authenticated;
grant execute on function public.app_org_invite_member(uuid, text, text) to authenticated;
grant execute on function public.app_unified_set_member_profile(uuid, bigint, uuid, bigint) to authenticated;
grant execute on function public.app_unified_set_access(uuid, bigint, uuid, text[], text[]) to authenticated;
grant execute on function public.app_unified_replace_access(uuid, bigint, uuid, text[]) to authenticated;
grant execute on function public.app_unified_access(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
