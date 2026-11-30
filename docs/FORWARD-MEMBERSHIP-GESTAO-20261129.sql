-- FORWARD — Item 4 / Fase C: gestao de membros por empresa
-- Data: 29/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: cria 4 RPCs para listar, convidar, alterar cargo e revogar
--   membros da ORGANIZACAO ATIVA DA SESSAO.
-- O que NAO muda: nenhuma linha de user_organizations e alterada; nenhuma
--   policy de dominio e removida; a tela global /usuarios continua igual.
-- Decisoes adotadas (podem ser revistas): convite apenas para usuarios ja
--   cadastrados; ultimo admin nao pode ser rebaixado nem removido.
-- Antes: nao ha RPCs de gestao de membros.
-- Depois: admin da empresa gerencia vinculos da propria empresa.
-- Para desfazer: ROLLBACK-MEMBERSHIP-GESTAO-20261129.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

-- 1. Listar membros da empresa ativa
create or replace function public.app_org_members(p_session_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_org uuid;
  v_user_id bigint;
  v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_user_id := (v_payload->>'id')::bigint;

  select organization_id into v_org
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Organização ativa não encontrada.');
  end if;

  if not exists (
    select 1 from public.user_organizations
     where user_id = v_user_id and organization_id = v_org and is_active
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'user_id', u.id,
             'name', u.name,
             'email', u.email,
             'role_key', coalesce(uo.role_key, 'viewer'),
             'is_active', uo.is_active,
             'invited_by', uo.invited_by
           ) order by u.name
         )
    into v_result
    from public.user_organizations uo
    join public.users u on u.id = uo.user_id
   where uo.organization_id = v_org;

  return jsonb_build_object(
    'success', true,
    'organization_id', v_org,
    'members', coalesce(v_result, '[]'::jsonb)
  );
end;
$$;

-- 2. Convidar (vincular) um usuario existente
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
  v_org uuid;
  v_env text;
  v_target bigint;
  v_existe boolean;
  v_role text := lower(btrim(coalesce(p_role_key, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null or v_role not in ('admin','lawyer','assistant','viewer') then
    return jsonb_build_object('success', false, 'error', 'Organização ou cargo inválido.');
  end if;

  if not (
    coalesce((v_payload->>'is_superadmin')::boolean, false)
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_org
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select id into v_target from public.users where lower(email) = v_email;
  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'Usuário não encontrado. Cadastre-o em Usuários antes de convidar.'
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
           invited_by = v_caller
     where user_id = v_target and organization_id = v_org and is_active = false;

    if not found then
      return jsonb_build_object('success', false, 'error', 'Este usuário já é membro ativo.');
    end if;
  else
    insert into public.user_organizations (user_id, organization_id, role_key, is_active, invited_by)
    values (v_target, v_org, v_role, true, v_caller);
  end if;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    new_data, performed_at, organization_id
  )
  values (
    'user_organizations', v_target::text, 'member_invited', v_caller,
    v_env,
    jsonb_build_object('organization_id', v_org, 'role_key', v_role, 'email', v_email),
    now(), v_org
  );

  return jsonb_build_object('success', true, 'user_id', v_target, 'role_key', v_role);
end;
$$;

-- 3. Alterar cargo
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
  v_org uuid;
  v_env text;
  v_role_anterior text;
  v_admins integer;
  v_role text := lower(btrim(coalesce(p_role_key, '')));
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null or v_role not in ('admin','lawyer','assistant','viewer') then
    return jsonb_build_object('success', false, 'error', 'Organização ou cargo inválido.');
  end if;

  if not (
    coalesce((v_payload->>'is_superadmin')::boolean, false)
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

-- 4. Revogar vinculo (marca inativo; nao apaga a linha)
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
  v_org uuid;
  v_env text;
  v_role_anterior text;
  v_admins integer;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Organização ativa não encontrada.');
  end if;

  if not (
    coalesce((v_payload->>'is_superadmin')::boolean, false)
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

revoke all on function public.app_org_members(uuid) from public;
revoke all on function public.app_org_invite_member(uuid, text, text) from public;
revoke all on function public.app_org_update_member_role(uuid, bigint, text) from public;
revoke all on function public.app_org_remove_member(uuid, bigint) from public;

grant execute on function public.app_org_members(uuid) to authenticated;
grant execute on function public.app_org_invite_member(uuid, text, text) to authenticated;
grant execute on function public.app_org_update_member_role(uuid, bigint, text) to authenticated;
grant execute on function public.app_org_remove_member(uuid, bigint) to authenticated;

commit;
