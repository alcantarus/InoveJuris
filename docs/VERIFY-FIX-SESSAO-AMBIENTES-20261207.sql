-- ============================================================================
-- VERIFY - Sessão entre ambientes (somente leitura)
-- 07/12/2026
--
-- Roda depois de docs/FORWARD-FIX-SESSAO-AMBIENTES-20261207.sql.
-- Esperado: situacao = 'OK' em todas as linhas.
-- Nenhuma escrita: apenas lê pg_proc e user_sessions.
-- ============================================================================

with f as (
  select
    pg_get_functiondef('public.app_complete_login(uuid,text,text,text)'::regprocedure) as login_def,
    pg_get_functiondef('public._auth_session_payload(uuid,text)'::regprocedure)          as payload_def,
    pg_get_functiondef('public._rls_session_valid()'::regprocedure)                      as rls_def,
    pg_get_functiondef('public.app_heartbeat(uuid,text)'::regprocedure)                  as hb_def
)
select 'A. login nao encerra sessoes de outro ambiente' as check,
       case when login_def like '%logout_at is null and environment = p_environment%'
            then 'OK' else 'FALHA' end as situacao
from f
union all
select 'B1. _auth_session_payload com tolerancia de 65 min',
       case when payload_def like '%interval ''65 minutes''%'
             and payload_def not like '%interval ''20 minutes''%'
            then 'OK' else 'FALHA' end
from f
union all
select 'B2. _rls_session_valid com tolerancia de 65 min',
       case when rls_def like '%interval ''65 minutes''%'
             and rls_def not like '%interval ''90 seconds''%'
            then 'OK' else 'FALHA' end
from f
union all
select 'C. app_heartbeat devolve o payload do usuario (inalterado)',
       case when hb_def like '%''user'', v_payload%'
            then 'OK' else 'FALHA' end
from f;

-- Contexto: sessões das últimas 24 h (para correlacionar logouts).
select id,
       user_id,
       environment,
       organization_id,
       login_at,
       last_seen_at,
       logout_at,
       now() - last_seen_at as desde_ultimo_sinal
  from public.user_sessions
 where login_at > now() - interval '24 hours'
 order by login_at desc
 limit 30;
