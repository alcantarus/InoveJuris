-- ============================================================================
-- RESTAURAÇÃO DO MODELO RESIDUAL (árvore 1 → 1.1 → 1.1.1) — VERIFY
-- (somente leitura, 17/12/2026) — substitui o VERIFY da proposta
-- pausada "saldo na própria parcela", que NÃO deve ser executada.
-- ----------------------------------------------------------------------------
-- Contrato 144 de homologação (environment = 'test',
-- organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'):
-- 281 honorários 3000/1000 Parcial (path null), 282 GPS 178.31
-- Quitado (gps_guide_id 1), 286 = 2500 Aberto path 1.1 filha da 281,
-- 287 = 2000 Aberto path 1.2 filha da 281 (irmã pelo mesmo saldo);
-- contrato Parcial, amountReceived 1178.31, amountReceivable
-- 1821.69 (errado; o saldo verdadeiro é 2000). Pagamentos: primeiro
-- 500 na 281, segundo 500 também na 281, GPS 178.31 na 282. Caixa
-- 1390/1394/1395 certo.
--
-- Rode ANTES e DEPOIS do FORWARD. Este arquivo só lê: nenhuma linha é
-- gravada, nenhuma trava é tomada. A ÚLTIMA consulta é o JSON
-- decisivo: envie essa linha inteira para conferência antes de rodar
-- o FORWARD. Escopo sempre explícito: environment + organization_id.
-- Produção NÃO é saneada pelo FORWARD; o censo dela é só retrato.
-- Integração: relatório A Receber, previsão/fluxo, salvar contrato,
-- vw_cash_flow_forecast, contract_receivables_summary (colunas
-- exatas confirmadas no banco vivo; FORWARD a recria por folhas) e
-- as RPCs financeiras legadas sem organização (FORWARD as substitui
-- pelas escopadas, sem sobrecarga ambígua) também são conferidos.
-- ============================================================================

-- 1) Assinaturas vivas das funções envolvidas e dos helpers de sessão.
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_catalog.format_type(p.prorettype, null) as retorno,
       p.prosecdef as security_definer
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_receber_parcela_v2', 'app_estornar_pagamento_v2',
                     '_app_recalcular_totais_contrato',
                     '_tenant_claim_organization_id', '_rls_environment',
                     'user_can')
 order by p.proname, argumentos;

-- 2) Tipos reais das colunas que o FORWARD usa (ele aborta se divergir).
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'installments' and column_name in
          ('id', 'contract_id', 'installmentNumber', 'dueDate', 'amount',
           'amountPaid', 'status', 'environment', 'organization_id',
           'parent_installment_id', 'installment_path', 'type', 'kind',
           'gps_guide_id', 'gps_competence', 'awaiting_benefit',
           'expense_id', 'is_excess', 'excess_of_payment_id',
           'excess_of_installment_id'))
     or (table_name = 'contracts' and column_name in
          ('id', 'status', 'contractValue', 'amountReceived',
           'amountReceivable', 'environment', 'organization_id'))
     or (table_name = 'payments' and column_name in
          ('id', 'installment_id', 'payment_date', 'amount', 'description',
           'account_id', 'category_id', 'payment_method', 'type',
           'reverses_payment_id', 'environment', 'organization_id'))
     or (table_name = 'financial_transactions' and column_name in
          ('id', 'date', 'amount', 'type', 'account_id', 'category_id',
           'description', 'reverses_payment_id', 'environment',
           'organization_id'))
     or (table_name in ('bank_accounts', 'financial_categories')
         and column_name in ('id', 'environment', 'organization_id'))
     or (table_name = 'app_idempotency_keys' and column_name in
          ('environment', 'organization_id', 'operation',
           'idempotency_key', 'payload_hash', 'result', 'created_at')))
 order by table_name, ordinal_position;

-- 3) Constraints de status/kind das parcelas e contratos.
select conrelid::regclass as tabela, conname as constraint_nome,
       pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where connamespace = 'public'::regnamespace
   and contype = 'c'
   and conrelid in ('public.installments'::regclass,
                    'public.contracts'::regclass)
 order by tabela, constraint_nome;

-- 4) Marcadores: antiga (Fase 2/OpenCode) x restauração residual x
--    modelo pausado saldo-na-mãe (não pode estar aplicado).
select
  coalesce(pg_get_functiondef(to_regprocedure(
    'public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,'
    || 'text,bigint,numeric,numeric,text,text,uuid)'))
    like '%restauracao-modelo-residual-20261217%', false)
    as receber_restauracao_residual,
  coalesce(pg_get_functiondef(to_regprocedure(
    'public.app_estornar_pagamento_v2(uuid,text,boolean,bigint,text,text,uuid)'))
    like '%restauracao-modelo-residual-20261217%', false)
    as estornar_restauracao_residual,
  coalesce(pg_get_functiondef(to_regprocedure(
    'public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,'
    || 'text,bigint,numeric,numeric,text,text,uuid)'))
    like '%correcao-recebimento-parcial-20261217%', false)
    as receber_saldo_na_mae_pausado,
  coalesce(pg_get_functiondef(to_regprocedure(
    'public.app_estornar_pagamento_v2(uuid,text,boolean,bigint,text,text,uuid)'))
    like '%correcao-recebimento-parcial-20261217%', false)
    as estornar_saldo_na_mae_pausado,
  to_regprocedure(
    'public._app_recalcular_totais_contrato(bigint,text,uuid)') is not null
    as helper_totais_existe,
  to_regclass('public._restauracao_modelo_residual_backup_20261217')
    is not null as backup_existe;

-- 5) Estado do contrato 144 (homologação, organização explícita).
select c.id, c.status, c."contractValue", c."amountReceived",
       c."amountReceivable", c.environment, c.organization_id
  from public.contracts c
 where c.id = 144
   and c.environment = 'test'
   and c.organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd';

