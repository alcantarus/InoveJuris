-- ============================================================================
-- FASE 2 LOTE 2B — VERIFY (somente leitura, 16/12/2026) — item 2.2
-- Estorno de pagamento específico, voltando para a conta original.
-- Rode ANTES e DEPOIS do FORWARD. Nenhum dado pessoal: definições de
-- funções, estrutura e contagens por environment+organization.
-- ============================================================================

-- 1) Definições vivas das funções de estorno atuais e da nova (se aplicada).
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_get_functiondef(p.oid) as definicao
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('process_installment_estorno',
                     'process_installment_estorno_colapso',
                     'app_estornar_pagamento_v2')
 order by p.proname, argumentos;

-- 2) Colunas reais das tabelas envolvidas (o FORWARD aborta se faltar alguma).
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('payments', 'installments', 'financial_transactions',
                      'contracts', 'bank_accounts')
 order by table_name, ordinal_position;

-- 3) Reversões já gravadas e pagamentos já estornados, por escopo.
select environment, organization_id,
       count(*) filter (where type = 'reversal') as reversoes,
       count(distinct reverses_payment_id) filter (where type = 'reversal') as pagamentos_estornados
  from public.payments
 group by environment, organization_id
 order by environment, organization_id;

-- 4) Pagamentos duplicados de reversão do mesmo original (deve ser 0 grupos).
select environment, organization_id, count(*) as grupos_reversao_dupla
  from (
    select environment, organization_id
      from public.payments
     where type = 'reversal' and reverses_payment_id is not null
     group by environment, organization_id, reverses_payment_id
    having count(*) > 1
  ) d
 group by environment, organization_id
 order by environment, organization_id;

-- 5) Estado pós-FORWARD: tabela de chaves, vínculo da transação e função nova.
select to_regclass('public.app_idempotency_keys') as tabela_chaves,
       to_regprocedure('public.app_estornar_pagamento_v2(bigint,text,boolean,bigint,text,text,uuid)') is not null as funcao_v2_existe;
select count(*) as colunas_vinculo
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'payments' and column_name = 'reverses_payment_id')
     or (table_name = 'financial_transactions' and column_name = 'reverses_payment_id'));
