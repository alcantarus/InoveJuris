-- Travas de conta compartilhada (ex.: usuario de demonstracao).
--
-- is_shared_account = true impede que o proprio usuario:
--   - encerre sessoes dos demais visitantes (logout geral, terminate others,
--     terminate my session, terminate via painel admin);
--   - troque a propria senha ou e-mail pelo painel administrativo.
-- O superadmin continua podendo trocar a senha e encerrar sessoes.
--
-- As funcoes abaixo sao identicas as de producao, com os guardas inseridos.

alter table public.users
  add column if not exists is_shared_account boolean not null default false;

update public.users
   set is_shared_account = true
 where email = 'demo@inovejuris.com.br';

CREATE OR REPLACE FUNCTION public.app_logout_all_user_sessions(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user_id bigint;
begin
  select user_id into v_user_id
  from public.user_sessions
  where id = p_session_id and logout_at is null;

  if not found then
    return jsonb_build_object('success', false);
  end if;

  -- Conta compartilhada (ex.: demonstracao): nao pode encerrar as sessoes
  -- dos demais. O superadmin faz isso pelo painel administrativo.
  if exists (
    select 1 from public.users where id = v_user_id and is_shared_account
  ) then
    return jsonb_build_object(
      'success', false,
      'error', 'Conta compartilhada: encerre apenas a sua sessao (sair).'
    );
  end if;

  update public.user_sessions
  set logout_at = now(), last_seen_at = now()
  where user_id = v_user_id and logout_at is null;

  return jsonb_build_object('success', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.app_terminate_my_session(p_session_id uuid, p_target_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_payload jsonb;
  v_user_id bigint;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  if p_target_session_id is null then
    return jsonb_build_object('success', false, 'error', 'Sessão alvo inválida.');
  end if;

  if p_target_session_id = p_session_id then
    return jsonb_build_object('success', false, 'error', 'A sessão atual não pode ser encerrada por aqui.');
  end if;

  v_user_id := (v_payload->>'id')::bigint;

  -- Conta compartilhada: nao encerra sessoes de outros visitantes.
  if exists (
    select 1 from public.users where id = v_user_id and is_shared_account
  ) then
    return jsonb_build_object('success', false, 'error', 'Conta compartilhada: nao e possivel encerrar outras sessoes.');
  end if;

  update public.user_sessions
     set logout_at = now(),
         last_seen_at = now()
   where id = p_target_session_id
     and user_id = v_user_id
     and logout_at is null;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Sessão não encontrada ou já encerrada.');
  end if;

  return jsonb_build_object('success', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.app_terminate_other_sessions(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_payload jsonb;
  v_user_id bigint;
  v_count int := 0;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_user_id := (v_payload->>'id')::bigint;

  -- Conta compartilhada: nao encerra sessoes de outros visitantes.
  if exists (
    select 1 from public.users where id = v_user_id and is_shared_account
  ) then
    return jsonb_build_object('success', false, 'error', 'Conta compartilhada: nao e possivel encerrar outras sessoes.');
  end if;

  update public.user_sessions
     set logout_at = now(),
         last_seen_at = now()
   where user_id = v_user_id
     and logout_at is null
     and id <> p_session_id;

  get diagnostics v_count = row_count;

  return jsonb_build_object('success', true, 'count', v_count);
end;
$function$;

CREATE OR REPLACE FUNCTION public.app_admin_terminate_session(p_session_id uuid, p_target_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_admin public.users%rowtype;
begin
  v_admin := public._auth_require_admin(p_session_id);

  -- Conta compartilhada: nao encerra sessoes dos demais visitantes da mesma
  -- conta; o superadmin continua podendo pelo painel.
  if exists (select 1 from public.users where id = v_admin.id and is_shared_account)
     and exists (select 1 from public.user_sessions where id = p_target_session_id and user_id = v_admin.id) then
    return jsonb_build_object('success', false, 'error', 'Conta compartilhada: peca a um superadministrador para encerrar as sessoes.');
  end if;

  if not coalesce(v_admin.is_superadmin, false) and not exists (
    select 1
      from public.user_sessions s
      join public.user_organizations uo
        on uo.user_id = s.user_id and uo.is_active
     where s.id = p_target_session_id
       and uo.organization_id = (select organization_id from public.user_sessions where id = p_session_id)
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  update public.user_sessions
  set logout_at = now(), last_seen_at = now()
  where id = p_target_session_id and logout_at is null;

  return jsonb_build_object('success', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.app_admin_save_user(p_session_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_admin public.users%rowtype;
  v_existing public.users%rowtype;
  v_user public.users%rowtype;
  v_id bigint := nullif(p_payload->>'id', '')::bigint;
  v_password text := nullif(p_payload->>'password', '');
  v_role_id bigint := nullif(p_payload->>'role_id', '')::bigint;
  v_expiration date := case
    when p_payload ? 'expiration_date' and nullif(p_payload->>'expiration_date', '') is not null
      then (p_payload->>'expiration_date')::date
    else null
  end;
  v_is_superadmin boolean;
  v_old_payload jsonb := '{}'::jsonb;
  v_new_payload jsonb;
  v_changed_fields jsonb;
  v_role_id_atual bigint;
begin
  v_admin := public._auth_require_admin(p_session_id);

  if v_password is not null and (
       length(v_password) < 12
       or v_password !~ '[A-Za-z]'
       or v_password !~ '[0-9]'
     ) then
    return jsonb_build_object('success', false, 'error', 'A senha deve ter ao menos 12 caracteres, incluindo letras e números.');
  end if;
  v_is_superadmin := coalesce(v_admin.is_superadmin, false);

  if v_id is not null then
    select * into v_existing from public.users where id = v_id;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Usuário não encontrado.');
    end if;

    -- Conta compartilhada (ex.: demonstracao): somente superadmin altera
    -- senha ou e-mail, para ninguem trancar os demais visitantes.
    if coalesce(v_existing.is_shared_account, false)
       and not coalesce(v_admin.is_superadmin, false)
       and (
         v_password is not null
         or lower(coalesce(btrim(p_payload->>'email'), '')) is distinct from lower(coalesce(v_existing.email, ''))
       ) then
      return jsonb_build_object('success', false, 'error', 'Conta compartilhada: somente um superadministrador pode alterar senha ou e-mail.');
    end if;

    if coalesce(v_existing.is_superadmin, false) and not v_is_superadmin then
      return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem alterar um superadministrador.');
    end if;
  end if;

  -- Um administrador comum não pode criar/promover superadministradores
  -- nem concedir as permissões administrativas/sensíveis.
  if not v_is_superadmin then
    if coalesce((p_payload->>'is_superadmin')::boolean, false) then
      return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem conceder privilégios de superadministrador.');
    end if;
    if v_role_id is not null and exists (
      select 1 from public.roles where id = v_role_id and name = 'Administrador'
    ) then
      return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem atribuir o perfil Administrador.');
    end if;
  end if;

  if v_password is not null and length(v_password) < 10 then
    return jsonb_build_object('success', false, 'error', 'A senha deve ter no mínimo 10 caracteres.');
  end if;

  if v_id is null then
    if v_password is null then
      return jsonb_build_object('success', false, 'error', 'A senha é obrigatória para novos usuários.');
    end if;

    insert into public.users (
      name, email, password,
      is_superadmin, expiration_date, created_by, updated_by
    )
    values (
      p_payload->>'name', lower(btrim(p_payload->>'email')),
      extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
      coalesce((p_payload->>'is_superadmin')::boolean, false),
      v_expiration, v_admin.id, v_admin.id
    )
    returning * into v_user;
  else
    update public.users set
      name = p_payload->>'name',
      email = lower(btrim(p_payload->>'email')),
      password = case when v_password is null then password
                      else extensions.crypt(v_password, extensions.gen_salt('bf', 10)) end,
      is_superadmin = case
        when coalesce(v_existing.is_superadmin, false) then true
        else coalesce((p_payload->>'is_superadmin')::boolean, false)
      end,
      expiration_date = v_expiration,
      updated_by = v_admin.id
    where id = v_id
    returning * into v_user;
  end if;

  if v_role_id is not null then
    delete from public.user_roles where user_id = v_user.id;
    insert into public.user_roles (user_id, role_id, environment, created_by, updated_by)
    values (v_user.id, v_role_id, case when lower(btrim(coalesce(p_payload->>'environment',''))) in ('production','test') then lower(btrim(p_payload->>'environment','')) else 'test' end, v_admin.id, v_admin.id);
  end if;

  -- Auditoria da diferença efetiva de permissões.
  if v_id is not null then
    select ur.role_id into v_role_id_atual
    from public.user_roles ur
    where ur.user_id = v_existing.id
    order by ur.id
    limit 1;
    v_old_payload := public._auth_user_payload(v_existing)
                    || jsonb_build_object('role_id', v_role_id_atual);
  end if;
  v_new_payload := public._auth_user_payload(v_user)
                  || jsonb_build_object('role_id', coalesce(v_role_id, v_role_id_atual));

  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  into v_changed_fields
  from jsonb_each(v_new_payload) e
  where v_old_payload -> e.key is distinct from e.value;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    old_data, new_data, changed_fields, performed_at
  )
  values (
    'users', v_user.id::text, case when v_id is null then 'INSERT' else 'UPDATE' end,
    v_admin.id, case when lower(btrim(coalesce(p_payload->>'environment',''))) in ('production','test') then lower(btrim(p_payload->>'environment','')) else 'test' end,
    v_old_payload, v_new_payload, v_changed_fields, now()
  );

  return jsonb_build_object('success', true, 'user', public._auth_user_payload(v_user));
end;
$function$;