select i.id, i.contract_id, i."installmentNumber", i.installment_path,
       i.parent_installment_id, i.kind, i.gps_guide_id, i.expense_id,
       i.is_excess, i.amount, i."amountPaid",
       greatest(coalesce(i.amount, 0) - coalesce(i."amountPaid", 0), 0)
         as saldo,
       i.status, i.environment, i.organization_id
  from public.installments i
 where i.contract_id = 144
   and i.environment = 'test'
   and i.organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
 order by i.id;

select p.id, p.installment_id, p.type, p.amount, p.account_id,
       p.category_id, p.payment_date
  from public.payments p
 where p.environment = 'test'
   and p.organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
   and p.installment_id in (281, 282, 286, 287)
 order by p.payment_date, p.id;

select t.id, t.type, t.amount, t.account_id, t.category_id, t.date
  from public.financial_transactions t
 where t.environment = 'test'
   and t.organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
   and t.id in (1390, 1394, 1395)
 order by t.id;

-- 6) Censo somente leitura por environment + organization (produção
--    em destaque; homologação para comparação). Filha ativa = parent
--    não nulo, não excedente, status fora de Reabsorvida/Cancelada(o).
--    Mãe Parcial com filha ativa = duplicidade da Fase 2. Irmãs =
--    mais de uma filha ativa da mesma mãe. Pagamento em mãe não
--    folha = recebimento lançado num nó que já tinha filha ativa.
with filhas as (
  select f.* from public.installments f
   where f.parent_installment_id is not null
     and coalesce(f.is_excess, false) = false
     and coalesce(f.kind, 'honorarios') <> 'excedente'
     and f.status not in ('Reabsorvida', 'Reabsorvido',
                          'Cancelada', 'Cancelado')
),
maes_parcial as (
  select distinct m.environment, m.organization_id, m.id, m.contract_id,
         greatest(coalesce(m.amount, 0)
                  - coalesce(m."amountPaid", 0), 0) as saldo_mae
    from filhas f
    join public.installments m
      on m.id = f.parent_installment_id
     and m.environment = f.environment
     and m.organization_id = f.organization_id
   where m.status = 'Parcial'
),
irmas as (
  select environment, organization_id, parent_installment_id,
         count(*) as qtd_filhas
    from filhas
   group by environment, organization_id, parent_installment_id
  having count(*) > 1
),
pag_mae as (
  select p.environment, p.organization_id, p.id, p.amount,
         m.contract_id
    from public.payments p
    join public.installments m
      on m.id = p.installment_id
     and m.environment = p.environment
     and m.organization_id = p.organization_id
   where coalesce(p.type, 'payment') = 'payment'
     and coalesce(m.is_excess, false) = false
     and coalesce(m.kind, 'honorarios') <> 'excedente'
     and exists (select 1 from filhas f
                  where f.parent_installment_id = m.id
                    and f.environment = m.environment
                    and f.organization_id = m.organization_id)
     and not exists (select 1 from public.payments r
                      where r.type = 'reversal'
                        and r.reverses_payment_id = p.id
                        and r.environment = p.environment
                        and r.organization_id = p.organization_id)
)
select e.environment, e.organization_id,
       (select count(*) from filhas f
         where f.environment = e.environment
           and f.organization_id = e.organization_id)
         as filhas_residuais_ativas,
       (select count(distinct f.contract_id) from filhas f
         where f.environment = e.environment
           and f.organization_id = e.organization_id)
         as contratos_com_arvore,
       (select coalesce(sum(greatest(coalesce(f.amount, 0)
                                     - coalesce(f."amountPaid", 0), 0)), 0)
          from filhas f
         where f.environment = e.environment
           and f.organization_id = e.organization_id)
         as soma_saldo_filhas,
       (select count(*) from maes_parcial mp
         where mp.environment = e.environment
           and mp.organization_id = e.organization_id)
         as maes_parcial_com_filha_ativa,
       (select coalesce(sum(mp.saldo_mae), 0) from maes_parcial mp
         where mp.environment = e.environment
           and mp.organization_id = e.organization_id)
         as saldo_duplicado_nas_maes_parcial,
       (select count(*) from irmas ir
         where ir.environment = e.environment
           and ir.organization_id = e.organization_id)
         as maes_com_irmas_ativas,
       (select coalesce(sum(ir.qtd_filhas), 0) from irmas ir
         where ir.environment = e.environment
           and ir.organization_id = e.organization_id)
         as filhas_irmas_ativas,
       (select count(*) from pag_mae pm
         where pm.environment = e.environment
           and pm.organization_id = e.organization_id)
         as pagamentos_em_mae_nao_folha,
       (select coalesce(sum(pm.amount), 0) from pag_mae pm
         where pm.environment = e.environment
           and pm.organization_id = e.organization_id)
         as soma_pagamentos_em_mae_nao_folha
  from (select distinct environment, organization_id
          from public.installments) e
 order by e.environment, e.organization_id;

-- 7) Status reais em uso (parcelas e contratos), por ambiente.
select environment, status, count(*) as qtd
  from public.installments
 group by environment, status
 order by environment, status;

select environment, status, count(*) as qtd
  from public.contracts
 group by environment, status
 order by environment, status;

-- 8) Integração: relatório, previsão/fluxo, salvar contrato e views.
--    contract_receivables_summary tem colunas exatas confirmadas no
--    VERIFY vivo; aqui vão definição, colunas, opções/grants e a
--    divergência contra o cálculo por folhas que o FORWARD aplica
--    (recebido nos ativos; saldo/vencimento/atraso só folhas).
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_get_functiondef(p.oid)
         like '%restauracao-modelo-residual-20261217%' as marcador_residual,
       pg_get_functiondef(p.oid) like '%jsonb_populate_record%'
         as geracao_populate,
       pg_get_functiondef(p.oid)
         like '%correcao-parcela-duplicada-20261216%' as geracao_allowlist,
       pg_get_functiondef(p.oid) like '%_app_report_scope_error%'
         as relatorio_conhecido,
       pg_get_functiondef(p.oid) like '%receitas_previstas_30d%'
         as cashflow_conhecido
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_report_a_receber', 'app_cashflow_home',
                     'app_salvar_contrato_v2')
 order by p.proname;

