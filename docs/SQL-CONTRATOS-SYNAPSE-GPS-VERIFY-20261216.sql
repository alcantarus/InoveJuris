-- ============================================================================
-- CONTRATOS SYNAPSE + GPS PLUS — VERIFY (16/12/2026) — SOMENTE LEITURA
-- Rode ANTES do FORWARD (para ver o estado atual) e DEPOIS (para conferir).
-- Não grava nada. Escopo: production + test, sempre com organization.
-- ============================================================================

-- 1) Colunas novas esperadas em contracts/installments (0 = ainda não aplicado)
select 'colunas_novas' as checagem, count(*) as encontradas, 14 as esperadas
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'contracts' and column_name in
          ('contract_signed_at','contract_signed_file','proxy_signed_at',
           'proxy_signed_file','inss_deferment_status','inss_deferment_date',
           'financed_by','commission_override_value','gps_entity'))
     or (table_name = 'installments' and column_name in
          ('kind','gps_guide_id','gps_competence','awaiting_benefit','original_due_date')));

-- 2) Tabelas novas da carteira de GPS
select 'tabelas_gps' as checagem,
       to_regclass('public.contract_gps_guides') is not null as guides,
       to_regclass('public.contract_gps_movements') is not null as movements,
       to_regclass('public.contract_gps_events') is not null as events;

-- 3) RPCs novas + pré-requisitos da Fase 2
select 'rpcs' as checagem,
       to_regprocedure('public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)') is not null as lancar_gps,
       to_regprocedure('public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid)') is not null as pagar_guia,
       to_regprocedure('public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid)') is not null as deferimento,
       to_regprocedure('public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid)') is not null as assinatura,
       to_regprocedure('public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid)') is not null as prorrogar,
       to_regprocedure('public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)') is not null as salvar_contrato,
       to_regprocedure('public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid)') is not null as cancelar_contrato,
       to_regprocedure('public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)') is not null as receber_parcela,
       to_regclass('public.app_idempotency_keys') is not null as idempotencia;

-- 4) Census por ambiente/organização (contratos e parcelas GPS, se existirem)
select environment, organization_id, count(*) as contratos,
       count(*) filter (where coalesce("isProBono", false)) as probono,
       count(*) filter (where coalesce("isFinanced", false)) as financiados,
       count(*) filter (where not coalesce("contractSigned", false)
                           or not coalesce("proxySigned", false)) as assinatura_pendente
  from public.contracts
 group by environment, organization_id
 order by environment, organization_id;

-- 5) Categoria própria do reembolso GPS (a tela usa se existir; crie no
--    cadastro de categorias do Fluxo de Caixa se faltar: receita "Reembolso GPS")
select environment, organization_id, id, name, type
  from public.financial_categories
 where name ilike '%gps%'
 order by environment, organization_id, name;

-- 6) Inconsistências que o FORWARD não deve esconder (esperado: 0 linhas
--    depois de aplicado; antes, pode listar contratos legados com GPS solta)
select c.environment, c.organization_id, c.id as contract_id, c.status,
       c.gps_value, c.gps_paid_value, c.gps_forecast_date, c.gps_payment_date
  from public.contracts c
 where coalesce(c."gpsPaid", false)
   and coalesce(c.gps_paid_value, 0) <= 0
 order by c.environment, c.id
 limit 50;
