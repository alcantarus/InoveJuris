-- ============================================================================
-- FASE 2 LOTE 1 — VERIFY (somente leitura, 16/12/2026)
-- KPI do Fluxo de Caixa no banco (app_cashflow_home) + previstas 30 dias.
-- Rode ANTES do FORWARD e guarde a saída. Nenhum dado pessoal: definições
-- de funções, estrutura e contagens por environment+organization.
-- ============================================================================

-- 1) Definições vivas das RPCs financeiras (não estão versionadas no repo;
--    onde divergirem do plano, o banco vence).
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       p.prosecdef as security_definer,
       pg_get_functiondef(p.oid) as definicao
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_cashflow_home', 'app_cashflow_account_balances',
                     'app_cashflow_category_totals', 'get_financial_summary',
                     'rpc_receber_parcela_com_metodo',
                     'process_installment_estorno',
                     'process_contract_cancellation',
                     'create_process_deadline',
                     '_tenant_claim_organization_id', '_rls_environment',
                     'user_can')
 order by p.proname, argumentos;

-- 2) Colunas que a função usa (se faltar alguma, PARE e avise).
select table_name, column_name, data_type
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'financial_transactions'
         and column_name in ('date', 'type', 'amount', 'environment', 'organization_id', 'account_id'))
     or (table_name = 'bank_accounts'
         and column_name in ('current_balance', 'environment', 'organization_id'))
     or (table_name = 'installments'
         and column_name in ('amount', 'amountPaid', 'dueDate', 'status', 'type',
                             'contract_id', 'environment', 'organization_id'))
     or (table_name = 'contracts'
         and column_name in ('id', 'status', 'environment', 'organization_id')))
 order by table_name, column_name;

-- 3) Contagens por environment+organization (o que já passa do teto de 100).
select environment::text as environment, organization_id,
       count(*) as transacoes,
       count(*) filter (where date >= date_trunc('month', current_date)::date
                          and date <= current_date) as transacoes_mes
  from public.financial_transactions
 group by environment, organization_id
 order by environment, organization_id;

select environment::text as environment, organization_id, status,
       count(*) as parcelas
  from public.installments
 where status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado')
 group by environment, organization_id, status
 order by environment, organization_id, status;

-- 4) Slug de leitura do caixa existe? (FORWARD aborta se faltar.)
select slug from public.permissions where slug = 'cashflow.read';
