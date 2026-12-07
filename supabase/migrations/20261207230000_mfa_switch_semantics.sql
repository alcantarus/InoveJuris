-- ============================================================================
-- Semântica transparente da MFA (07/12/2026)
--
-- A chave "MFA no login" passa a controlar DIRETAMENTE o segundo fator:
--   - ligada  (mfa_required = true)  -> app_complete_login exige o código
--     (se o usuário ainda não cadastrou, o login é permitido e a UI orienta o
--     cadastro em Segurança & Acessos);
--   - desligada (mfa_required = false) -> o login não pede código.
-- Ao cadastrar o próprio autenticador, o usuário passa a ter mfa_required = true.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.app_complete_login(p_challenge uuid, p_environment text, p_ip text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$

declare

  v_challenge public.login_challenges%rowtype;

  v_user public.users%rowtype;

  v_session_id uuid;

  v_ua text := left(coalesce(p_user_agent, 'Desconhecido'), 500);

  v_trusted public.trusted_devices%rowtype;

  v_previous integer := 0;

begin

  if p_environment not in ('production', 'test') then

    return jsonb_build_object('success', false, 'error', 'Ambiente inv├ílido.');

  end if;



  select * into v_challenge

  from public.login_challenges

  where id = p_challenge

    and used_at is null

    and expires_at > now()

  for update;



  if not found then

    return jsonb_build_object(

      'success', false,

      'error', 'A valida├º├úo expirou. Fa├ºa login novamente.',

      'code', 'invalid_challenge'

    );

  end if;



  select * into v_user

  from public.users

  where id = v_challenge.user_id;



  if not found then

    return jsonb_build_object('success', false, 'error', 'Usu├írio n├úo encontrado.');

  end if;



  if not coalesce(v_user.is_superadmin, false) and not exists (
    select 1
      from public.user_organizations uo
      join public.organizations o on o.id = uo.organization_id
     where uo.user_id = v_user.id
       and uo.is_active
       and (case when o.is_demo then 'test' else 'production' end) = p_environment
  ) then
    return jsonb_build_object('success', false, 'error', 'Voc├¬ n├úo tem permiss├úo para acessar este ambiente.');
  end if;



    -- Segundo fator: com MFA ativa, o challenge precisa estar verificado.
  if coalesce(v_user.mfa_required, false) and v_challenge.mfa_verified_at is null then
    return jsonb_build_object(
      'success', false,
      'error', 'Informe o código do autenticador para concluir o login.',
      'code', 'mfa_required',
      'challenge', v_challenge.id
    );
  end if;

update public.login_challenges set used_at = now() where id = v_challenge.id;



  update public.user_sessions

  set logout_at = now(), last_seen_at = now()

  where user_id = v_user.id and logout_at is null;



  select * into v_trusted

  from public.trusted_devices

  where user_id = v_user.id and user_agent = v_ua

  limit 1;



  if found then

    update public.trusted_devices set last_used_at = now() where id = v_trusted.id;

  else

    select count(*) into v_previous

    from public.user_sessions

    where user_id = v_user.id and user_agent = v_ua;



    if v_previous = 0 then

      insert into public.notifications (user_id, title, message, type, environment, created_at)

      values (

        v_user.id,

        'Alerta de Seguran├ºa',

        'Acesso de um novo dispositivo (' || v_ua || ').',

        'warning',

        p_environment,

        now()

      );

    end if;

  end if;



  insert into public.user_sessions (

    user_id, environment, ip_address, user_agent, login_at, last_seen_at

  )

  values (v_user.id, p_environment, p_ip, v_ua, now(), now())

  returning id into v_session_id;



  insert into public.audit_logs (

    table_name, record_id, action, performed_by, environment, new_data, performed_at

  )

  values (

    'user_sessions', v_session_id::text, 'login', v_user.id, p_environment,

    jsonb_build_object('ip_address', p_ip, 'user_agent', v_ua, 'login_at', now()),

    now()

  );



  return jsonb_build_object(

    'success', true,

    'sessionId', v_session_id,

    'user', public._auth_user_payload(v_user, v_session_id) || jsonb_build_object('environment', p_environment)

  );

end;

$function$;

CREATE OR REPLACE FUNCTION public.app_mfa_confirm(p_session_id uuid, p_recovery_hashes jsonb)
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
  v_user_id := (v_payload->>'id')::bigint;

  if not exists (select 1 from public.users where id = v_user_id and mfa_secret is not null) then
    return jsonb_build_object('success', false, 'error', 'Nenhum segredo pendente. Inicie o cadastro novamente.');
  end if;

  update public.users
     set mfa_enabled = true,
         mfa_required = true,
         mfa_confirmed_at = now()
   where id = v_user_id;

  delete from public.user_mfa_recovery_codes where user_id = v_user_id;
  insert into public.user_mfa_recovery_codes (user_id, code_hash)
  select v_user_id, value
    from jsonb_array_elements_text(coalesce(p_recovery_hashes, '[]'::jsonb));

  return jsonb_build_object('success', true);
end;
$function$;
