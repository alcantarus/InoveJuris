-- ============================================================================
-- FASE 2 LOTE 2 — VERIFY (somente leitura, 16/12/2026)
-- Item 2.1: recebimento sem duplicidade. Rode ANTES e DEPOIS do FORWARD.
-- Despeja a RPC viva atual, colunas reais e contagens por
-- environment+organization. Nenhum dado pessoal: só estrutura e contagens.
-- ============================================================================

-- 1) Definição viva da RPC atual e da nova (se já aplicada).
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_get_functiondef(p.oid) as definicao
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('rpc_receber_parcela_com_metodo', 'app_receber_parcela_v2')
 order by p.proname, argumentos;

-- 2) Colunas reais das tabelas envolvidas (o FORWARD aborta se faltar alguma).
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('installments', 'payments', 'financial_transactions',
                      'contracts', 'bank_accounts', 'financial_categories')
 order by table_name, ordinal_position;

-- 3) Parcelas recebidas acima do valor (excedente histórico), por escopo.
select environment, organization_id, count(*) as parcelas_acima_do_valor,
       coalesce(sum("amountPaid" - amount), 0) as excedente_total
  from public.installments
 where "amountPaid" > amount + 0.005
 group by environment, organization_id
 order by environment, organization_id;

-- 4) Pagamentos possivelmente duplicados: mesmo dia, valor, conta e parcela.
select environment, organization_id, count(*) as grupos_duplicados
  from (
    select environment, organization_id
      from public.payments
     group by environment, organization_id, installment_id, payment_date, amount, account_id
    having count(*) > 1
  ) d
 group by environment, organization_id
 order by environment, organization_id;

-- 5) Estado pós-FORWARD: tabela de chaves, colunas de excedente e função nova.
select to_regclass('public.app_idempotency_keys') as tabela_chaves,
       to_regprocedure('public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)') is not null as funcao_v2_existe;
select count(*) as colunas_excedente
  from information_schema.columns
 where table_schema = 'public' and table_name = 'installments'
   and column_name in ('is_excess', 'excess_of_payment_id', 'excess_of_installment_id');
