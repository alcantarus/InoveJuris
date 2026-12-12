-- Sessoes concorrentes por usuario (contas compartilhadas, ex.: demonstracao).
--
-- Antes: todo login encerrava todas as sessoes abertas do usuario no ambiente.
-- Agora: users.max_concurrent_sessions define quantas sessoes validas podem
-- coexistir (padrao 1, preservando o comportamento anterior). Contas
-- compartilhadas (ex.: demonstracao) recebem um limite maior.
--
-- app_complete_login passa a encerrar primeiro as sessoes expiradas
-- (heartbeat > 20 min ou login > 12h) e depois as mais antigas ate caber no
-- limite. O restante da funcao e identico ao que estava em producao.

alter table public.users
  add column if not exists max_concurrent_sessions integer not null default 1;

alter table public.users
  drop constraint if exists users_max_concurrent_sessions_check;

alter table public.users
  add constraint users_max_concurrent_sessions_check check (max_concurrent_sessions >= 1);

-- Conta de demonstracao: varios visitantes simultaneos.
update public.users
   set max_concurrent_sessions = 20
 where email = 'demo@inovejuris.com.br';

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

    and a.posicao <= greatest(a.total - greatest(coalesce(v_user.max_concurrent_sessions, 1), 1) + 1, 0);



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