select c.relname as view, c.reloptions,
       coalesce(array_to_string(c.relacl, ', '), '(acl padrao)') as acl,
       pg_get_viewdef(c.oid, true) as definicao
  from pg_class c
  join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'public'
 where c.relkind in ('v', 'm')
   and c.relname in ('vw_cash_flow_forecast',
                     'contract_receivables_summary')
 order by c.relname;

select table_name, string_agg(column_name, ',' order by ordinal_position)
         as colunas
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('vw_cash_flow_forecast',
                      'contract_receivables_summary')
 group by table_name
 order by table_name;

-- Tipos exatos (com typmod) das colunas das views: CREATE OR
-- REPLACE VIEW não muda tipo (42P16); dinheiro vivo é
-- numeric(12,2) — paid_amount confirmado no erro do FORWARD.
select c.relname as view,
       string_agg(a.attname || ':' ||
                  format_type(a.atttypid, a.atttypmod),
                  ',' order by a.attnum) as colunas_tipos
  from pg_class c
  join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'public'
  join pg_attribute a on a.attrelid = c.oid
   and a.attnum > 0 and not a.attisdropped
 where c.relname in ('vw_cash_flow_forecast',
                     'contract_receivables_summary')
 group by c.relname
 order by c.relname;

-- Divergência da view summary contra o cálculo por folhas do
-- FORWARD (somente leitura; resultado no JSON decisivo). Colunas
-- fora das exatas confirmadas no banco vivo registram divergência
-- em vez de quebrar o VERIFY inteiro.
do $$
declare
  v_cols text;
  v_json jsonb;
  v_folhas boolean;
begin
  select string_agg(column_name, ',' order by ordinal_position)
    into v_cols
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'contract_receivables_summary';
  if to_regclass('public.contract_receivables_summary') is null then
    v_json := jsonb_build_object(
      'existe', false, 'definicao_versionada', true,
      'colunas_exatas', false, 'folhas', false,
      'correcao', 'criar_no_forward_colunas_exatas_folhas');
  elsif v_cols is distinct from
     'contract_id,client_name,processNumber,contract_value,amount_received,amount_to_receive,next_due_date,contract_status,environment,overdue_amount,overdue_installments,is_overdue,organization_id' then
    v_json := jsonb_build_object(
      'existe', true, 'definicao_versionada', true,
      'colunas_exatas', false, 'folhas', false, 'colunas', v_cols,
      'correcao', 'abortar: colunas divergentes das confirmadas no banco vivo');
  else
    v_folhas :=
      pg_get_viewdef(to_regclass('public.contract_receivables_summary'), true)
        like '%parent_installment_id%'
      and coalesce(obj_description(
            to_regclass('public.contract_receivables_summary'),
            'pg_class'), '')
          like '%restauracao-modelo-residual-20261217%';
    execute $q$
      with ativas as (
        select i.*,
               least(greatest(coalesce(i."amountPaid",0),0),
                     greatest(coalesce(i.amount,0),0)) as recebido_no,
               greatest(coalesce(i.amount,0)
                        - coalesce(i."amountPaid",0),0) as saldo_no,
               not exists (
                 select 1 from public.installments f
                  where f.parent_installment_id = i.id
                    and f.environment = i.environment
                    and f.organization_id = i.organization_id
                    and coalesce(f.is_excess,false)=false
                    and coalesce(f.kind,'honorarios') <> 'excedente'
                    and f.status not in ('Reabsorvida','Reabsorvido',
                                         'Cancelada','Cancelado'))
                 as folha,
               i.status in ('Aberto','Aberta','Parcial','Atrasada',
                            'Atrasado','Prorrogada','Prorrogado',
                            'Estornado','Estornada') as aberta
          from public.installments i
         where coalesce(i.is_excess,false)=false
           and coalesce(i.kind,'honorarios') <> 'excedente'
           and i.status not in ('Reabsorvida','Reabsorvido',
                                'Cancelada','Cancelado')
      ),
      esperado as (
        select c.id as contract_id, c.environment, c.organization_id,
               (case when c.status in ('Cancelado','Cancelada')
                       or (coalesce(sum(a.recebido_no),0)=0
                           and coalesce(sum(a.saldo_no)
                                          filter (where a.folha),0)=0)
                     then coalesce(c."contractValue",0)
                     else coalesce(sum(a.recebido_no),0)
                          + case when c.status in ('Cancelado','Cancelada')
                                 then 0
                                 else coalesce(sum(a.saldo_no)
                                                 filter (where a.folha),0)
                            end
                end) as contract_value,
               coalesce(sum(a.recebido_no),0) as amount_received,
               case when c.status in ('Cancelado','Cancelada') then 0
                    else coalesce(sum(a.saldo_no)
                                    filter (where a.folha),0)
               end as amount_to_receive,
               case when c.status in ('Cancelado','Cancelada') then null
                    else min(a."dueDate") filter (
                           where a.folha and a.aberta and a.saldo_no>0)
               end as next_due_date,
               case when c.status in ('Cancelado','Cancelada') then 0
                    else coalesce(sum(a.saldo_no) filter (
                           where a.folha and a.aberta and a.saldo_no>0
                             and a."dueDate" < current_date),0)
               end as overdue_amount,
               case when c.status in ('Cancelado','Cancelada') then 0
                    else count(*) filter (
                           where a.folha and a.aberta and a.saldo_no>0
                             and a."dueDate" < current_date)
               end as overdue_installments
          from public.contracts c
          left join ativas a
            on a.contract_id = c.id
           and a.environment = c.environment
           and a.organization_id = c.organization_id
         group by c.id, c.status, c."contractValue",
                  c.environment, c.organization_id
      )
      select jsonb_build_object(
        'existe', true, 'definicao_versionada', true,
        'colunas_exatas', true,
        'contratos_comparados', count(*),
        'contratos_divergentes', count(*) filter (
          where abs(coalesce(v.contract_value,0)
                    - coalesce(e.contract_value,0)) > 0.005
             or abs(coalesce(v.amount_received,0)
                    - coalesce(e.amount_received,0)) > 0.005
             or abs(coalesce(v.amount_to_receive,0)
                    - coalesce(e.amount_to_receive,0)) > 0.005
             or v.next_due_date is distinct from e.next_due_date
             or abs(coalesce(v.overdue_amount,0)
                    - coalesce(e.overdue_amount,0)) > 0.005
             or coalesce(v.overdue_installments,0)
                <> coalesce(e.overdue_installments,0)
             or coalesce(v.is_overdue,false)
                <> (coalesce(e.overdue_amount,0) > 0)),
        'soma_recebido_view', coalesce(sum(v.amount_received),0),
        'soma_recebido_nos_ativos', coalesce(sum(e.amount_received),0),
        'soma_a_receber_view', coalesce(sum(v.amount_to_receive),0),
        'soma_a_receber_folhas', coalesce(sum(e.amount_to_receive),0),
        'soma_vencido_view', coalesce(sum(v.overdue_amount),0),
        'soma_vencido_folhas', coalesce(sum(e.overdue_amount),0))
        from public.contract_receivables_summary v
        full join esperado e
          on e.contract_id = v.contract_id
         and e.environment = v.environment
         and e.organization_id = v.organization_id
    $q$ into v_json;
    v_json := v_json || jsonb_build_object(
      'colunas', v_cols, 'folhas', v_folhas,
      'correcao', case when v_folhas
                        and coalesce((v_json ->> 'contratos_divergentes')::bigint, -1) = 0
                       then 'recriada_folhas_colunas_exatas'
                       else 'recriar_no_forward_colunas_exatas_folhas'
                  end);
  end if;
  perform set_config('app.view_summary_divergencia', v_json::text, false);
