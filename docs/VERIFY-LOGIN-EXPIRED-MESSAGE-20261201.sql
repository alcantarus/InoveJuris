-- =============================================================================
-- VERIFY-LOGIN-EXPIRED-MESSAGE-20261201.sql
-- Leitura somente + rollback. Confere se o FORWARD foi aplicado corretamente.
-- Execute no SQL Editor do Supabase. Agent não executa nada que altere dados.
-- =============================================================================

begin;

with d as (
  select pg_get_functiondef('public.app_authenticate(text,text,text,text)'::regprocedure) as def
)
select
  -- posições relativas no corpo da função (apenas referência; não garante ordem real sem ler o PL/pgSQL)
  position('extensions.crypt' in def) as pos_senha,
  position('v_user.expiration_date' in def) as pos_expiracao,
  case when position('extensions.crypt' in def) > 0 and position('v_user.expiration_date' in def) > 0
         then position('extensions.crypt' in def) < position('v_user.expiration_date' in def)
         else false end as senha_antes_de_expiracao,
  -- mensagens esperadas
  def like '%Usuário com data de acesso expirada.%' as msg_expirada,
  def like '%account_expired%' as code_account_expired,
  def like '%Conta expirada%' as login_attempts_conta_expirada,
  def like '%invalid_credentials%' as mantém_invalid_credentials,
  def like '%rate_limited%' as mantém_rate_limited,
  def like '%E-mail ou senha inválidos.%' as mantém_genérico
from d;

-- Manual sanity checks (rodar os cenários abaixo após o FORWARD):
-- 1) expiration_date=null  → entra (success true)
-- 2) expiration_date futura → entra (success true)
-- 3) expiration_date = current_date → entra (success true, próprio dia)
-- 4) expiration_date passada + senha correta → success false, error='Usuário com data de acesso expirada.', code='account_expired'
-- 5) expiration_date passada + senha errada      → success false, error='E-mail ou senha inválidos.', code='invalid_credentials'
-- 6) ≥5 tentativas/10min                              → rate_limited
-- 7) e-mail inexistente                               → invalid_credentials

rollback;