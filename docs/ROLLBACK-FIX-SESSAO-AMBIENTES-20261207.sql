-- ============================================================================
-- ROLLBACK - Sessão entre ambientes
-- 07/12/2026
--
-- Desfaz exatamente as três mudanças de
-- docs/FORWARD-FIX-SESSAO-AMBIENTES-20261207.sql, com o mesmo padrão de GATE:
-- se a definição viva não estiver no estado esperado, aborta sem alterar nada.
--
-- Executar no SQL Editor do Supabase.
-- ============================================================================

begin;

-- A) volta o encerramento em massa de todas as sessões no login.
do $do$
declare
  v_def text;
  v_old text := 'where user_id = v_user.id and logout_at is null and environment = p_environment;';
  v_new text := 'where user_id = v_user.id and logout_at is null;';
begin
  select pg_get_functiondef('public.app_complete_login(uuid,text,text,text)'::regprocedure)
    into v_def;

  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate A: app_complete_login não está no estado pós-FORWARD. Abortando.';
  end if;

  execute replace(v_def, v_old, v_new);
end
$do$;

-- B1) _auth_session_payload: 65 min -> 20 min.
do $do$
declare
  v_def text;
  v_old text := 'interval ''65 minutes''';
  v_new text := 'interval ''20 minutes''';
begin
  select pg_get_functiondef('public._auth_session_payload(uuid,text)'::regprocedure)
    into v_def;

  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate B1: _auth_session_payload não está no estado pós-FORWARD. Abortando.';
  end if;

  execute replace(v_def, v_old, v_new);
end
$do$;

-- B2) _rls_session_valid: 65 min -> 90 s.
do $do$
declare
  v_def text;
  v_old text := 'interval ''65 minutes''';
  v_new text := 'interval ''90 seconds''';
begin
  select pg_get_functiondef('public._rls_session_valid()'::regprocedure)
    into v_def;

  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate B2: _rls_session_valid não está no estado pós-FORWARD. Abortando.';
  end if;

  execute replace(v_def, v_old, v_new);
end
$do$;

-- (C removido) app_heartbeat não é alterado pelo FORWARD.

commit;
