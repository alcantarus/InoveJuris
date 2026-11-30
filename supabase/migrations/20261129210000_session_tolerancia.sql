-- Sessao: aumenta a tolerancia do heartbeat de 10 para 20 minutos.
-- Cobre a suspensao do navegador em celular/tablet sem alterar as demais
-- regras de validacao (logout, ambiente, 12h, expiracao do usuario).
-- Equivale a docs/FORWARD-SESSION-TOLERANCIA-20261129.sql.

create or replace function public._auth_session_payload(
  p_session_id uuid,
  p_environment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_session public.user_sessions%rowtype;
  v_user public.users%rowtype;
begin
  if p_session_id is null then
    return null;
  end if;

  select * into v_session
  from public.user_sessions
  where id = p_session_id;

  if not found or v_session.logout_at is not null then
    return null;
  end if;

  if p_environment is not null and v_session.environment <> p_environment then
    return null;
  end if;

  -- Heartbeat a cada 20s. Tolerancia de 20 min cobre a suspensao do
  -- navegador em celular/tablet (app em segundo plano, tela bloqueada).
  if v_session.last_seen_at < now() - interval '20 minutes' then
    return null;
  end if;

  if v_session.login_at < now() - interval '12 hours' then
    return null;
  end if;

  select * into v_user
  from public.users
  where id = v_session.user_id;

  if not found then
    return null;
  end if;

  if v_user.expiration_date is not null and v_user.expiration_date < current_date then
    return null;
  end if;

  return public._auth_user_payload(v_user, v_session.id)
         || jsonb_build_object('environment', v_session.environment);
end;
$$;

revoke all on function public._auth_session_payload(uuid, text) from public;
grant execute on function public._auth_session_payload(uuid, text) to anon, authenticated;
