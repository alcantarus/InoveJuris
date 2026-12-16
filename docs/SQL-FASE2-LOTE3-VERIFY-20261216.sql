-- ============================================================================
-- FASE 2 LOTE 3 — VERIFY (somente leitura, 16/12/2026) — item 3.2
-- Relatórios que fecham: total + linhas da mesma fonte no banco.
-- Rode ANTES e DEPOIS do FORWARD. Sem dado pessoal além de ids de contrato
-- no bloco do GPS atingido, para decisão caso a caso de Al.
-- ============================================================================

-- 1) Funções de relatório (novas, se já aplicadas).
select p.proname, pg_get_function_identity_arguments(p.oid) as argumentos
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_report_recebimentos', 'app_report_a_receber',
                     'app_report_comissoes', 'app_report_gps')
 order by p.proname, argumentos;

-- 2) Contratos com GPS marcado pago e gps_paid_value vazio/zero: atingidos
--    pelo bug antigo que sobrescrevia o previsto (item 0.1). Listagem por
--    environment+organization para Al decidir caso a caso; nenhum valor
--    é inventado nem corrigido automaticamente.
select environment, organization_id, id as contract_id,
       gps_value, gps_paid_value, gps_payment_date, status
  from public.contracts
 where coalesce("gpsPaid", false)
   and coalesce(gps_paid_value, 0) = 0
 order by environment, organization_id, id;

select environment, organization_id, count(*) as gps_pago_sem_valor_pago
  from public.contracts
 where coalesce("gpsPaid", false)
   and coalesce(gps_paid_value, 0) = 0
 group by environment, organization_id
 order by environment, organization_id;

-- 3) Contagens por escopo do que os relatórios somam (teto de 1.000 hoje).
select environment, organization_id, count(*) as pagamentos
  from public.payments group by environment, organization_id
 order by environment, organization_id;
select environment, organization_id, count(*) as parcelas_abertas
  from public.installments
 where status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado')
   and coalesce(is_excess, false) = false
 group by environment, organization_id
 order by environment, organization_id;
select environment, organization_id, count(*) as pagamentos_comissao,
       coalesce(sum(amount_paid), 0) as comissao_paga_total
  from public.commission_payments
 group by environment, organization_id
 order by environment, organization_id;

-- 4) Slug de leitura de relatórios existe? (FORWARD aborta se faltar.)
select slug from public.permissions where slug = 'reports.read';
