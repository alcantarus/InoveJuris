-- Regra automatica para contas demo + campos administrativos de sessao.
--
-- 1) Helpers:
--    _user_session_limit(user)      = maior entre max_concurrent_sessions e 20
--                                     quando o usuario tem vinculo ativo com a
--                                     organizacao demo (senao 1).
--    _user_is_shared_account(user)  = is_shared_account OU vinculo ativo com a
--                                     organizacao demo.
-- 2) app_complete_login e as funcoes de encerramento de sessao usam os helpers.
-- 3) app_admin_save_user aceita max_concurrent_sessions e is_shared_account
--    (somente superadministrador).
--
-- Com isso, qualquer novo usuario vinculado a organizacao demo recebe as
-- regras de conta compartilhada sem configuracao manual.

create or replace function public._user_session_limit(p_user_id bigint)
returns integer
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce((
    select greatest(
      u.max_concurrent_sessions,
      case
        when coalesce(u.is_superadmin, false) then 1
        when exists (
          select 1
            from public.user_organizations uo
            join public.organizations o on o.id = uo.organization_id
           where uo.user_id = u.id
             and uo.is_active
             and o.is_demo
        ) then 20
        else 1
      end
    )
    from public.users u
    where u.id = p_user_id
  ), 1);
$$;

create or replace function public._user_is_shared_account(p_user_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce((
    select coalesce(u.is_shared_account, false)
        or (
          not coalesce(u.is_superadmin, false)
          and exists (
            select 1
              from public.user_organizations uo
              join public.organizations o on o.id = uo.organization_id
             where uo.user_id = u.id
               and uo.is_active
               and o.is_demo
          )
        )
    from public.users u
    where u.id = p_user_id
  ), false);
$$;

revoke all on function public._user_session_limit(bigint) from public;
revoke all on function public._user_is_shared_account(bigint) from public;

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



  -- Primeiro encerra sessoes ja expiradas (mesmas regras de _auth_session_payload).
  update public.user_sessions

  set logout_at = now(), last_seen_at = now()

  where user_id = v_user.id and logout_at is null and environment = p_environment

    and (last_seen_at < now() - interval '20 minutes' or login_at < now() - interval '12 hours');

  -- Depois respeita o limite de sessoes concorrentes do usuario (padrao 1).
  -- Contas compartilhadas (ex.: demonstracao) podem ter varias sessoes ativas.
  with abertas as (

    select id,

           row_number() over (order by login_at asc, id asc) as posicao,

           count(*) over () as total

      from public.user_sessions

     where user_id = v_user.id and logout_at is null and environment = p_environment

  )

  update public.user_sessions s

  set logout_at = now(), last_seen_at = now()

  from abertas a

  where s.id = a.id

    and a.posicao <= greatest(a.total - public._user_session_limit(v_user.id) + 1, 0);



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

    table_name, record_id, action, performed_by, environment, new_data, performed_at, session_id

  )

  values (

    'user_sessions', v_session_id::text, 'login', v_user.id, p_environment,

    jsonb_build_object('ip_address', p_ip, 'user_agent', v_ua, 'login_at', now()),

    now(), v_session_id

  );



  return jsonb_build_object(

    'success', true,

    'sessionId', v_session_id,

    'user', public._auth_user_payload(v_user, v_session_id) || jsonb_build_object('environment', p_environment)

  );

end;

$function$;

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
  if public._user_is_shared_account(v_user_id) then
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
  if public._user_is_shared_account(v_user_id) then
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
  if public._user_is_shared_account(v_user_id) then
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
  if public._user_is_shared_account(v_admin.id)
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
  v_max_sessions int := case
    when p_payload ? 'max_concurrent_sessions'
      then nullif(p_payload->>'max_concurrent_sessions', '')::int
    else null
  end;
  v_shared boolean := case
    when p_payload ? 'is_shared_account'
      then (p_payload->>'is_shared_account')::boolean
    else null
  end;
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
    if public._user_is_shared_account(v_existing.id)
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

  -- Limite de sessoes e conta compartilhada: somente superadministrador pode
  -- definir/mudar (inclusive para nao o proprio demo desligar suas travas).
  if not v_is_superadmin then
    if v_id is null then
      if coalesce(v_max_sessions, 1) <> 1 or coalesce(v_shared, false) then
        return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem definir limite de sessoes ou conta compartilhada.');
      end if;
    elsif (v_max_sessions is not null and v_max_sessions is distinct from v_existing.max_concurrent_sessions)
       or (v_shared is not null and v_shared is distinct from v_existing.is_shared_account) then
      return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem definir limite de sessoes ou conta compartilhada.');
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
      is_superadmin, expiration_date, created_by, updated_by,
      max_concurrent_sessions, is_shared_account
    )
    values (
      p_payload->>'name', lower(btrim(p_payload->>'email')),
      extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
      coalesce((p_payload->>'is_superadmin')::boolean, false),
      v_expiration, v_admin.id, v_admin.id,
      coalesce(v_max_sessions, 1), coalesce(v_shared, false)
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
      max_concurrent_sessions = coalesce(v_max_sessions, max_concurrent_sessions),
      is_shared_account = coalesce(v_shared, is_shared_account),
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
                    || jsonb_build_object(
                         'role_id', v_role_id_atual,
                         'max_concurrent_sessions', v_existing.max_concurrent_sessions,
                         'is_shared_account', v_existing.is_shared_account
                       );
  end if;
  v_new_payload := public._auth_user_payload(v_user)
                  || jsonb_build_object(
                       'role_id', coalesce(v_role_id, v_role_id_atual),
                       'max_concurrent_sessions', v_user.max_concurrent_sessions,
                       'is_shared_account', v_user.is_shared_account
                     );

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

