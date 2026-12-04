CREATE OR REPLACE FUNCTION public.app_org_invite_member(p_session_id uuid, p_email text, p_role_key text, p_organization_id uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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

  -- Permite convidar para org explícita (UI seleciona org). Sem isso, o invite
  -- usa a org da sessão e pode vincular no org errado.
  if p_organization_id is not null then
    v_org := p_organization_id;
  end if;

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
$function$;
