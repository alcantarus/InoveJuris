-- =============================================================================
-- FORWARD-LOGIN-EXPIRED-MESSAGE-20261201.sql
-- Aplicação recomendada: reordena app_authenticate (senha antes de expiração),
-- corrige error/code e insere login_attempts com reason='Conta expirada'.
-- Execute no SQL Editor do Supabase (user/anon). Agent não executa SQL.
-- =============================================================================

begin;

-- backup da definição anterior (apenas no banco, nada colado no chat)
create table if not exists public.backup_app_authenticate_expired_msg_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  definicao text not null
);
insert into public.backup_app_authenticate_expired_msg_20261201 (definicao)
select pg_get_functiondef('public.app_authenticate(text,text,text,text)'::regprocedure)
where not exists (select 1 from public.backup_app_authenticate_expired_msg_20261201);

create or replace function public.app_authenticate(
  p_email text,
  p_password text,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_user public.users%rowtype;
  v_hash text;
  v_attempts integer := 0;
  v_challenge uuid;
  v_generic jsonb := jsonb_build_object(
    'success', false,
    'error', 'E-mail ou senha inválidos.',
    'code', 'invalid_credentials'
  );
begin
  delete from public.login_challenges where created_at < now() - interval '1 day';

  if v_email = '' or length(v_email) > 254 or p_password is null
     or length(p_password) < 1 or length(p_password) > 200 then
    return v_generic;
  end if;

  select count(*) into v_attempts
  from public.login_attempts
  where lower(coalesce(email, '')) = v_email
    and attempted_at > now() - interval '10 minutes';
  if v_attempts >= 5 then
    return jsonb_build_object(
      'success', false,
      'error', 'Muitas tentativas de acesso. Tente novamente em 10 minutos.',
      'code', 'rate_limited'
    );
  end if;

  select * into v_user from public.users where lower(email) = v_email;
  if not found then
    insert into public.login_attempts (email, ip_address, user_agent, reason, attempted_at)
    values (v_email, p_ip, left(coalesce(p_user_agent, ''), 500), 'Credenciais inválidas', now());
    return v_generic;
  end if;

  -- (1) SENHA PRIMEIRO -- validate bcrypt hash
  v_hash := public._auth_normalize_bcrypt(v_user.password);
  if v_hash is null or extensions.crypt(p_password, v_hash) is distinct from v_hash then
    insert into public.login_attempts (email, ip_address, user_agent, reason, attempted_at)
    values (v_email, p_ip, left(coalesce(p_user_agent, ''), 500), 'Senha inválida', now());
    return v_generic;
  end if;

  -- (2) EXPIRAÇÃO SÓ DEPOIS DE CREDENCIAL VÁLIDA --
  if v_user.expiration_date is not null and v_user.expiration_date < current_date then
    insert into public.login_attempts (email, ip_address, user_agent, reason, attempted_at)
    values (v_email, p_ip, left(coalesce(p_user_agent, ''), 500), 'Conta expirada', now());
    return jsonb_build_object(
      'success', false,
      'error', 'Usuário com data de acesso expirada.',
      'code', 'account_expired'
    );
  end if;

  insert into public.login_challenges (user_id, expires_at, ip_address, user_agent)
  values (v_user.id, now() + interval '5 minutes', p_ip, left(coalesce(p_user_agent, ''), 500))
  returning id into v_challenge;

  return jsonb_build_object(
    'success', true,
    'challenge', v_challenge,
    'user', public._auth_user_payload(v_user)
  );
end;
$$;

revoke all on function public.app_authenticate(text, text, text, text) from public;
grant execute on function public.app_authenticate(text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;