end $$;

-- Paginação servidor de Contas a Receber: a lista lê a view sem
-- range (teto silencioso do PostgREST) e parcelas por contrato; o
-- relatório A Receber já pagina no servidor (p_limit/p_offset).
-- Censo de volume por escopo + índices da árvore/paginação.
select environment, organization_id, count(*) as contratos
  from public.contracts
 group by environment, organization_id
 order by environment, organization_id;

select indexname, indexdef
  from pg_indexes
 where schemaname = 'public'
   and tablename in ('installments', 'contracts')
   and (indexname like 'idx_residual_%'
        or indexname like 'idx_fase2_%'
        or indexdef like '%parent_installment_id%')
 order by tablename, indexname;

-- RPCs financeiras de Movimentações: legadas sem organização
-- (substituíveis) x escopadas; outra assinatura é divergência.
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       pg_get_function_result(p.oid) as retorno,
       pg_get_functiondef(p.oid)
         like '%restauracao-modelo-residual-20261217%' as marcador_residual
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('get_financial_summary',
                     'get_financial_chart_data')
 order by p.proname, argumentos;

-- 9) JSON DECISIVO (última consulta): pronto para o FORWARD, já
-- aplicado, ou divergente. Envie esta linha inteira.
with escopo as (
  select 'test'::text as environment,
         'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid as organization_id,
         144::bigint as contract_id,
         '9550f321-2587-42f4-91cf-064b85704e73'::uuid as pay1,
         '88c4e783-55a6-4b11-a5de-5c7e502cf9fe'::uuid as pay2
),
funcoes as (
  select
    to_regprocedure('public.app_receber_parcela_v2(bigint,numeric,date,'
      || 'text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)')
      as receber_oid,
    to_regprocedure('public.app_estornar_pagamento_v2(uuid,text,boolean,'
      || 'bigint,text,text,uuid)') as estornar_oid,
    to_regprocedure('public._app_recalcular_totais_contrato(bigint,text,uuid)')
      as helper_oid
),
marcadores as (
  select
    coalesce((select pg_get_functiondef(receber_oid)
                       like '%restauracao-modelo-residual-20261217%'
                from funcoes where receber_oid is not null), false)
      as receber_residual,
    coalesce((select pg_get_functiondef(estornar_oid)
                       like '%restauracao-modelo-residual-20261217%'
                from funcoes where estornar_oid is not null), false)
      as estornar_residual,
    coalesce((select pg_get_functiondef(receber_oid)
                       like '%correcao-recebimento-parcial-20261217%'
                from funcoes where receber_oid is not null), false)
      as receber_saldo_na_mae,
    coalesce((select pg_get_functiondef(estornar_oid)
                       like '%correcao-recebimento-parcial-20261217%'
                from funcoes where estornar_oid is not null), false)
      as estornar_saldo_na_mae,
    coalesce((select pg_get_functiondef(receber_oid) like '%v_child_id%'
                from funcoes where receber_oid is not null), false)
      as receber_tem_filha,
    coalesce((select pg_get_functiondef(estornar_oid)
                       like '%v_descendants%'
                from funcoes where estornar_oid is not null), false)
      as estornar_tem_descendentes,
    (select helper_oid is not null from funcoes) as helper_existe,
    to_regclass('public._restauracao_modelo_residual_backup_20261217')
      is not null as backup_existe
),
integracao as (
  select
    to_regprocedure('public.app_report_a_receber(text,uuid,date,date,'
      || 'boolean,text,text,text,int,int)') as report_oid,
    to_regprocedure('public.app_cashflow_home(text,uuid,date)')
      as cashflow_oid,
    to_regprocedure('public.app_salvar_contrato_v2(bigint,jsonb,jsonb,'
      || 'bigint[],text,text,uuid)') as salvar_oid
),
integracao_marcadores as (
  select
    (select report_oid is not null from integracao) as report_existe,
    coalesce((select pg_get_functiondef(report_oid)
                       like '%restauracao-modelo-residual-20261217%'
                from integracao where report_oid is not null), false)
      as report_residual,
    coalesce((select pg_get_functiondef(report_oid)
                       like '%_app_report_scope_error%'
                from integracao where report_oid is not null), false)
      as report_conhecido,
    (select cashflow_oid is not null from integracao) as cashflow_existe,
    coalesce((select pg_get_functiondef(cashflow_oid)
                       like '%restauracao-modelo-residual-20261217%'
                from integracao where cashflow_oid is not null), false)
      as cashflow_residual,
    coalesce((select pg_get_functiondef(cashflow_oid)
                       like '%receitas_previstas_30d%'
                from integracao where cashflow_oid is not null), false)
      as cashflow_conhecido,
    (select salvar_oid is not null from integracao) as salvar_existe,
    coalesce((select pg_get_functiondef(salvar_oid)
                       like '%restauracao-modelo-residual-20261217%'
                from integracao where salvar_oid is not null), false)
      as salvar_residual,
    coalesce((select pg_get_functiondef(salvar_oid)
                       like '%jsonb_populate_record%'
                from integracao where salvar_oid is not null), false)
      as salvar_populate,
    coalesce((select pg_get_functiondef(salvar_oid)
                       like '%correcao-parcela-duplicada-20261216%'
                from integracao where salvar_oid is not null), false)
      as salvar_allowlist,
    to_regclass('public.vw_cash_flow_forecast') is not null
      as view_forecast_existe,
    coalesce((select pg_get_viewdef(
                       to_regclass('public.vw_cash_flow_forecast'), true)
                       like '%parent_installment_id%'
               where to_regclass('public.vw_cash_flow_forecast')
                     is not null), false)
      as view_forecast_folhas,
    (select string_agg(column_name, ',' order by ordinal_position)
       from information_schema.columns
      where table_schema = 'public'
        and table_name = 'vw_cash_flow_forecast')
      as view_forecast_colunas,
    to_regclass('public.contract_receivables_summary') is not null
      as view_summary_existe,
    (select string_agg(a.attname || ':' ||
                       format_type(a.atttypid, a.atttypmod),
                       ',' order by a.attnum)
       from pg_attribute a
      where a.attrelid = to_regclass('public.vw_cash_flow_forecast')
        and a.attnum > 0 and not a.attisdropped)
      as view_forecast_tipos,
    (select string_agg(a.attname || ':' ||
                       format_type(a.atttypid, a.atttypmod),
                       ',' order by a.attnum)
       from pg_attribute a
      where a.attrelid =
            to_regclass('public.contract_receivables_summary')
        and a.attnum > 0 and not a.attisdropped)
      as view_summary_tipos,
    ((to_regclass('public.vw_cash_flow_forecast') is null
      or (select string_agg(a.attname || ':' ||
                            format_type(a.atttypid, a.atttypmod),
                            ',' order by a.attnum)
            from pg_attribute a
           where a.attrelid =
                 to_regclass('public.vw_cash_flow_forecast')
             and a.attnum > 0 and not a.attisdropped)
         = 'installment_id:bigint,contract_id:bigint,due_date:date,amount:numeric(12,2),paid_amount:numeric(12,2),status:text,expected_amount:numeric,environment:text,organization_id:uuid')
     and (to_regclass('public.contract_receivables_summary') is null
      or (select string_agg(a.attname || ':' ||
                            format_type(a.atttypid, a.atttypmod),
                            ',' order by a.attnum)
            from pg_attribute a
           where a.attrelid =
                 to_regclass('public.contract_receivables_summary')
             and a.attnum > 0 and not a.attisdropped)
         = 'contract_id:bigint,client_name:text,processNumber:text,contract_value:numeric(12,2),amount_received:numeric(12,2),amount_to_receive:numeric(12,2),next_due_date:date,contract_status:text,environment:text,overdue_amount:numeric(12,2),overdue_installments:integer,is_overdue:boolean,organization_id:uuid')) as view_tipos_ok,
    coalesce(nullif(current_setting('app.view_summary_divergencia', true),
                    '')::jsonb,
             jsonb_build_object('existe', false,
                                'definicao_versionada', false))
      as view_summary,
    (select coalesce(jsonb_agg(jsonb_build_object(
                        'environment', environment,
                        'organization_id', organization_id,
                        'contratos', qtd,
                        'acima_do_teto_1000', qtd > 1000)
                      order by environment, organization_id),
                     '[]'::jsonb)
       from (select environment, organization_id, count(*) as qtd
               from public.contracts
              group by environment, organization_id) c)
      as paginacao_contratos_por_escopo,
    (select count(*) from pg_indexes
      where schemaname = 'public'
        and indexname in ('idx_residual_installments_parent',
                          'idx_residual_installments_contrato_escopo',
                          'idx_residual_contracts_escopo'))
      as indices_residual,
    to_regprocedure(
      'public.get_financial_summary(date,date,text,text,text,uuid)')
      is not null as financial_summary_existe,
    coalesce(pg_get_functiondef(to_regprocedure(
      'public.get_financial_summary(date,date,text,text,text,uuid)'))
      like '%restauracao-modelo-residual-20261217%', false)
      as financial_summary_residual,
    to_regprocedure(
      'public.get_financial_chart_data(date,date,text,text,uuid)')
      is not null as financial_chart_existe,
    coalesce(pg_get_functiondef(to_regprocedure(
      'public.get_financial_chart_data(date,date,text,text,uuid)'))
      like '%restauracao-modelo-residual-20261217%', false)
      as financial_chart_residual,
    to_regprocedure(
      'public.get_financial_summary(date,date,bigint,bigint,text)')
      is not null as financial_summary_legada_existe,
    to_regprocedure(
      'public.get_financial_chart_data(date,date,text,text)')
      is not null as financial_chart_legada_existe,
    -- Substituíveis: exatamente as legadas vivas sem organização
    -- (summary conta/categoria bigint), uma por nome, sem escopada
    -- coexistindo. O FORWARD as remove e cria só as escopadas.
    (to_regprocedure(
       'public.get_financial_summary(date,date,bigint,bigint,text)')
       is not null
     and to_regprocedure(
       'public.get_financial_chart_data(date,date,text,text)')
       is not null
     and to_regprocedure(
       'public.get_financial_summary(date,date,text,text,text,uuid)')
       is null
     and to_regprocedure(
       'public.get_financial_chart_data(date,date,text,text,uuid)')
       is null) as financial_legadas_substituiveis,
    (select count(*) from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('get_financial_summary',
                          'get_financial_chart_data'))
      as financial_sobrecargas_total,
    (select coalesce(jsonb_agg(jsonb_build_object(
                        'nome', p.proname,
                        'argumentos',
                          pg_get_function_identity_arguments(p.oid))
                      order by p.proname), '[]'::jsonb)
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('get_financial_summary',
                          'get_financial_chart_data')
        and not (
          (p.proname = 'get_financial_summary'
           and pg_get_function_identity_arguments(p.oid) in (
             'p_start_date date, p_end_date date, p_account_id bigint, p_category_id bigint, p_environment text',
             'p_start_date date, p_end_date date, p_account_id text, p_category_id text, p_environment text, p_organization_id uuid'))
          or (p.proname = 'get_financial_chart_data'
           and pg_get_function_identity_arguments(p.oid) in (
             'p_start_date date, p_end_date date, p_type text, p_environment text',
             'p_start_date date, p_end_date date, p_type text, p_environment text, p_organization_id uuid'))))
      as financial_sobrecargas_divergentes
),
tipos as (
  select count(*) = 12 as tipos_ok
    from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'payments' and column_name = 'payment_date'
           and data_type = 'timestamp with time zone')
       or (table_name = 'payments' and column_name = 'id'
           and data_type = 'uuid')
       or (table_name = 'installments'
           and column_name = 'excess_of_payment_id' and data_type = 'uuid')
       or (table_name = 'financial_transactions'
           and column_name = 'reverses_payment_id' and data_type = 'uuid')
       or (table_name = 'installments' and column_name = 'id'
           and data_type = 'bigint')
       or (table_name = 'installments'
           and column_name = 'parent_installment_id'
           and data_type = 'bigint')
       or (table_name = 'installments' and column_name = 'expense_id'
           and data_type = 'bigint')
       or (table_name = 'installments'
           and column_name = 'organization_id' and data_type = 'uuid')
       or (table_name = 'installments'
           and column_name = 'installmentNumber'
           and data_type = 'integer')
       or (table_name = 'installments' and column_name = 'amount'
           and data_type = 'numeric')
       or (table_name = 'contracts' and column_name = 'id'
           and data_type = 'bigint')
       or (table_name = 'contracts'
           and column_name = 'amountReceived'
           and data_type = 'numeric'))
),
contrato as (
  select c.* from public.contracts c, escopo e
   where c.id = e.contract_id and c.environment = e.environment
     and c.organization_id = e.organization_id
),
parcelas as (
  select i.* from public.installments i, escopo e
   where i.contract_id = e.contract_id and i.environment = e.environment
     and i.organization_id = e.organization_id
),
pagamentos as (
  select count(*) as qtd,
         coalesce(sum(case when p.type = 'reversal' then -p.amount
                           else p.amount end), 0) as liquido_total
    from public.payments p, escopo e
   where p.environment = e.environment
     and p.organization_id = e.organization_id
     and p.installment_id in (281, 282, 286, 287)
),
caixa_ok as (
  select count(*) = 3 as ok
    from public.financial_transactions t, escopo e
   where t.environment = e.environment
     and t.organization_id = e.organization_id
     and ((t.id = 1390 and t.amount = 178.31 and t.type = 'income')
       or (t.id = 1394 and t.amount = 500 and t.type = 'income')
       or (t.id = 1395 and t.amount = 500 and t.type = 'income'))
),
estado as (
  select
    (select count(*) from contrato) = 1
    and (select count(*) from parcelas) = 4
    and (select qtd from pagamentos) = 3
    and (select ok from caixa_ok)
    and exists (select 1 from contrato
                 where status = 'Parcial'
                   and "amountReceived" = 1178.31
                   and "amountReceivable" = 1821.69)
    and exists (select 1 from parcelas
                 where id = 281 and "installmentNumber" = 1
                   and amount = 3000 and "amountPaid" = 1000
                   and status = 'Parcial' and parent_installment_id is null
                   and installment_path is null
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from parcelas
                 where id = 282 and "installmentNumber" = 2
                   and amount = 178.31 and "amountPaid" = 178.31
                   and status = 'Quitado' and parent_installment_id is null
                   and kind = 'gps_reembolso' and gps_guide_id = 1
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from parcelas
                 where id = 286 and "installmentNumber" = 3
                   and amount = 2500 and coalesce("amountPaid", 0) = 0
                   and status = 'Aberto' and parent_installment_id = 281
                   and installment_path = '1.1'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from parcelas
                 where id = 287 and "installmentNumber" = 4
                   and amount = 2000 and coalesce("amountPaid", 0) = 0
                   and status = 'Aberto' and parent_installment_id = 281
                   and installment_path = '1.2'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.payments p, escopo e
                 where p.id = e.pay1 and p.installment_id = 281
                   and p.amount = 500 and p.type = 'payment'
                   and p.environment = e.environment
                   and p.organization_id = e.organization_id)
    and exists (select 1 from public.payments p, escopo e
                 where p.id = e.pay2 and p.installment_id = 281
                   and p.amount = 500 and p.type = 'payment'
                   and p.environment = e.environment
                   and p.organization_id = e.organization_id)
    and exists (select 1 from public.payments p, escopo e
                 where p.installment_id = 282 and p.amount = 178.31
                   and p.type = 'payment'
                   and p.environment = e.environment
                   and p.organization_id = e.organization_id)
      as estado_144_exato,
    (select count(*) from contrato) = 1
    and (select count(*) from parcelas) = 4
    and (select qtd from pagamentos) = 3
    and (select ok from caixa_ok)
    and exists (select 1 from contrato
                 where status = 'Parcial'
                   and "amountReceived" = 1178.31
                   and "amountReceivable" = 2000)
    and exists (select 1 from parcelas
                 where id = 281 and "installmentNumber" = 1
                   and amount = 3000 and "amountPaid" = 500
                   and status = 'Quitado' and parent_installment_id is null
                   and installment_path is null
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from parcelas
                 where id = 282 and "installmentNumber" = 2
                   and amount = 178.31 and "amountPaid" = 178.31
                   and status = 'Quitado' and parent_installment_id is null
                   and kind = 'gps_reembolso' and gps_guide_id = 1
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from parcelas
                 where id = 286 and "installmentNumber" = 3
                   and amount = 2500 and "amountPaid" = 500
                   and status = 'Quitado' and parent_installment_id = 281
                   and installment_path = '1.1'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from parcelas
                 where id = 287 and "installmentNumber" = 4
                   and amount = 2000 and coalesce("amountPaid", 0) = 0
                   and status = 'Aberto' and parent_installment_id = 286
                   and installment_path = '1.1.1'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.payments p, escopo e
                 where p.id = e.pay1 and p.installment_id = 281
                   and p.amount = 500 and p.type = 'payment'
                   and p.environment = e.environment
                   and p.organization_id = e.organization_id)
    and exists (select 1 from public.payments p, escopo e
                 where p.id = e.pay2 and p.installment_id = 286
                   and p.amount = 500 and p.type = 'payment'
                   and p.environment = e.environment
                   and p.organization_id = e.organization_id)
    and exists (select 1 from public.payments p, escopo e
                 where p.installment_id = 282 and p.amount = 178.31
                   and p.type = 'payment'
                   and p.environment = e.environment
                   and p.organization_id = e.organization_id)
      as estado_144_saneado
),
filhas as (
  select f.* from public.installments f
   where f.parent_installment_id is not null
     and coalesce(f.is_excess, false) = false
     and coalesce(f.kind, 'honorarios') <> 'excedente'
     and f.status not in ('Reabsorvida', 'Reabsorvido',
                          'Cancelada', 'Cancelado')
),
maes_parcial as (
  select distinct m.environment, m.organization_id, m.id, m.contract_id,
         greatest(coalesce(m.amount, 0)
                  - coalesce(m."amountPaid", 0), 0) as saldo_mae
    from filhas f
    join public.installments m
      on m.id = f.parent_installment_id
     and m.environment = f.environment
     and m.organization_id = f.organization_id
   where m.status = 'Parcial'
),
irmas as (
  select environment, organization_id, parent_installment_id,
         count(*) as qtd_filhas
    from filhas
   group by environment, organization_id, parent_installment_id
  having count(*) > 1
),
pag_mae as (
  select p.environment, p.organization_id, p.id, p.amount, m.contract_id
    from public.payments p
    join public.installments m
      on m.id = p.installment_id
     and m.environment = p.environment
     and m.organization_id = p.organization_id
   where coalesce(p.type, 'payment') = 'payment'
     and coalesce(m.is_excess, false) = false
     and coalesce(m.kind, 'honorarios') <> 'excedente'
     and exists (select 1 from filhas f
                  where f.parent_installment_id = m.id
                    and f.environment = m.environment
                    and f.organization_id = m.organization_id)
     and not exists (select 1 from public.payments r
                      where r.type = 'reversal'
                        and r.reverses_payment_id = p.id
                        and r.environment = p.environment
                        and r.organization_id = p.organization_id)
),
censo as (
  select coalesce(jsonb_agg(linha order by linha ->> 'environment',
                             linha ->> 'organization_id'),
                  '[]'::jsonb) as linhas
    from (
      select jsonb_build_object(
               'environment', e.environment,
               'organization_id', e.organization_id,
               'filhas_residuais_ativas',
                 (select count(*) from filhas f
                   where f.environment = e.environment
                     and f.organization_id = e.organization_id),
               'contratos_com_arvore',
                 (select count(distinct f.contract_id) from filhas f
                   where f.environment = e.environment
                     and f.organization_id = e.organization_id),
               'soma_saldo_filhas',
                 (select coalesce(sum(greatest(
                            coalesce(f.amount, 0)
                            - coalesce(f."amountPaid", 0), 0)), 0)
                    from filhas f
                   where f.environment = e.environment
                     and f.organization_id = e.organization_id),
               'maes_parcial_com_filha_ativa',
                 (select count(*) from maes_parcial mp
                   where mp.environment = e.environment
                     and mp.organization_id = e.organization_id),
               'contratos_maes_parcial',
                 (select count(distinct mp.contract_id)
                    from maes_parcial mp
                   where mp.environment = e.environment
                     and mp.organization_id = e.organization_id),
               'saldo_duplicado_nas_maes_parcial',
                 (select coalesce(sum(mp.saldo_mae), 0)
                    from maes_parcial mp
                   where mp.environment = e.environment
                     and mp.organization_id = e.organization_id),
               'maes_com_irmas_ativas',
                 (select count(*) from irmas ir
                   where ir.environment = e.environment
                     and ir.organization_id = e.organization_id),
               'filhas_irmas_ativas',
                 (select coalesce(sum(ir.qtd_filhas), 0) from irmas ir
                   where ir.environment = e.environment
                     and ir.organization_id = e.organization_id),
               'pagamentos_em_mae_nao_folha',
                 (select count(*) from pag_mae pm
                   where pm.environment = e.environment
                     and pm.organization_id = e.organization_id),
               'soma_pagamentos_em_mae_nao_folha',
                 (select coalesce(sum(pm.amount), 0) from pag_mae pm
                   where pm.environment = e.environment
                     and pm.organization_id = e.organization_id)
             ) as linha
        from (select distinct environment, organization_id
                from public.installments
               where environment in ('production', 'test')) e
    ) c
)
select jsonb_build_object(
  'correcao', 'restauracao-modelo-residual-20261217',
  'escopo', jsonb_build_object(
    'environment', 'test',
    'organization_id', 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd',
    'contract_id', 144),
  'assinaturas_ok',
    (select receber_oid is not null and estornar_oid is not null
       from funcoes),
  'tipos_ok', (select tipos_ok from tipos),
  'tipo_payment_date', (select data_type from information_schema.columns
                         where table_schema = 'public'
                           and table_name = 'payments'
                           and column_name = 'payment_date'),
  'marcadores', (select to_jsonb(marcadores) from marcadores),
  'estado_144', jsonb_build_object(
    'exato_antes_do_saneamento', (select estado_144_exato from estado),
    'saneado_em_arvore', (select estado_144_saneado from estado),
    'contrato', (select jsonb_build_object(
                          'status', status,
                          'amountReceived', "amountReceived",
                          'amountReceivable', "amountReceivable")
                   from contrato),
    'parcelas', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', id, 'amount', amount,
                          'amountPaid', "amountPaid", 'status', status,
                          'parent_installment_id', parent_installment_id,
                          'installment_path', installment_path,
                          'kind', kind, 'gps_guide_id', gps_guide_id,
                          'expense_id', expense_id)
                        order by id), '[]'::jsonb)
                   from parcelas),
    'pagamentos_liquidos', (select liquido_total from pagamentos),
    'caixa_1390_1394_1395_ok', (select ok from caixa_ok)),
  'integracao', (select to_jsonb(integracao_marcadores)
                   from integracao_marcadores),
  'censo_arvores_por_ambiente_organizacao', (select linhas from censo),
  'censo_producao',
    (select coalesce(jsonb_agg(l order by l ->> 'organization_id'),
                     '[]'::jsonb)
       from jsonb_array_elements((select linhas from censo)) l
      where l ->> 'environment' = 'production'),
  'pronto_para_forward',
    (select tipos_ok from tipos)
    and (select receber_tem_filha and estornar_tem_descendentes
                and not receber_residual and not estornar_residual
                and not receber_saldo_na_mae and not estornar_saldo_na_mae
           from marcadores)
    and (select salvar_existe
                and (salvar_populate or salvar_allowlist)
                and (not report_existe or report_conhecido)
                and (not cashflow_existe or cashflow_conhecido)
                and (not view_forecast_existe
                     or view_forecast_colunas =
                        'installment_id,contract_id,due_date,amount,paid_amount,status,expected_amount,environment,organization_id')
                and financial_sobrecargas_divergentes = '[]'::jsonb
                and financial_sobrecargas_total <= 2
                and not (financial_summary_legada_existe
                         and financial_summary_existe)
                and not (financial_chart_legada_existe
                         and financial_chart_existe)
                and (not view_summary_existe
                     or coalesce((view_summary ->> 'colunas_exatas')::boolean,
                                 false))
                and view_tipos_ok
           from integracao_marcadores)
    and (select estado_144_exato from estado),
  'ja_aplicado',
    (select receber_residual and estornar_residual and helper_existe
            and backup_existe from marcadores)
    and (select salvar_residual
                and (not report_existe or report_residual)
                and (not cashflow_existe or cashflow_residual)
                and view_forecast_existe and view_forecast_folhas
                and financial_summary_residual
                and financial_chart_residual
                and not financial_summary_legada_existe
                and not financial_chart_legada_existe
                and financial_sobrecargas_divergentes = '[]'::jsonb
                and view_summary_existe
                and coalesce((view_summary ->> 'colunas_exatas')::boolean,
                             false)
                and coalesce((view_summary ->> 'folhas')::boolean, false)
                and coalesce((view_summary ->> 'contratos_divergentes')::bigint,
                             -1) = 0
                and view_tipos_ok
           from integracao_marcadores)
    and (select estado_144_saneado from estado),
  'proximo_passo',
    case
      when (select receber_residual and estornar_residual and helper_existe
                   and backup_existe from marcadores)
           and (select salvar_residual
                       and (not report_existe or report_residual)
                       and (not cashflow_existe or cashflow_residual)
                       and view_forecast_existe and view_forecast_folhas
                       and financial_summary_residual
                       and financial_chart_residual
                       and not financial_summary_legada_existe
                       and not financial_chart_legada_existe
                       and financial_sobrecargas_divergentes = '[]'::jsonb
                       and view_summary_existe
                       and coalesce((view_summary ->> 'colunas_exatas')::boolean,
                                    false)
                       and coalesce((view_summary ->> 'folhas')::boolean,
                                    false)
                       and coalesce((view_summary ->> 'contratos_divergentes')::bigint,
                                    -1) = 0
                       and view_tipos_ok
                  from integracao_marcadores)
           and (select estado_144_saneado from estado)
        then 'Restauração já aplicada e contrato 144 saneado em árvore; nada a rodar.'
      when (select tipos_ok from tipos)
           and (select receber_tem_filha and estornar_tem_descendentes
                       and not receber_residual and not estornar_residual
                       and not receber_saldo_na_mae
                       and not estornar_saldo_na_mae
                  from marcadores)
           and (select salvar_existe
                       and (salvar_populate or salvar_allowlist)
                       and (not report_existe or report_conhecido)
                       and (not cashflow_existe or cashflow_conhecido)
                       and (not view_forecast_existe
                            or view_forecast_colunas =
                               'installment_id,contract_id,due_date,amount,paid_amount,status,expected_amount,environment,organization_id')
                       and financial_sobrecargas_divergentes = '[]'::jsonb
                       and financial_sobrecargas_total <= 2
                       and not (financial_summary_legada_existe
                                and financial_summary_existe)
                       and not (financial_chart_legada_existe
                                and financial_chart_existe)
                       and (not view_summary_existe
                            or coalesce((view_summary ->> 'colunas_exatas')::boolean,
                                        false))
                       and view_tipos_ok
                  from integracao_marcadores)
           and (select estado_144_exato from estado)
        then 'Rodar o FORWARD uma vez e depois este VERIFY de novo.'
      else 'Divergência: não rodar o FORWARD; enviar esta linha inteira.'
    end
) as resultado_decisivo;
