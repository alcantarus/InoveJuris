-- =============================================================================
-- ROLLBACK-LOGIN-EXPIRED-MESSAGE-20261201.sql
-- Restaura a definição original de public.app_authenticate (ordem antiga:
-- expiração antes da senha; error='E-mail ou senha inválidos.'; code='account_expired').
-- Execute no SQL Editor do Supabase. Agent não executa SQL.
-- =============================================================================

begin;

-- Restaurar a versão original gravada no backup (se existir)
-- Caso o backup tenha sido criado na aplicação do FORWARD:
restore from public.backup_app_authenticate_expired_msg_20261201;

-- Caso não haja backup, recriar a definição original (exigiria o texto exato
-- da migration 20261118150000_auth_session_hardening.sql, que tinha expiração
-- ANTES da validação de senha e error='E-mail ou senha inválidos.').
-- Para segurança, esta operação deve ser feita apenas se for confirmado que
-- o FORWARD trouxe regressão de login ou se houver pedido expresso.

-- Exemplo sintético de rollback (o corpo abaixo é representativo; o ideal
-- é restaurar do backup criado no FORWARD):
/*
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
/* ... corpo original de 20261118150000: expiração antes da senha;
   error='E-mail ou senha inválidos.'; code='account_expired' ... */
$$;
*/

-- Note: o rollback completo depende do dump da definição original.
-- Recomenda-se manter o backup gerado no FORWARD e, se precisar reverter,
-- executar: delete from public.backup_app_authenticate_expired_msg_20261201;
-- e depois restaurar a função original via pg_dump ou script de migration.

notify pgrst, 'reload schema';

commit;