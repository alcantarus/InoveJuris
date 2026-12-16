-- ============================================================================
-- CORREÇÃO 22P02 no recebimento — VERIFICAÇÃO (somente leitura, 16/12/2026)
-- Substitui a versão anterior deste arquivo, que pressupunha ids UUID em
-- bank_accounts/financial_categories e abortou corretamente: no banco real
-- os dois ids são bigint, e a assinatura de app_receber_parcela_v2 está
-- certa. O UUID do erro vinha de p_user_id (id de sessão) sem conversão no
-- código — corrigido em lib/receber-parcela.ts, sem SQL.
-- Rode só para conferir: esperado p_account_id bigint, p_category_id
-- bigint, p_user_id bigint, p_idempotency_key text, p_organization_id uuid.
-- ============================================================================
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_receber_parcela_v2', 'app_cashflow_home')
 order by p.proname, argumentos;
