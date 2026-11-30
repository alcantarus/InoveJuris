-- FORWARD — Item 4 / estabilidade de sessao: tolerancia do heartbeat
-- Data: 29/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: _auth_session_payload passa a tolerar 20 minutos sem heartbeat
--   (antes: 10). Isso cobre a suspensao do navegador em celular/tablet.
-- O que NAO muda: nenhuma linha de user_sessions, nenhuma policy, nenhum
--   cookie, nenhuma regra de novo login (que continua encerrando as sessoes
--   anteriores do MESMO usuario).
-- Antes: sessao cai apos 10 min sem last_seen_at.
-- Depois: sessao cai apos 20 min sem last_seen_at.
-- Para desfazer: ROLLBACK-SESSION-TOLERANCIA-20261129.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_func_session_payload_20261129 as
select oid,
       proname,
       pg_get_functiondef(oid) as definicao
  from pg_proc
 where oid = 'public._auth_session_payload(uuid, text)'::regprocedure;

do $guard$
declare
  v_def text;
begin
  select definicao into v_def
    from public.backup_func_session_payload_20261129
   where proname = '_auth_session_payload';

  if v_def is null or v_def not like '%10 minutes%' then
    raise exception 'Abortado: definicao atual nao contem a janela de 10 minutos esperada.';
  end if;
end
$guard$;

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

commit;
