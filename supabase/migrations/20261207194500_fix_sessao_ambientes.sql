-- ============================================================================
-- FORWARD - Sessão entre ambientes: fim do encerramento em massa e alinhamento
--            das tolerâncias de heartbeat
-- 07/12/2026
--
-- Achados CONFIRMADOS na definição viva do banco em 07/12/2026:
--   1. app_complete_login encerra TODAS as sessões do usuário a cada login,
--      sem filtro de ambiente:
--        update public.user_sessions set logout_at = now(), last_seen_at = now()
--         where user_id = v_user.id and logout_at is null;
--      -> entrar na homologação derruba a sessão aberta na produção
--         (e qualquer outro dispositivo/navegador).
--   2. _auth_session_payload tolera 20 min sem heartbeat, mas
--      _rls_session_valid tolera 90 s:
--      -> consultas de dados negadas pela RLS enquanto a API de sessão ainda
--         responde "válida" (telas vazias/403 após suspensão da aba).
--   3. O session_timeout configurável vai até 60 min (lib/session-timeout.ts),
--      mas o servidor derruba a sessão aos 20 min sem heartbeat
--      -> logout antes do tempo configurado.
--
-- Este script NÃO altera dados de negócio. Ele:
--   A. limita o encerramento em massa ao MESMO ambiente do novo login;
--   B. alinha as duas tolerâncias em 65 min (60 min configuráveis + 5 min de
--      margem), mantendo o teto absoluto de 12 h, a expiração do usuário e o
--      `exp` do JWT (10 min, validado pelo PostgREST) como limites reais.
--
-- app_heartbeat NÃO é alterado: a definição viva (07/12) já devolve
-- `'user', v_payload`, então o retry da rota já consegue ressincronizar o
-- ambiente. Observação: a migration do repositório ainda tem a versão antiga
-- (só { valid: true }) e não deve ser reaplicada por cima da viva.
--
-- Cada bloco tem GATE: se o texto esperado não estiver exatamente 1 vez na
-- definição viva, a transação inteira aborta sem alterar nada.
--
-- Executar no SQL Editor do Supabase.
-- Verificação: docs/VERIFY-FIX-SESSAO-AMBIENTES-20261207.sql
-- Rollback:    docs/ROLLBACK-FIX-SESSAO-AMBIENTES-20261207.sql
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- A) app_complete_login: o login de um ambiente não encerra o outro.
-- ---------------------------------------------------------------------------
do $do$
declare
  v_def text;
  v_old text := 'where user_id = v_user.id and logout_at is null;';
  v_new text := 'where user_id = v_user.id and logout_at is null and environment = p_environment;';
begin
  select pg_get_functiondef('public.app_complete_login(uuid,text,text,text)'::regprocedure)
    into v_def;

  if v_def is null then
    raise exception 'Gate A: app_complete_login não encontrada.';
  end if;

  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate A: esperava exatamente 1 encerramento em massa; definição viva diferente. Abortando.';
  end if;

  execute replace(v_def, v_old, v_new);
end
$do$;

-- ---------------------------------------------------------------------------
-- B) Tolerância de inatividade: uma única regra nas duas camadas.
--    _auth_session_payload: 20 min -> 65 min
-- ---------------------------------------------------------------------------
do $do$
declare
  v_def text;
  v_old text := 'interval ''20 minutes''';
  v_new text := 'interval ''65 minutes''';
begin
  select pg_get_functiondef('public._auth_session_payload(uuid,text)'::regprocedure)
    into v_def;

  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate B1: _auth_session_payload sem o intervalo de 20 min esperado. Abortando.';
  end if;

  execute replace(v_def, v_old, v_new);
end
$do$;

--    _rls_session_valid: 90 s -> 65 min (mesma regra da camada acima)
do $do$
declare
  v_def text;
  v_old text := 'interval ''90 seconds''';
  v_new text := 'interval ''65 minutes''';
begin
  select pg_get_functiondef('public._rls_session_valid()'::regprocedure)
    into v_def;

  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Gate B2: _rls_session_valid sem o intervalo de 90 s esperado. Abortando.';
  end if;

  execute replace(v_def, v_old, v_new);
end
$do$;

-- ---------------------------------------------------------------------------
-- (C removido) app_heartbeat já devolve o payload do usuário na definição viva,
-- então não há mudança a fazer aqui.
-- ---------------------------------------------------------------------------

commit;
