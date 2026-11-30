-- ROLLBACK — Item 4 / estabilidade de sessao
-- Restaura a definicao VIVA original: tolerancia de 90 segundos
-- (confirmada por pg_get_functiondef em 29/11).
-- Nao altera dados de user_sessions nem qualquer outra funcao.
-- O backup em public.backup_func_session_payload_20261129 e preservado.

begin;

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

  -- Heartbeat a cada 20s; 90s de tolerancia cobrem pausas curtas no celular
  -- sem deixar uma sessao orfa por minutos apos o fechamento da aba.
  if v_session.last_seen_at < now() - interval '90 seconds' then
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

commit;
