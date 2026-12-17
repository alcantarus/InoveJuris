-- ============================================================================
-- RESTAURAÇÃO DO MODELO RESIDUAL (árvore 1 → 1.1 → 1.1.1) — FORWARD
-- (17/12/2026) — substitui integralmente a proposta pausada "saldo na
-- própria parcela, sem filha", que NÃO deve ser executada.
-- ----------------------------------------------------------------------------
-- Modelo aprovado por Al (o que funcionava): parcela 1 de 3000 recebe
-- 500, fecha Quitado com amountPaid 500 e nasce a folha 1.1 de 2500
-- Aberto; receber 500 na 1.1 fecha Quitado (amountPaid 500) e nasce a
-- folha 1.1.1 de 2000 Aberto. Só a folha ativa carrega saldo e só a
-- folha recebe — nunca nasce irmã 1.2 pelo mesmo saldo. Estorno é
-- colapso nível a nível: estornar o pagamento da 1.1 reabsorve a 1.1.1
-- e a 1.1 volta a dever 2500 (Estornado); depois estornar o pagamento
-- da parcela 1 reabsorve a 1.1 e a parcela 1 volta a dever 3000.
--
-- O que quebrou (Fase 2, 16/12/2026): app_receber_parcela_v2 passou a
-- deixar a mãe Parcial E criar a filha residual — saldo duplicado e
-- mãe aceitando novo recebimento (irmã 1.2). Contrato 144 de
-- homologação (environment = 'test',
-- organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'):
-- 281 honorários 3000/1000 Parcial, 282 GPS 178.31/178.31 Quitado,
-- 286 = 2500 Aberto path 1.1 filha da 281, 287 = 2000 Aberto path 1.2
-- filha da 281; contrato Parcial, amountReceived 1178.31,
-- amountReceivable 1821.69 (errado). Pagamentos e caixa certos.
--
-- Correção, numa transação só e idempotente:
--   1. Guardas de schema/tipos/assinaturas/marcadores e do estado
--      exato do contrato 144 (ou já saneado em árvore); qualquer
--      divergência aborta sem gravar. Se o modelo pausado
--      saldo-na-mãe tiver sido aplicado, aborta também.
--   2. Backup revogado das definições antigas e das linhas do 144
--      (contrato, parcelas, pagamentos e caixa 1390/1394/1395) para
--      o ROLLBACK guardado. Rodar de novo já aplicado não sobrescreve.
--   3. Helper privado de totais do contrato: recebido soma
--      amountPaid dos nós ativos; a receber soma SÓ folhas ativas
--      (nó sem filha ativa), separando honorários, GPS
--      (kind = 'gps_reembolso' sem expense_id) e despesas financiadas
--      (expense_id não nulo). Excedente fora dos totais principais.
--      Status Cancelado/Cancelada e Pro Bono preservados.
--   4. Receber só na folha: mãe com filha ativa é recusada apontando
--      a folha. Parcial fecha o nó Quitado e nasce filha residual
--      (número max+1, mesmo vencimento, herda kind/GPS/despesa).
--      Excedente: parcela quitada vinculada ao pagamento, fora da
--      árvore, sem comissão e fora dos totais principais.
--      Idempotência e escopo environment + organization_id mantidos.
--   5. Estornar por pagamento, colapso nível a nível: descendente
--      ativo com pagamento barra (estorne o nível de baixo primeiro);
--      descendentes sem pagamento são reabsorvidos (Reabsorvida,
--      amount/amountPaid 0, sem pai/caminho, preservados p/ auditoria)
--      e o nó volta a dever o valor cheio dele. Reversão e caixa na
--      conta ORIGINAL; excedente vinculado cancelado junto.
--      p_collapse = false com descendente ativo recusa pedindo
--      "Desfazer desdobramento" (compatibilidade legada).
--   6. Saneamento SOMENTE do contrato 144 em homologação para a
--      árvore: 281 Quitado amountPaid 500; 286 path 1.1 Quitado
--      amountPaid 500 recebendo o vínculo do segundo pagamento de
--      500; 287 vira path 1.1.1, filha da 286, Aberto 2000
--      amountPaid 0; GPS 282 intacta; pagamentos/caixa com valores e
--      contas intactos (só muda o vínculo do segundo pagamento);
--      contrato amountReceived 1178.31, amountReceivable 2000,
--      status Parcial. Produção NÃO é saneada aqui; o VERIFY traz o
--      censo somente leitura dela.
--
--   7. Integração (totais que duplicavam fora das RPCs principais):
--      app_report_a_receber e app_cashflow_home recriadas somando só
--      folhas ativas (relatório expõe installment_path,
--      parent_installment_id e is_excess; paginação p_limit/p_offset
--      depois do filtro de folha); vw_cash_flow_forecast recriada
--      só com folhas; app_salvar_contrato_v2 protegida por âncoras
--      (árvore imutável na edição geral, folha/mãe nunca apagadas,
--      parcela nova não nasce residual/excedente/despesa, totais pelo
--      helper de folhas) nas duas gerações versionadas
--      (jsonb_populate_record e allowlist de segurança) — âncora que
--      não casar aborta nomeando, sem alterar nada. Definições
--      anteriores de todas vão para o mesmo backup revogado e o
--      ROLLBACK as restaura. Índices de árvore/paginação criados se
--      ausentes (rollback não os remove: índice não é dado).
--      contract_receivables_summary é recriada com as colunas exatas
--      confirmadas no VERIFY vivo (contract_id, client_name,
--      processNumber, contract_value, amount_received,
--      amount_to_receive, next_due_date, contract_status,
--      environment, overdue_amount, overdue_installments,
--      is_overdue, organization_id): recebido soma os nós ativos,
--      saldo/vencimento/atraso somam SÓ folhas ativas, excedente e
--      Reabsorvida/Cancelada(o) fora, security_invoker. Colunas
--      divergentes abortam; definição/ACL anteriores vão ao backup
--      e o ROLLBACK as restaura.
--
--   8. RPCs financeiras do topo de Movimentações (404 na chamada
--      escopada): o banco vivo tem as assinaturas LEGADAS sem
--      organização — get_financial_summary(date,date,bigint,bigint,
--      text) e get_financial_chart_data(date,date,text,text) — e a
--      tela chama via rpcScoped com p_organization_id, caindo no
--      fallback legado. Este FORWARD guarda definição/ACL legadas
--      no backup, REMOVE as legadas e cria só as escopadas
--      environment+organization conferidas contra a claim da sessão
--      (fail-closed), com cashflow.read e grants só para
--      authenticated/service_role. Nunca coexistem legada+escopada
--      (sobrecarga ambígua no PostgREST); qualquer outra assinatura
--      aborta nomeando. O ROLLBACK remove as escopadas e restaura
--      as legadas do backup.
--
-- Status reais da constraint: Aberto, Parcial, Quitado, Cancelado,
-- Cancelada, Prorrogada, Prorrogado, Atrasada, Estornado, Reabsorvida.
-- Variantes defensivas tratadas no código onde já existiam: Quitada,
-- Paga/Pago, Estornada, Reabsorvido, Antecipado/Antecipada, Aberta.
-- ============================================================================
begin;

-- ---------------------------------------------------------------- guardas ---
do $$
declare
  v_org constant uuid := 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd';
  v_pay1 constant uuid := '9550f321-2587-42f4-91cf-064b85704e73';
  v_pay2 constant uuid := '88c4e783-55a6-4b11-a5de-5c7e502cf9fe';
  v_receber_oid oid := to_regprocedure(
    'public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,'
    || 'text,bigint,numeric,numeric,text,text,uuid)');
  v_estornar_oid oid := to_regprocedure(
    'public.app_estornar_pagamento_v2(uuid,text,boolean,bigint,text,text,uuid)');
  v_receber_def text;
  v_estornar_def text;
  v_receber_antiga boolean;
  v_receber_residual boolean;
  v_estornar_antiga boolean;
  v_estornar_residual boolean;
  v_backup_linhas bigint := 0;
  v_faltando text;
  v_contrato record;
  v_qtd_parcelas bigint;
  v_qtd_pagamentos bigint;
  v_report_oid oid := to_regprocedure(
    'public.app_report_a_receber(text,uuid,date,date,boolean,text,text,'
    || 'text,int,int)');
  v_cashflow_oid oid := to_regprocedure(
    'public.app_cashflow_home(text,uuid,date)');
  v_salvar_oid oid := to_regprocedure(
    'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)');
  v_def text;
  v_view_cols text;
  v_exato boolean;
  v_saneado boolean;
begin
  -- Helpers de sessão/permissão precisam existir (Fase 1).
  if to_regprocedure('public._tenant_claim_organization_id()') is null
     or to_regprocedure('public._rls_environment()') is null
     or to_regprocedure('public.user_can(text)') is null then
    raise exception 'Abortado: helper de sessão/permissão ausente. Nada foi alterado.';
  end if;
  if v_receber_oid is null or v_estornar_oid is null then
    raise exception 'Abortado: assinatura viva de receber/estornar não encontrada. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- Colunas e tipos reais dos quais as funções novas dependem.
  select string_agg(req.tabela || '.' || req.coluna || ' (' || req.tipo || ')',
                    ', ' order by req.tabela, req.coluna)
    into v_faltando
    from (values
      ('installments','id','bigint'), ('installments','contract_id','bigint'),
      ('installments','installmentNumber','integer'),
      ('installments','amount','numeric'),
      ('installments','amountPaid','numeric'),
      ('installments','status','text'),
      ('installments','environment','text'),
      ('installments','organization_id','uuid'),
      ('installments','parent_installment_id','bigint'),
      ('installments','installment_path','text'),
      ('installments','type','text'), ('installments','kind','text'),
      ('installments','expense_id','bigint'),
      ('installments','is_excess','boolean'),
      ('installments','excess_of_payment_id','uuid'),
      ('installments','excess_of_installment_id','bigint'),
      ('contracts','id','bigint'), ('contracts','status','text'),
      ('contracts','amountReceived','numeric'),
      ('contracts','amountReceivable','numeric'),
      ('contracts','environment','text'),
      ('contracts','organization_id','uuid'),
      ('payments','id','uuid'), ('payments','installment_id','bigint'),
      ('payments','payment_date','timestamp with time zone'), ('payments','amount','numeric'),
      ('payments','description','text'), ('payments','account_id','bigint'),
      ('payments','category_id','bigint'),
      ('payments','payment_method','text'), ('payments','type','text'),
      ('payments','reverses_payment_id','uuid'),
      ('payments','environment','text'),
      ('payments','organization_id','uuid'),
      ('financial_transactions','id','bigint'),
      ('financial_transactions','date','date'),
      ('financial_transactions','amount','numeric'),
      ('financial_transactions','type','text'),
      ('financial_transactions','account_id','bigint'),
      ('financial_transactions','category_id','bigint'),
      ('financial_transactions','description','text'),
      ('financial_transactions','reverses_payment_id','uuid'),
      ('financial_transactions','environment','text'),
      ('financial_transactions','organization_id','uuid'),
      ('bank_accounts','id','bigint'), ('bank_accounts','environment','text'),
      ('bank_accounts','organization_id','uuid'),
      ('financial_categories','id','bigint'),
      ('financial_categories','environment','text'),
      ('financial_categories','organization_id','uuid'),
      ('app_idempotency_keys','environment','text'),
      ('app_idempotency_keys','organization_id','uuid'),
      ('app_idempotency_keys','operation','text'),
      ('app_idempotency_keys','idempotency_key','text'),
      ('app_idempotency_keys','payload_hash','text'),
      ('app_idempotency_keys','result','jsonb'),
      ('app_idempotency_keys','created_at','timestamp with time zone')
    ) as req(tabela, coluna, tipo)
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = req.tabela
        and c.column_name = req.coluna and c.data_type = req.tipo);
  if v_faltando is not null then
    raise exception 'Abortado: coluna/tipo divergente: %. Nada foi alterado; rode o VERIFY e envie a última linha.', v_faltando;
  end if;
  -- Colunas copiadas para a filha: só a existência importa (tipo varia).
  select string_agg(req.coluna, ', ' order by req.coluna)
    into v_faltando
    from (values ('dueDate'), ('gps_guide_id'), ('gps_competence'),
                 ('awaiting_benefit')) as req(coluna)
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = 'installments'
        and c.column_name = req.coluna);
  if v_faltando is not null then
    raise exception 'Abortado: installments sem coluna(s): %. Nada foi alterado.', v_faltando;
  end if;

  -- Marcadores: antiga (Fase 2/OpenCode) x restauração residual.
  -- O modelo pausado saldo-na-mãe nunca pode ter sido aplicado.
  v_receber_def := pg_get_functiondef(v_receber_oid);
  v_estornar_def := pg_get_functiondef(v_estornar_oid);
  if v_receber_def like '%correcao-recebimento-parcial-20261217%'
     or v_estornar_def like '%correcao-recebimento-parcial-20261217%' then
    raise exception 'Abortado: modelo pausado saldo-na-mãe detectado nas funções vivas. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  v_receber_residual :=
    v_receber_def like '%restauracao-modelo-residual-20261217%';
  v_estornar_residual :=
    v_estornar_def like '%restauracao-modelo-residual-20261217%';
  v_receber_antiga := not v_receber_residual
                      and v_receber_def like '%v_child_id%';
  v_estornar_antiga := not v_estornar_residual
                       and v_estornar_def like '%v_descendants%';
  if not (v_receber_antiga or v_receber_residual)
     or not (v_estornar_antiga or v_estornar_residual) then
    raise exception 'Abortado: versão desconhecida de receber/estornar. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  if v_receber_residual <> v_estornar_residual then
    raise exception 'Abortado: receber/estornar em gerações diferentes (aplicação parcial). Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  if to_regclass('public._restauracao_modelo_residual_backup_20261217')
       is not null then
    execute 'select count(*) from '
      || 'public._restauracao_modelo_residual_backup_20261217'
      into v_backup_linhas;
  end if;
  if v_receber_residual and v_backup_linhas < 4 then
    raise exception 'Abortado: funções da restauração sem backup completo; rollback ficaria impossível. Nada foi alterado.';
  end if;

  -- Estado do contrato 144, travado até o fim da transação.
  select * into v_contrato
    from public.contracts
   where id = 144 and environment = 'test' and organization_id = v_org
   for update;
  if not found then
    raise exception 'Abortado: contrato 144 não encontrado em homologação nesta organização. Nada foi alterado.';
  end if;
  if v_contrato.status in ('Cancelado', 'Cancelada') then
    raise exception 'Abortado: contrato 144 está cancelado. Nada foi alterado.';
  end if;
  perform 1 from public.installments
   where contract_id = 144 and environment = 'test'
     and organization_id = v_org
   for update;
  select count(*) into v_qtd_parcelas
    from public.installments
   where contract_id = 144 and environment = 'test'
     and organization_id = v_org;
  if v_qtd_parcelas <> 4 then
    raise exception 'Abortado: contrato 144 tem % parcelas em homologação, esperado 4 (281, 282, 286, 287). Nada foi alterado.', v_qtd_parcelas;
  end if;
  select count(*) into v_qtd_pagamentos
    from public.payments p
   where p.environment = 'test' and p.organization_id = v_org
     and p.installment_id in (281, 282, 286, 287);

  -- Caixa do 144: 1390 GPS 178.31, 1394 primeiro 500, 1395 segundo 500.
  if (select count(*) from public.financial_transactions t
       where t.environment = 'test' and t.organization_id = v_org
         and ((t.id = 1390 and t.amount = 178.31 and t.type = 'income')
           or (t.id = 1394 and t.amount = 500 and t.type = 'income')
           or (t.id = 1395 and t.amount = 500 and t.type = 'income'))) <> 3 then
    raise exception 'Abortado: caixa do contrato 144 divergente (esperado 1390=178.31, 1394=500, 1395=500, income, homologação). Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  v_exato :=
    v_contrato.status = 'Parcial'
    and v_contrato."amountReceived" = 1178.31
    and v_contrato."amountReceivable" = 1821.69
    and v_qtd_pagamentos = 3
    and exists (select 1 from public.installments
                 where id = 281 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 1
                   and amount = 3000 and "amountPaid" = 1000
                   and status = 'Parcial' and parent_installment_id is null
                   and installment_path is null
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.installments
                 where id = 282 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 2
                   and amount = 178.31 and "amountPaid" = 178.31
                   and status = 'Quitado' and parent_installment_id is null
                   and kind = 'gps_reembolso' and gps_guide_id = 1
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.installments
                 where id = 286 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 3
                   and amount = 2500 and coalesce("amountPaid", 0) = 0
                   and status = 'Aberto' and parent_installment_id = 281
                   and installment_path = '1.1'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.installments
                 where id = 287 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 4
                   and amount = 2000 and coalesce("amountPaid", 0) = 0
                   and status = 'Aberto' and parent_installment_id = 281
                   and installment_path = '1.2'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.payments
                 where id = v_pay1 and installment_id = 281
                   and amount = 500 and type = 'payment'
                   and environment = 'test' and organization_id = v_org)
    and exists (select 1 from public.payments
                 where id = v_pay2 and installment_id = 281
                   and amount = 500 and type = 'payment'
                   and environment = 'test' and organization_id = v_org)
    and exists (select 1 from public.payments
                 where installment_id = 282 and amount = 178.31
                   and type = 'payment'
                   and environment = 'test' and organization_id = v_org);

  v_saneado :=
    v_contrato.status = 'Parcial'
    and v_contrato."amountReceived" = 1178.31
    and v_contrato."amountReceivable" = 2000
    and v_qtd_pagamentos = 3
    and exists (select 1 from public.installments
                 where id = 281 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 1
                   and amount = 3000 and "amountPaid" = 500
                   and status = 'Quitado' and parent_installment_id is null
                   and installment_path is null
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.installments
                 where id = 282 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 2
                   and amount = 178.31 and "amountPaid" = 178.31
                   and status = 'Quitado' and parent_installment_id is null
                   and kind = 'gps_reembolso' and gps_guide_id = 1
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.installments
                 where id = 286 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 3
                   and amount = 2500 and "amountPaid" = 500
                   and status = 'Quitado' and parent_installment_id = 281
                   and installment_path = '1.1'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.installments
                 where id = 287 and contract_id = 144
                   and environment = 'test' and organization_id = v_org
                   and "installmentNumber" = 4
                   and amount = 2000 and coalesce("amountPaid", 0) = 0
                   and status = 'Aberto' and parent_installment_id = 286
                   and installment_path = '1.1.1'
                   and coalesce(kind, 'honorarios') = 'honorarios'
                   and expense_id is null
                   and coalesce(is_excess, false) = false)
    and exists (select 1 from public.payments
                 where id = v_pay1 and installment_id = 281
                   and amount = 500 and type = 'payment'
                   and environment = 'test' and organization_id = v_org)
    and exists (select 1 from public.payments
                 where id = v_pay2 and installment_id = 286
                   and amount = 500 and type = 'payment'
                   and environment = 'test' and organization_id = v_org)
    and exists (select 1 from public.payments
                 where installment_id = 282 and amount = 178.31
                   and type = 'payment'
                   and environment = 'test' and organization_id = v_org);

  if not v_exato and not v_saneado then
    raise exception 'Abortado: contrato 144 divergente do estado esperado (nem exato, nem saneado em árvore). Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  if v_saneado and v_receber_antiga and v_backup_linhas < 4 then
    raise exception 'Abortado: contrato 144 já saneado mas funções antigas e sem backup; não há original para guardar. Nada foi alterado.';
  end if;

  -- Integração: gerações conhecidas ou aborta nomeando. Relatório e
  -- cashflow ausentes são criados das definições versionadas (as
  -- telas os chamam); salvar ausente/desconhecido aborta.
  if v_salvar_oid is null then
    raise exception 'Abortado: app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid) não encontrada. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  v_def := pg_get_functiondef(v_salvar_oid);
  if v_def not like '%restauracao-modelo-residual-20261217%'
     and v_def not like '%jsonb_populate_record%'
     and v_def not like '%correcao-parcela-duplicada-20261216%' then
    raise exception 'Abortado: geração desconhecida de app_salvar_contrato_v2 (nem jsonb_populate_record, nem allowlist). Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  if v_report_oid is not null then
    v_def := pg_get_functiondef(v_report_oid);
    if v_def not like '%restauracao-modelo-residual-20261217%'
       and v_def not like '%_app_report_scope_error%' then
      raise exception 'Abortado: geração desconhecida de app_report_a_receber. Nada foi alterado; rode o VERIFY e envie a última linha.';
    end if;
  end if;
  if to_regprocedure('public._app_report_scope_error(text,uuid)') is null then
    raise exception 'Abortado: helper _app_report_scope_error ausente (relatório A Receber). Nada foi alterado.';
  end if;
  if v_cashflow_oid is not null then
    v_def := pg_get_functiondef(v_cashflow_oid);
    if v_def not like '%restauracao-modelo-residual-20261217%'
       and v_def not like '%receitas_previstas_30d%' then
      raise exception 'Abortado: geração desconhecida de app_cashflow_home. Nada foi alterado; rode o VERIFY e envie a última linha.';
    end if;
  end if;
  select string_agg(req.tabela || '.' || req.coluna, ', '
                    order by req.tabela, req.coluna)
    into v_faltando
    from (values
      ('contracts','client_id'), ('contracts','processNumber'),
      ('contracts','contractValue'),
      ('clients','id'), ('clients','name'), ('clients','tags'),
      ('clients','environment'), ('clients','organization_id'),
      ('contract_expenses','id'), ('contract_expenses','type'),
      ('contract_expenses','environment'),
      ('contract_expenses','organization_id'),
      ('bank_accounts','current_balance'),
      ('financial_transactions','date'),
      ('financial_transactions','amount'),
      ('financial_transactions','type'),
      ('financial_transactions','account_id'),
      ('financial_transactions','category_id'),
      ('financial_transactions','environment'),
      ('financial_transactions','organization_id'),
      ('financial_categories','id'),
      ('financial_categories','name'),
      ('financial_categories','environment'),
      ('financial_categories','organization_id')
    ) as req(tabela, coluna)
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = req.tabela
        and c.column_name = req.coluna);
  if v_faltando is not null then
    raise exception 'Abortado: coluna de integração ausente: %. Nada foi alterado; rode o VERIFY e envie a última linha.', v_faltando;
  end if;
  -- RPCs financeiras: aceita, por nome, ausência, a assinatura
  -- LEGADA exata confirmada no VERIFY vivo (sem organização, será
  -- substituída) ou a escopada já aplicada. Legada+escopada juntas,
  -- duplicidade ou qualquer outra assinatura aborta nomeando —
  -- sobrecarga ambígua no PostgREST nunca é criada nem mantida.
  select string_agg(p.proname || '('
                    || pg_get_function_identity_arguments(p.oid) || ')',
                    ', ' order by p.proname)
    into v_faltando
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
          'p_start_date date, p_end_date date, p_type text, p_environment text, p_organization_id uuid')));
  if v_faltando is not null then
    raise exception 'Abortado: RPC financeira viva com assinatura desconhecida: %. Nada foi alterado; rode o VERIFY e envie a última linha.', v_faltando;
  end if;
  select string_agg(proname || ' (' || qtd || ' sobrecargas)', ', ')
    into v_faltando
    from (select p.proname, count(*) as qtd
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('get_financial_summary',
                               'get_financial_chart_data')
           group by p.proname
          having count(*) > 1) dup;
  if v_faltando is not null then
    raise exception 'Abortado: RPC financeira com sobrecargas coexistindo (legada+escopada é ambígua): %. Nada foi alterado; rode o VERIFY e envie a última linha.', v_faltando;
  end if;
  -- Colunas E tipos exatos (com typmod): CREATE OR REPLACE VIEW não
  -- muda tipo de coluna (42P16 — paid_amount viva é numeric(12,2) e
  -- coalesce sem cast devolve numeric). Dinheiro das duas views é
  -- numeric(12,2); divergência aborta nomeando os tipos vivos.
  if to_regclass('public.contract_receivables_summary') is not null then
    select string_agg(a.attname || ':' ||
                      format_type(a.atttypid, a.atttypmod),
                      ',' order by a.attnum)
      into v_view_cols
      from pg_attribute a
     where a.attrelid = to_regclass('public.contract_receivables_summary')
       and a.attnum > 0 and not a.attisdropped;
    if v_view_cols is distinct from
       'contract_id:bigint,client_name:text,processNumber:text,contract_value:numeric(12,2),amount_received:numeric(12,2),amount_to_receive:numeric(12,2),next_due_date:date,contract_status:text,environment:text,overdue_amount:numeric(12,2),overdue_installments:integer,is_overdue:boolean,organization_id:uuid' then
      raise exception 'Abortado: contract_receivables_summary com colunas/tipos divergentes dos confirmados/inferidos (%). Nada foi alterado; rode o VERIFY e envie a última linha.', v_view_cols;
    end if;
  end if;
  if to_regclass('public.vw_cash_flow_forecast') is not null then
    select string_agg(a.attname || ':' ||
                      format_type(a.atttypid, a.atttypmod),
                      ',' order by a.attnum)
      into v_view_cols
      from pg_attribute a
     where a.attrelid = to_regclass('public.vw_cash_flow_forecast')
       and a.attnum > 0 and not a.attisdropped;
    if v_view_cols is distinct from
       'installment_id:bigint,contract_id:bigint,due_date:date,amount:numeric(12,2),paid_amount:numeric(12,2),status:text,expected_amount:numeric,environment:text,organization_id:uuid' then
      raise exception 'Abortado: vw_cash_flow_forecast com colunas/tipos divergentes dos confirmados/inferidos (%). Nada foi alterado; rode o VERIFY e envie a última linha.', v_view_cols;
    end if;
  end if;
end $$;

-- ----------------------------------------------------------------- backup ---
create table if not exists public._restauracao_modelo_residual_backup_20261217 (
  objeto text primary key,
  definicao text,
  dados jsonb,
  criado_em timestamptz not null default now()
);
alter table public._restauracao_modelo_residual_backup_20261217
  enable row level security;
revoke all on table public._restauracao_modelo_residual_backup_20261217
  from public, anon, authenticated;

do $$
declare
  v_org constant uuid := 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd';
  v_receber_def text := pg_get_functiondef(to_regprocedure(
    'public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,'
    || 'text,bigint,numeric,numeric,text,text,uuid)'));
  v_144_exato boolean;
begin
  if v_receber_def like '%restauracao-modelo-residual-20261217%' then
    raise notice 'Restauração já aplicada; backup original preservado.';
    return;
  end if;
  -- Só (re)grava o retrato a partir do estado exato pré-saneamento.
  -- Depois de um rollback, isto renova o retrato e o relógio do
  -- "uso posterior". Já saneado com funções antigas: mantém o backup.
  select exists (select 1 from public.installments
                  where id = 281 and contract_id = 144
                    and environment = 'test' and organization_id = v_org
                    and "amountPaid" = 1000 and status = 'Parcial')
    into v_144_exato;
  if not v_144_exato then
    raise notice 'Contrato 144 já saneado; backup original preservado.';
    return;
  end if;
  insert into public._restauracao_modelo_residual_backup_20261217
    (objeto, definicao, dados, criado_em)
  values
    ('app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,'
       || 'bigint,numeric,numeric,text,text,uuid)',
     v_receber_def, null, now()),
    ('app_estornar_pagamento_v2(uuid,text,boolean,bigint,text,text,uuid)',
     pg_get_functiondef(to_regprocedure(
       'public.app_estornar_pagamento_v2(uuid,text,boolean,bigint,text,'
       || 'text,uuid)')),
     null, now()),
    ('contrato_144', null,
     jsonb_build_object(
       'environment', 'test',
       'organization_id', v_org,
       'contract',
         (select to_jsonb(c) from public.contracts c
           where c.id = 144 and c.environment = 'test'
             and c.organization_id = v_org),
       'installments',
         (select coalesce(jsonb_agg(to_jsonb(i) order by i.id), '[]'::jsonb)
            from public.installments i
           where i.contract_id = 144 and i.environment = 'test'
             and i.organization_id = v_org),
       'payments',
         (select coalesce(jsonb_agg(to_jsonb(p)
                                     order by p.payment_date, p.id),
                          '[]'::jsonb)
            from public.payments p
           where p.environment = 'test' and p.organization_id = v_org
             and p.installment_id in (281, 282, 286, 287)),
       'transactions',
         (select coalesce(jsonb_agg(to_jsonb(t) order by t.id),
                          '[]'::jsonb)
            from public.financial_transactions t
           where t.environment = 'test' and t.organization_id = v_org
             and t.id in (1390, 1394, 1395))),
     now()),
    ('meta', null,
     jsonb_build_object(
       'correcao', 'restauracao-modelo-residual-20261217',
       'aplicado_em', now(),
       'environment', 'test',
       'organization_id', v_org,
       'contract_id', 144),
     now())
  on conflict (objeto) do update
    set definicao = excluded.definicao,
        dados = excluded.dados,
        criado_em = excluded.criado_em;
end $$;


-- Backup das definições de integração (relatório, cashflow, salvar e
-- views). Captura só o original: objeto já presente nunca é
-- sobrescrito; definição já com o marcador sem backup aborta.
-- contract_receivables_summary: definição viva, opções e ACL vão
-- ao backup antes de recriar por folhas; já recriada sem backup
-- aborta, para o ROLLBACK nunca ficar impossível.
do $$
declare
  v_objeto text;
  v_def text;
  v_existe boolean;
  v_existe_qtd int;
  v_dados_backup jsonb;
begin
  foreach v_objeto in array array[
    'app_report_a_receber(text,uuid,date,date,boolean,text,text,text,int,int)',
    'app_cashflow_home(text,uuid,date)',
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
  ] loop
    if to_regprocedure('public.' || v_objeto) is null then
      insert into public._restauracao_modelo_residual_backup_20261217
        (objeto, definicao, dados, criado_em)
      values (v_objeto, null, jsonb_build_object('existe', false), now())
      on conflict (objeto) do nothing;
    else
      v_def := pg_get_functiondef(to_regprocedure('public.' || v_objeto));
      if v_def like '%restauracao-modelo-residual-20261217%' then
        if not exists (
          select 1 from public._restauracao_modelo_residual_backup_20261217
           where objeto = v_objeto) then
          raise exception 'Abortado: % já integrada sem backup da definição original; rollback ficaria impossível. Nada foi alterado.', v_objeto;
        end if;
      else
        insert into public._restauracao_modelo_residual_backup_20261217
          (objeto, definicao, dados, criado_em)
        values (v_objeto, v_def, jsonb_build_object('existe', true), now())
        on conflict (objeto) do nothing;
      end if;
    end if;
  end loop;

  foreach v_objeto in array array[
    'get_financial_summary', 'get_financial_chart_data'
  ] loop
    select string_agg(pg_get_functiondef(p.oid), E'\n;\n'
                      order by pg_get_function_identity_arguments(p.oid)),
           count(*),
           coalesce(jsonb_agg(jsonb_build_object(
                      'assinatura',
                        pg_get_function_identity_arguments(p.oid),
                      'acl', coalesce(array_to_string(p.proacl, ', '),
                                      '(acl padrao)'))
                    order by pg_get_function_identity_arguments(p.oid)),
                    '[]'::jsonb)
      into v_def, v_existe_qtd, v_dados_backup
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_objeto;
    if coalesce(v_existe_qtd, 0) = 0 then
      insert into public._restauracao_modelo_residual_backup_20261217
        (objeto, definicao, dados, criado_em)
      values (v_objeto, null,
              jsonb_build_object('existe', false, 'assinaturas', '[]'::jsonb),
              now())
      on conflict (objeto) do nothing;
    elsif v_def like '%restauracao-modelo-residual-20261217%' then
      if not exists (
        select 1 from public._restauracao_modelo_residual_backup_20261217
         where objeto = v_objeto) then
        raise exception 'Abortado: % já substituída sem backup da definição legada. Nada foi alterado.', v_objeto;
      end if;
    else
      insert into public._restauracao_modelo_residual_backup_20261217
        (objeto, definicao, dados, criado_em)
      values (v_objeto, v_def,
              jsonb_build_object('existe', true,
                                 'sobrecargas', v_existe_qtd,
                                 'assinaturas', v_dados_backup), now())
      on conflict (objeto) do nothing;
    end if;
  end loop;

  foreach v_objeto in array array[
    'vw_cash_flow_forecast', 'contract_receivables_summary'
  ] loop
    v_existe := to_regclass('public.' || v_objeto) is not null;
    if v_existe then
      select pg_get_viewdef(c.oid, true),
             jsonb_build_object(
               'existe', true,
               'reloptions', coalesce(to_jsonb(c.reloptions), '[]'::jsonb),
               'acl', coalesce(array_to_string(c.relacl, ', '),
                               '(acl padrao)'),
               'comentario', obj_description(c.oid, 'pg_class'))
        into v_def, v_dados_backup
        from pg_class c
        join pg_namespace ns on ns.oid = c.relnamespace
         and ns.nspname = 'public'
       where c.relname = v_objeto and c.relkind in ('v', 'm');
      if (v_objeto = 'vw_cash_flow_forecast'
          and v_def like '%parent_installment_id%')
         or (v_objeto = 'contract_receivables_summary'
             and v_def like '%parent_installment_id%'
             and coalesce(v_dados_backup ->> 'comentario', '')
                 like '%restauracao-modelo-residual-20261217%') then
        if not exists (
          select 1 from public._restauracao_modelo_residual_backup_20261217
           where objeto = v_objeto) then
          raise exception 'Abortado: % já integrada sem backup da definição original. Nada foi alterado.', v_objeto;
        end if;
      else
        insert into public._restauracao_modelo_residual_backup_20261217
          (objeto, definicao, dados, criado_em)
        values (v_objeto, v_def, v_dados_backup, now())
        on conflict (objeto) do nothing;
      end if;
    else
      insert into public._restauracao_modelo_residual_backup_20261217
        (objeto, definicao, dados, criado_em)
      values (v_objeto, null, jsonb_build_object('existe', false), now())
      on conflict (objeto) do nothing;
    end if;
  end loop;
end $$;

-- ------------------------------------------------- helper privado de totais --
create or replace function public._app_recalcular_totais_contrato(
  p_contract_id bigint,
  p_environment text,
  p_organization_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
-- restauracao-modelo-residual-20261217 (helper privado de totais):
-- recebido soma os nós ativos; a receber soma SÓ folhas ativas.
declare
  v_status_atual text;
  v_honorarios_recebido numeric := 0;
  v_honorarios_saldo numeric := 0;
  v_gps_recebido numeric := 0;
  v_gps_saldo numeric := 0;
  v_despesas_recebido numeric := 0;
  v_despesas_saldo numeric := 0;
  v_excedente_recebido numeric := 0;
  v_recebido numeric := 0;
  v_saldo numeric := 0;
  v_status text;
begin
  if p_environment not in ('production', 'test') then
    raise exception 'Ambiente inválido ao recalcular totais do contrato.';
  end if;

  select status into v_status_atual
    from public.contracts
   where id = p_contract_id
     and environment = p_environment
     and organization_id = p_organization_id
   for update;
  if not found then
    raise exception 'Contrato % não encontrado neste ambiente/organização.',
      p_contract_id;
  end if;

  -- Nós ativos da árvore: excedente fora (is_excess ou kind
  -- 'excedente'), Reabsorvida/Cancelada(o) fora. Recebido é o
  -- amountPaid de cada nó ativo (limitado ao valor do nó); saldo só
  -- da folha ativa (nó ativo sem filha ativa) — ancestral fechado
  -- pelo desdobramento não conta saldo, mesmo Quitado parcial.
  with ativas as (
    select i.*,
           case
             when i.expense_id is not null then 'despesas'
             when coalesce(i.kind, 'honorarios') = 'gps_reembolso'
               then 'gps'
             else 'honorarios'
           end as tipo,
           least(greatest(coalesce(i."amountPaid", 0), 0),
                 greatest(coalesce(i.amount, 0), 0)) as recebido_no,
           greatest(coalesce(i.amount, 0)
                    - coalesce(i."amountPaid", 0), 0) as saldo_no
      from public.installments i
     where i.contract_id = p_contract_id
       and i.environment = p_environment
       and i.organization_id = p_organization_id
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
       and i.status not in ('Reabsorvida', 'Reabsorvido',
                            'Cancelada', 'Cancelado')
  ),
  folhas as (
    select a.* from ativas a
     where not exists (select 1 from ativas f
                        where f.parent_installment_id = a.id)
  )
  select
    coalesce((select sum(recebido_no) from ativas
               where tipo = 'honorarios'), 0),
    coalesce((select sum(saldo_no) from folhas
               where tipo = 'honorarios'), 0),
    coalesce((select sum(recebido_no) from ativas
               where tipo = 'gps'), 0),
    coalesce((select sum(saldo_no) from folhas
               where tipo = 'gps'), 0),
    coalesce((select sum(recebido_no) from ativas
               where tipo = 'despesas'), 0),
    coalesce((select sum(saldo_no) from folhas
               where tipo = 'despesas'), 0)
    into v_honorarios_recebido, v_honorarios_saldo,
         v_gps_recebido, v_gps_saldo,
         v_despesas_recebido, v_despesas_saldo;

  -- Excedente recebido: informado à parte, fora dos totais principais
  -- e fora de comissão.
  select coalesce(sum(least(greatest(coalesce(i."amountPaid", 0), 0),
                            greatest(coalesce(i.amount, 0), 0))), 0)
    into v_excedente_recebido
    from public.installments i
   where i.contract_id = p_contract_id
     and i.environment = p_environment
     and i.organization_id = p_organization_id
     and (coalesce(i.is_excess, false)
          or coalesce(i.kind, 'honorarios') = 'excedente')
     and i.status not in ('Reabsorvida', 'Reabsorvido',
                          'Cancelada', 'Cancelado');

  v_recebido := round(v_honorarios_recebido + v_gps_recebido
                      + v_despesas_recebido, 2);
  v_saldo := round(v_honorarios_saldo + v_gps_saldo + v_despesas_saldo, 2);

  v_status := case
    when v_status_atual in ('Cancelado', 'Cancelada', 'Pro Bono')
      then v_status_atual
    when v_saldo <= 0.005 and v_recebido > 0.005 then 'Quitado'
    when v_recebido > 0.005 and v_saldo > 0.005 then 'Parcial'
    else 'Aberto'
  end;

  update public.contracts
     set "amountReceived" = v_recebido,
         "amountReceivable" = v_saldo,
         status = v_status
   where id = p_contract_id
     and environment = p_environment
     and organization_id = p_organization_id;

  return jsonb_build_object(
    'success', true,
    'contract_id', p_contract_id,
    'environment', p_environment,
    'organization_id', p_organization_id,
    'amount_received', v_recebido,
    'amount_receivable', v_saldo,
    'status', v_status,
    'por_tipo', jsonb_build_object(
      'honorarios', jsonb_build_object(
        'received', round(v_honorarios_recebido, 2),
        'receivable', round(v_honorarios_saldo, 2)),
      'gps', jsonb_build_object(
        'received', round(v_gps_recebido, 2),
        'receivable', round(v_gps_saldo, 2)),
      'despesas', jsonb_build_object(
        'received', round(v_despesas_recebido, 2),
        'receivable', round(v_despesas_saldo, 2)),
      'excedente', jsonb_build_object(
        'received', round(v_excedente_recebido, 2),
        'receivable', 0)),
    'totals', jsonb_build_object(
      'honorarios', round(v_honorarios_recebido, 2),
      'gps', round(v_gps_recebido, 2),
      'despesas', round(v_despesas_recebido, 2),
      'excedente', round(v_excedente_recebido, 2),
      'recebido', v_recebido,
      'a_receber', v_saldo));
end;
$function$;

revoke all on function
  public._app_recalcular_totais_contrato(bigint, text, uuid)
  from public, anon, authenticated;
grant execute on function
  public._app_recalcular_totais_contrato(bigint, text, uuid)
  to service_role;

-- ----------------------------------------------------------------- receber --
create or replace function public.app_receber_parcela_v2(
  p_installment_id bigint,
  p_amount_paid numeric,
  p_date date,
  p_description text,
  p_account_id bigint,
  p_category_id bigint,
  p_payment_method text,
  p_user_id bigint,
  p_interest numeric,
  p_fine numeric,
  p_idempotency_key text,
  p_environment text,
  p_organization_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
-- restauracao-modelo-residual-20261217: só a folha ativa recebe;
-- parcial fecha o nó Quitado e nasce a filha residual com o saldo
-- (1 → 1.1 → 1.1.1). Nunca nasce irmã pelo mesmo saldo.
declare
  v_org_claim uuid;
  v_env_claim text;
  v_hash text;
  v_existing record;
  v_inst record;
  v_contract_status text;
  v_folha_rotulo text;
  v_saldo numeric;
  v_aplicado numeric;
  v_excedente numeric;
  v_payment_id uuid;
  v_transaction_id bigint;
  v_child_id bigint;
  v_child_path text;
  v_excess_id bigint;
  v_numero_novo integer;
  v_path_pai text;
  v_indice_filha integer;
  v_novo_pago numeric;
  v_novo_saldo numeric;
  v_totais jsonb;
  v_result jsonb;
begin
  v_org_claim := public._tenant_claim_organization_id();
  v_env_claim := public._rls_environment();
  if v_org_claim is null or v_env_claim is null then
    return jsonb_build_object('success', false, 'error', 'Sessão sem organização/ambiente.');
  end if;
  if p_organization_id is distinct from v_org_claim
     or p_environment is distinct from v_env_claim then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if p_environment not in ('production', 'test') then
    return jsonb_build_object('success', false, 'error', 'Ambiente inválido.');
  end if;
  if not public.user_can('receivables.update') then
    return jsonb_build_object('success', false, 'error', 'Sem permissão para receber parcela.');
  end if;
  if coalesce(p_idempotency_key, '') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.');
  end if;
  if coalesce(p_amount_paid, 0) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Informe um valor maior que zero.');
  end if;
  if p_date is null then
    return jsonb_build_object('success', false, 'error', 'Informe a data do recebimento.');
  end if;

  v_hash := md5(concat_ws('|', p_installment_id, p_amount_paid, p_date,
    coalesce(p_description, ''), p_account_id, p_category_id,
    coalesce(p_payment_method, ''), coalesce(p_interest, 0),
    coalesce(p_fine, 0)));

  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text
    || '|receber_parcela|' || p_idempotency_key, 0));

  select * into v_existing
    from public.app_idempotency_keys
   where environment = p_environment
     and organization_id = p_organization_id
     and operation = 'receber_parcela'
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra o recebimento e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  select * into v_inst
    from public.installments
   where id = p_installment_id
     and environment = p_environment
     and organization_id = p_organization_id
   for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Parcela não encontrada neste ambiente/organização.');
  end if;
  if coalesce(v_inst.is_excess, false)
     or coalesce(v_inst.kind, 'honorarios') = 'excedente' then
    return jsonb_build_object('success', false, 'error', 'Parcela de excedente já está quitada e não pode ser recebida.');
  end if;
  if v_inst.status in ('Cancelada', 'Cancelado') then
    return jsonb_build_object('success', false, 'error', 'Parcela cancelada não pode ser recebida.');
  end if;
  if v_inst.status in ('Reabsorvida', 'Reabsorvido') then
    return jsonb_build_object('success', false, 'error', 'Parcela reabsorvida não pode ser recebida; o saldo voltou para a parcela mãe.');
  end if;

  -- Trava da árvore: nó com filha ativa não é folha e não recebe.
  -- Aponta a folha ativa mais funda (onde o saldo realmente está).
  with recursive tree as (
    select i.id, i.parent_installment_id, i.installment_path,
           i."installmentNumber", 1 as nivel
      from public.installments i
     where i.parent_installment_id = v_inst.id
       and i.environment = p_environment
       and i.organization_id = p_organization_id
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
       and i.status not in ('Reabsorvida', 'Reabsorvido',
                            'Cancelada', 'Cancelado')
    union all
    select i.id, i.parent_installment_id, i.installment_path,
           i."installmentNumber", t.nivel + 1
      from public.installments i
      join tree t on i.parent_installment_id = t.id
     where i.environment = p_environment
       and i.organization_id = p_organization_id
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
       and i.status not in ('Reabsorvida', 'Reabsorvido',
                            'Cancelada', 'Cancelado')
  )
  select coalesce(nullif(btrim(t.installment_path), ''),
                  t."installmentNumber"::text)
    into v_folha_rotulo
    from tree t
   where not exists (select 1 from tree f
                      where f.parent_installment_id = t.id)
   order by t.nivel desc, t.id
   limit 1;
  if v_folha_rotulo is not null then
    return jsonb_build_object('success', false,
      'error', 'Esta parcela já foi desdobrada e o saldo está na parcela '
               || v_folha_rotulo
               || ': receba nela. Nada foi gravado.');
  end if;

  if v_inst.status in ('Quitado', 'Quitada', 'Paga', 'Pago') then
    return jsonb_build_object('success', false, 'error', 'Parcela já quitada.');
  end if;
  if v_inst.status not in ('Aberto', 'Aberta', 'Parcial', 'Atrasada',
                           'Prorrogada', 'Prorrogado',
                           'Estornado', 'Estornada',
                           'Antecipado', 'Antecipada') then
    return jsonb_build_object('success', false,
      'error', 'Parcela em situação não reconhecida para recebimento: '
               || coalesce(v_inst.status, '(sem situação)')
               || '. Nada foi gravado.');
  end if;

  select status into v_contract_status
    from public.contracts
   where id = v_inst.contract_id
     and environment = p_environment
     and organization_id = p_organization_id
   for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato da parcela não encontrado neste ambiente/organização.');
  end if;
  if v_contract_status in ('Cancelado', 'Cancelada') then
    return jsonb_build_object('success', false, 'error', 'Contrato cancelado não pode receber parcela.');
  end if;

  if p_account_id is null or not exists (
       select 1 from public.bank_accounts
        where id = p_account_id and environment = p_environment
          and organization_id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Conta fora deste ambiente/organização.');
  end if;
  if p_category_id is null or not exists (
       select 1 from public.financial_categories
        where id = p_category_id and environment = p_environment
          and organization_id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Categoria fora deste ambiente/organização.');
  end if;

  v_saldo := coalesce(v_inst.amount, 0) - coalesce(v_inst."amountPaid", 0);
  if v_saldo <= 0.005 then
    return jsonb_build_object('success', false, 'error', 'Parcela sem saldo em aberto.');
  end if;
  v_aplicado := least(p_amount_paid, v_saldo);
  v_excedente := greatest(p_amount_paid - v_saldo, 0);
  v_novo_saldo := greatest(v_saldo - v_aplicado, 0);

  -- Pagamento e caixa pelo valor cheio, vinculados a este nó.
  insert into public.payments (
    installment_id, payment_date, amount, description, account_id,
    category_id, payment_method, type, environment, organization_id)
  values (
    p_installment_id, p_date::timestamp with time zone, p_amount_paid,
    coalesce(nullif(p_description, ''), 'Recebimento de parcela'),
    p_account_id, p_category_id, p_payment_method, 'payment',
    p_environment, p_organization_id)
  returning id into v_payment_id;

  insert into public.financial_transactions (
    date, amount, type, account_id, category_id, description,
    environment, organization_id)
  values (
    p_date, p_amount_paid, 'income', p_account_id, p_category_id,
    coalesce(nullif(p_description, ''), 'Recebimento de parcela'),
    p_environment, p_organization_id)
  returning id into v_transaction_id;

  -- O nó fecha Quitado com o pagamento dele (parcial ou cheio):
  -- é a trava que impede saldo duplicado e irmã pelo mesmo saldo.
  v_novo_pago := coalesce(v_inst."amountPaid", 0) + v_aplicado;
  update public.installments
     set "amountPaid" = v_novo_pago, status = 'Quitado'
   where id = p_installment_id
     and environment = p_environment
     and organization_id = p_organization_id;

  -- Parcial: nasce a folha residual com o saldo, mesmo vencimento,
  -- herdando tipo/GPS/despesa do nó (totais por tipo não se misturam).
  if v_novo_saldo > 0.005 then
    select coalesce(max("installmentNumber"), 0) + 1
      into v_numero_novo
      from public.installments
     where contract_id = v_inst.contract_id
       and environment = p_environment
       and organization_id = p_organization_id;

    v_path_pai := coalesce(nullif(btrim(v_inst.installment_path), ''),
                           v_inst."installmentNumber"::text);
    select count(*)::integer + 1
      into v_indice_filha
      from public.installments
     where parent_installment_id = p_installment_id
       and environment = p_environment
       and organization_id = p_organization_id;
    v_child_path := v_path_pai || '.' || v_indice_filha::text;

    insert into public.installments (
      contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
      status, environment, organization_id, parent_installment_id,
      installment_path, type, kind, gps_guide_id, gps_competence,
      awaiting_benefit, expense_id, is_excess)
    values (
      v_inst.contract_id, v_numero_novo, v_inst."dueDate",
      v_novo_saldo, 0, 'Aberto', p_environment, p_organization_id,
      p_installment_id, v_child_path,
      coalesce(v_inst.type, 'income'),
      coalesce(v_inst.kind, 'honorarios'), v_inst.gps_guide_id,
      v_inst.gps_competence, coalesce(v_inst.awaiting_benefit, false),
      v_inst.expense_id, false)
    returning id into v_child_id;
  end if;

  -- Excedente acima do saldo da folha: parcela quitada vinculada ao
  -- pagamento, fora da árvore, sem comissão e fora dos totais.
  if v_excedente > 0.005 then
    select coalesce(max("installmentNumber"), 0) + 1
      into v_numero_novo
      from public.installments
     where contract_id = v_inst.contract_id
       and environment = p_environment
       and organization_id = p_organization_id;

    insert into public.installments (
      contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
      status, environment, organization_id,
      is_excess, excess_of_payment_id, excess_of_installment_id,
      parent_installment_id, installment_path, type, kind, expense_id)
    values (
      v_inst.contract_id, v_numero_novo, p_date,
      v_excedente, v_excedente, 'Quitado', p_environment, p_organization_id,
      true, v_payment_id, p_installment_id,
      null, null, coalesce(v_inst.type, 'income'), 'excedente', null)
    returning id into v_excess_id;
  end if;

  v_totais := public._app_recalcular_totais_contrato(
    v_inst.contract_id, p_environment, p_organization_id);

  v_result := jsonb_build_object(
    'success', true,
    'payment_id', v_payment_id,
    'transaction_id', v_transaction_id,
    'installment_id', v_inst.id,
    'child_installment_id', v_child_id,
    'child_installment_path', v_child_path,
    'leaf_installment_id', coalesce(v_child_id, v_inst.id),
    'excess_installment_id', v_excess_id,
    'excess_amount', v_excedente,
    'applied_amount', v_aplicado,
    'amount_paid', v_novo_pago,
    'balance', v_novo_saldo,
    'new_balance', v_novo_saldo,
    'saldo_restante', v_novo_saldo,
    'installment_status', 'Quitado',
    'new_received', (v_totais ->> 'amount_received')::numeric,
    'new_receivable', (v_totais ->> 'amount_receivable')::numeric,
    'new_status', v_totais ->> 'status',
    'contract_status', v_totais ->> 'status',
    'contract_totals', v_totais,
    'totals', v_totais -> 'totals',
    'replayed', false);

  insert into public.app_idempotency_keys (
    environment, organization_id, operation, idempotency_key,
    payload_hash, result)
  values (
    p_environment, p_organization_id, 'receber_parcela',
    p_idempotency_key, v_hash, v_result);

  return v_result;
end;
$function$;

revoke all on function public.app_receber_parcela_v2(
  bigint, numeric, date, text, bigint, bigint, text, bigint,
  numeric, numeric, text, text, uuid) from public, anon;
grant execute on function public.app_receber_parcela_v2(
  bigint, numeric, date, text, bigint, bigint, text, bigint,
  numeric, numeric, text, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- estornar --
create or replace function public.app_estornar_pagamento_v2(
  p_payment_id uuid,
  p_reason text,
  p_collapse boolean,
  p_user_id bigint,
  p_idempotency_key text,
  p_environment text,
  p_organization_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
-- restauracao-modelo-residual-20261217: estorno por pagamento com
-- colapso nível a nível. Descendente ativo com pagamento barra;
-- descendentes sem pagamento são reabsorvidos e o nó volta a dever
-- o valor cheio dele. Dinheiro volta para a conta ORIGINAL.
declare
  v_org_claim uuid;
  v_env_claim text;
  v_hash text;
  v_hash_legado text;
  v_existing record;
  v_pay record;
  v_inst record;
  v_descendants bigint[] := '{}';
  v_pago_rotulo text;
  v_excess_amount numeric := 0;
  v_aplicado numeric;
  v_novo_pago numeric;
  v_novo_saldo numeric;
  v_novo_status text;
  v_collapsed integer := 0;
  v_reversal_id uuid;
  v_transaction_id bigint;
  v_totais jsonb;
  v_result jsonb;
begin
  v_org_claim := public._tenant_claim_organization_id();
  v_env_claim := public._rls_environment();
  if v_org_claim is null or v_env_claim is null then
    return jsonb_build_object('success', false, 'error', 'Sessão sem organização/ambiente.');
  end if;
  if p_organization_id is distinct from v_org_claim
     or p_environment is distinct from v_env_claim then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if p_environment not in ('production', 'test') then
    return jsonb_build_object('success', false, 'error', 'Ambiente inválido.');
  end if;
  if not public.user_can('receivables.update') then
    return jsonb_build_object('success', false, 'error', 'Sem permissão para estornar pagamento.');
  end if;
  if coalesce(p_idempotency_key, '') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.');
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    return jsonb_build_object('success', false, 'error', 'Informe o motivo do estorno.');
  end if;

  -- p_collapse fora do hash principal: o hash legado (com colapso)
  -- ainda é aceito no replay de chaves gravadas antes.
  v_hash := md5(concat_ws('|', p_payment_id, btrim(p_reason)));
  v_hash_legado := md5(concat_ws('|', p_payment_id, btrim(p_reason),
                                 coalesce(p_collapse, false)));

  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text
    || '|estornar_pagamento|' || p_idempotency_key, 0));

  select * into v_existing
    from public.app_idempotency_keys
   where environment = p_environment
     and organization_id = p_organization_id
     and operation = 'estornar_pagamento'
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash not in (v_hash, v_hash_legado) then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra o estorno e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  select * into v_pay
    from public.payments
   where id = p_payment_id
     and environment = p_environment
     and organization_id = p_organization_id
   for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Pagamento não encontrado neste ambiente/organização.');
  end if;
  if coalesce(v_pay.type, 'payment') <> 'payment' then
    return jsonb_build_object('success', false, 'error', 'Só recebimento pode ser estornado.');
  end if;
  if coalesce(v_pay.amount, 0) <= 0 then
    return jsonb_build_object('success', false, 'error', 'Pagamento sem valor para estornar.');
  end if;
  if exists (select 1 from public.payments
              where type = 'reversal' and reverses_payment_id = p_payment_id
                and environment = p_environment
                and organization_id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Pagamento já estornado. Nada foi gravado.');
  end if;
  if v_pay.account_id is null or not exists (
       select 1 from public.bank_accounts
        where id = v_pay.account_id and environment = p_environment
          and organization_id = p_organization_id) then
    return jsonb_build_object('success', false,
      'error', 'Conta do recebimento original não encontrada neste ambiente/organização. Nada foi gravado.');
  end if;

  select * into v_inst
    from public.installments
   where id = v_pay.installment_id
     and environment = p_environment
     and organization_id = p_organization_id
   for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Parcela do pagamento não encontrada neste ambiente/organização.');
  end if;
  if coalesce(v_inst.is_excess, false)
     or coalesce(v_inst.kind, 'honorarios') = 'excedente' then
    return jsonb_build_object('success', false, 'error', 'Parcela de excedente não é estornada diretamente; estorne o pagamento que a gerou.');
  end if;
  if v_inst.status in ('Cancelada', 'Cancelado') then
    return jsonb_build_object('success', false, 'error', 'Parcela cancelada não pode ser estornada.');
  end if;
  if v_inst.status in ('Reabsorvida', 'Reabsorvido') then
    return jsonb_build_object('success', false, 'error', 'Parcela reabsorvida não pode ser estornada; estorne o pagamento na parcela mãe.');
  end if;
  if v_inst.status not in ('Aberto', 'Aberta', 'Parcial', 'Atrasada',
                           'Prorrogada', 'Prorrogado',
                           'Estornado', 'Estornada',
                           'Antecipado', 'Antecipada',
                           'Quitado', 'Quitada', 'Paga', 'Pago') then
    return jsonb_build_object('success', false,
      'error', 'Parcela em situação não reconhecida para estorno: '
               || coalesce(v_inst.status, '(sem situação)')
               || '. Nada foi gravado.');
  end if;

  -- Descendentes ativos da árvore (sem excedente), travados.
  perform 1 from public.installments i
   where i.environment = p_environment
     and i.organization_id = p_organization_id
     and i.contract_id = v_inst.contract_id
   order by i.id
   for update;
  with recursive tree as (
    select i.id, i.installment_path, i."installmentNumber",
           coalesce(i."amountPaid", 0) as pago, 1 as nivel
      from public.installments i
     where i.parent_installment_id = v_inst.id
       and i.environment = p_environment
       and i.organization_id = p_organization_id
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
       and i.status not in ('Reabsorvida', 'Reabsorvido',
                            'Cancelada', 'Cancelado')
    union all
    select i.id, i.installment_path, i."installmentNumber",
           coalesce(i."amountPaid", 0), t.nivel + 1
      from public.installments i
      join tree t on i.parent_installment_id = t.id
     where i.environment = p_environment
       and i.organization_id = p_organization_id
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
       and i.status not in ('Reabsorvida', 'Reabsorvido',
                            'Cancelada', 'Cancelado')
  )
  select coalesce(array_agg(id), '{}'),
         (select coalesce(nullif(btrim(t2.installment_path), ''),
                          t2."installmentNumber"::text)
            from tree t2
           where t2.pago > 0.005
              or exists (select 1 from public.payments p
                          where p.installment_id = t2.id
                            and coalesce(p.type, 'payment') = 'payment'
                            and p.environment = p_environment
                            and p.organization_id = p_organization_id
                            and not exists (
                              select 1 from public.payments r
                               where r.type = 'reversal'
                                 and r.reverses_payment_id = p.id
                                 and r.environment = p_environment
                                 and r.organization_id = p_organization_id))
           order by t2.nivel desc, t2.id
           limit 1)
    into v_descendants, v_pago_rotulo
    from tree;

  if coalesce(array_length(v_descendants, 1), 0) > 0 then
    if not coalesce(p_collapse, false) then
      return jsonb_build_object('success', false,
        'error', 'Parcela com desdobramento: use Desfazer desdobramento para estornar. Nada foi gravado.');
    end if;
    -- Colapso nível a nível: nível de baixo com pagamento barra.
    if v_pago_rotulo is not null then
      return jsonb_build_object('success', false,
        'error', 'A parcela ' || v_pago_rotulo
                 || ' tem pagamento: estorne o pagamento dela antes de desfazer este desdobramento. Nada foi gravado.');
    end if;
  end if;

  -- Excedente ativo vinculado a este pagamento sai junto.
  select coalesce(sum(amount), 0) into v_excess_amount
    from public.installments
   where excess_of_payment_id = p_payment_id
     and coalesce(is_excess, false)
     and status not in ('Cancelada', 'Cancelado',
                        'Reabsorvida', 'Reabsorvido')
     and environment = p_environment
     and organization_id = p_organization_id;

  v_aplicado := v_pay.amount - v_excess_amount;
  if v_aplicado < -0.005 then
    return jsonb_build_object('success', false,
      'error', 'Excedente vinculado maior que o pagamento; confira antes de estornar. Nada foi gravado.');
  end if;
  v_aplicado := greatest(v_aplicado, 0);
  if v_aplicado > coalesce(v_inst."amountPaid", 0) + 0.005 then
    return jsonb_build_object('success', false,
      'error', 'Valor pago da parcela é menor que o valor aplicado deste pagamento; estorno recusado para não deixar a parcela negativa. Nada foi gravado.');
  end if;

  v_novo_pago := greatest(coalesce(v_inst."amountPaid", 0) - v_aplicado, 0);
  v_novo_saldo := greatest(coalesce(v_inst.amount, 0) - v_novo_pago, 0);
  v_novo_status := case
    when v_novo_pago <= 0.005 then 'Estornado'
    when v_novo_saldo <= 0.005 then 'Quitado'
    else 'Parcial' end;

  -- Reversão vinculada, na conta ORIGINAL do recebimento.
  insert into public.payments (
    installment_id, payment_date, amount, description, account_id,
    category_id, type, reverses_payment_id, environment, organization_id)
  values (
    v_pay.installment_id, current_date::timestamp with time zone, v_pay.amount,
    'Estorno: ' || btrim(p_reason),
    v_pay.account_id, v_pay.category_id, 'reversal', p_payment_id,
    p_environment, p_organization_id)
  returning id into v_reversal_id;

  -- Caixa: saída do valor cheio na conta original, vinculada.
  insert into public.financial_transactions (
    date, amount, type, account_id, category_id, description,
    reverses_payment_id, environment, organization_id)
  values (
    current_date, v_pay.amount, 'expense', v_pay.account_id,
    v_pay.category_id,
    'Estorno de recebimento: ' || btrim(p_reason),
    p_payment_id, p_environment, p_organization_id)
  returning id into v_transaction_id;

  -- Parcela de excedente vinculada: cancelada, vínculo preservado.
  update public.installments
     set status = 'Cancelada', "amountPaid" = 0
   where excess_of_payment_id = p_payment_id
     and coalesce(is_excess, false)
     and status not in ('Cancelada', 'Cancelado',
                        'Reabsorvida', 'Reabsorvido')
     and environment = p_environment
     and organization_id = p_organization_id;

  -- Colapso: descendentes sem pagamento reabsorvidos (fora da tela e
  -- dos totais, preservados para auditoria, sem pai/caminho).
  if coalesce(array_length(v_descendants, 1), 0) > 0 then
    update public.installments
       set status = 'Reabsorvida', amount = 0, "amountPaid" = 0,
           parent_installment_id = null, installment_path = null
     where id = any(v_descendants)
       and environment = p_environment
       and organization_id = p_organization_id;
    get diagnostics v_collapsed = row_count;
  end if;

  -- O nó volta a dever o valor cheio dele (folha de novo).
  update public.installments
     set "amountPaid" = v_novo_pago, status = v_novo_status
   where id = v_inst.id
     and environment = p_environment
     and organization_id = p_organization_id;

  v_totais := public._app_recalcular_totais_contrato(
    v_inst.contract_id, p_environment, p_organization_id);

  v_result := jsonb_build_object(
    'success', true,
    'reversal_payment_id', v_reversal_id,
    'transaction_id', v_transaction_id,
    'installment_id', v_inst.id,
    'account_id', v_pay.account_id,
    'amount', v_pay.amount,
    'excess_amount', v_excess_amount,
    'applied_amount', v_aplicado,
    'collapsed_count', v_collapsed,
    'reabsorbed_installment_ids', to_jsonb(v_descendants),
    'amount_paid', v_novo_pago,
    'balance', v_novo_saldo,
    'new_balance', v_novo_saldo,
    'saldo_restante', v_novo_saldo,
    'installment_status', v_novo_status,
    'new_received', (v_totais ->> 'amount_received')::numeric,
    'new_receivable', (v_totais ->> 'amount_receivable')::numeric,
    'new_status', v_totais ->> 'status',
    'contract_status', v_totais ->> 'status',
    'contract_totals', v_totais,
    'totals', v_totais -> 'totals',
    'replayed', false);

  insert into public.app_idempotency_keys (
    environment, organization_id, operation, idempotency_key,
    payload_hash, result)
  values (
    p_environment, p_organization_id, 'estornar_pagamento',
    p_idempotency_key, v_hash, v_result);

  return v_result;
end;
$function$;

revoke all on function public.app_estornar_pagamento_v2(
  uuid, text, boolean, bigint, text, text, uuid) from public, anon;
grant execute on function public.app_estornar_pagamento_v2(
  uuid, text, boolean, bigint, text, text, uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------- integração --
-- Relatório A Receber: só folhas ativas contam/lista (mãe Parcial da
-- Fase 2 não duplica com a filha), com caminho/pai/excedente nas
-- linhas e paginação depois do filtro. Base: definição versionada
-- de docs/SQL-RELATORIOS-CORRECAO-FORWARD-20261216.sql.
create or replace function public.app_report_a_receber(
  p_environment text, p_organization_id uuid,
  p_start date, p_end date, p_show_all boolean,
  p_search text, p_tag text, p_status_filter text,
  p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
-- restauracao-modelo-residual-20261217: saldo só da folha ativa.
declare v_err text; v_result jsonb;
begin
  v_err := public._app_report_scope_error(p_environment, p_organization_id);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  with filtered as (
    select i.id, i.amount, i."amountPaid" as amount_paid, i."dueDate" as due_date,
           i.status, i."installmentNumber" as installment_number, i.contract_id,
           i.installment_path, i.parent_installment_id,
           coalesce(i.is_excess, false) as is_excess,
           coalesce(i.kind, 'honorarios') as kind,
           i.expense_id, ex.type as expense_type, i.gps_guide_id,
           case
             when i.expense_id is not null then 'Despesa financiada'
             when coalesce(i.kind, 'honorarios') = 'gps_reembolso' then 'Reembolso GPS'
             else 'Honorários' end as type_label,
           c."processNumber" as process_number, c.status as contract_status,
           cl.name as client_name, cl.tags as client_tags,
           greatest(coalesce(i.amount,0) - coalesce(i."amountPaid",0), 0) as remaining
      from public.installments i
      join public.contracts c on c.id = i.contract_id
        and c.environment = p_environment and c.organization_id = p_organization_id
      left join public.clients cl on cl.id = c.client_id
        and cl.environment = p_environment and cl.organization_id = p_organization_id
      left join public.contract_expenses ex on ex.id = i.expense_id
        and ex.environment = p_environment and ex.organization_id = p_organization_id
     where i.environment = p_environment
       and i.organization_id = p_organization_id
       and i.status in ('Aberto', 'Aberta', 'Parcial', 'Atrasada', 'Atrasado',
                        'Prorrogada', 'Prorrogado',
                        'Estornado', 'Estornada', 'Antecipado', 'Antecipada')
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
       and c.status not in ('Cancelado', 'Cancelada')
       and coalesce(i.amount,0) - coalesce(i."amountPaid",0) > 0.005
       and not exists (
         select 1 from public.installments f
          where f.parent_installment_id = i.id
            and f.environment = p_environment
            and f.organization_id = p_organization_id
            and coalesce(f.is_excess, false) = false
            and coalesce(f.kind, 'honorarios') <> 'excedente'
            and f.status not in ('Reabsorvida', 'Reabsorvido',
                                 'Cancelada', 'Cancelado'))
       and (coalesce(p_show_all, true)
            or (i."dueDate" >= p_start and i."dueDate" <= p_end))
       and (coalesce(p_search, '') = ''
            or cl.name ilike '%' || p_search || '%'
            or c."processNumber" ilike '%' || p_search || '%')
       and (coalesce(p_tag, '') = '' or cl.tags::text ilike '%' || p_tag || '%')
       and (coalesce(p_status_filter, 'all') = 'all'
            or (p_status_filter = 'pending' and i."dueDate" >= current_date)
            or (p_status_filter = 'overdue' and i."dueDate" < current_date))
  )
  select jsonb_build_object(
    'success', true,
    'total_count', (select count(*) from filtered),
    'totals', jsonb_build_object(
      'total_pendente', (select coalesce(sum(remaining),0) from filtered),
      'subtotal_honorarios', (select coalesce(sum(remaining),0) from filtered
                               where type_label = 'Honorários'),
      'subtotal_gps', (select coalesce(sum(remaining),0) from filtered
                        where type_label = 'Reembolso GPS'),
      'subtotal_despesas', (select coalesce(sum(remaining),0) from filtered
                             where type_label = 'Despesa financiada'),
      'vencendo_este_mes', (select coalesce(sum(remaining),0) from filtered
        where date_trunc('month', due_date) = date_trunc('month', current_date)),
      'total_em_atraso', (select coalesce(sum(remaining),0) from filtered
        where due_date < current_date),
      'total_residuais', (select coalesce(sum(remaining),0) from filtered
        where parent_installment_id is not null)),
    'rows', coalesce((select jsonb_agg(row_to_json(f) order by f.due_date, f.id)
                        from (select * from filtered order by due_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f), '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;

revoke all on function public.app_report_a_receber(
  text, uuid, date, date, boolean, text, text, text, int, int)
  from public, anon;
grant execute on function public.app_report_a_receber(
  text, uuid, date, date, boolean, text, text, text, int, int)
  to authenticated;

-- Previsão/fluxo: previstas de 30 dias só de folhas ativas, sem
-- excedente, contrato conferido no escopo. Base: definição
-- versionada de docs/SQL-CORRECAO-CASHFLOW-HOME-AGREGADO-20261216.sql.
create or replace function public.app_cashflow_home(
  p_environment text,
  p_organization_id uuid,
  p_hoje date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
-- restauracao-modelo-residual-20261217: previstas só de folhas ativas.
declare
  v_org_claim uuid;
  v_env_claim text;
  v_inicio_mes date;
  v_result jsonb;
begin
  v_org_claim := public._tenant_claim_organization_id();
  v_env_claim := public._rls_environment();

  if v_org_claim is null or v_env_claim is null then
    return jsonb_build_object('success', false, 'error', 'Sessão sem organização/ambiente.');
  end if;
  if p_organization_id is distinct from v_org_claim
     or p_environment is distinct from v_env_claim then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if p_environment not in ('production', 'test') then
    return jsonb_build_object('success', false, 'error', 'Ambiente inválido.');
  end if;
  if not public.user_can('cashflow.read') then
    return jsonb_build_object('success', false, 'error', 'Sem permissão para o fluxo de caixa.');
  end if;

  v_inicio_mes := date_trunc('month', p_hoje)::date;

  select jsonb_build_object(
    'success', true,
    'environment', p_environment,
    'organization_id', p_organization_id,
    'saldo_total', coalesce((
      select sum(coalesce(current_balance, 0))
        from public.bank_accounts
       where environment = p_environment
         and organization_id = p_organization_id), 0),
    'entradas_mes', coalesce((
      select sum(amount) from public.financial_transactions
       where environment = p_environment
         and organization_id = p_organization_id
         and type = 'income'
         and date >= v_inicio_mes and date <= p_hoje), 0),
    'saidas_mes', coalesce((
      select sum(amount) from public.financial_transactions
       where environment = p_environment
         and organization_id = p_organization_id
         and type = 'expense'
         and date >= v_inicio_mes and date <= p_hoje), 0),
    'maior_saida_mes', coalesce((
      select max(amount) from public.financial_transactions
       where environment = p_environment
         and organization_id = p_organization_id
         and type = 'expense'
         and date >= v_inicio_mes and date <= p_hoje), 0),
    'receitas_previstas_30d', coalesce((
      select sum(greatest(0, coalesce(i.amount, 0) - coalesce(i."amountPaid", 0)))
        from public.installments i
        left join public.contracts c on c.id = i.contract_id
          and c.environment = p_environment
          and c.organization_id = p_organization_id
       where i.environment = p_environment
         and i.organization_id = p_organization_id
         and i.type = 'income'
         and i.status in ('Aberto', 'Aberta', 'Parcial', 'Atrasada',
                          'Atrasado', 'Prorrogada', 'Prorrogado',
                          'Estornado', 'Estornada')
         and coalesce(i.is_excess, false) = false
         and coalesce(i.kind, 'honorarios') <> 'excedente'
         and not exists (
           select 1 from public.installments f
            where f.parent_installment_id = i.id
              and f.environment = p_environment
              and f.organization_id = p_organization_id
              and coalesce(f.is_excess, false) = false
              and coalesce(f.kind, 'honorarios') <> 'excedente'
              and f.status not in ('Reabsorvida', 'Reabsorvido',
                                   'Cancelada', 'Cancelado'))
         and coalesce(c.status, '') not in ('Cancelado', 'Cancelada')
         and i."dueDate" >= p_hoje
         and i."dueDate" <= p_hoje + 30), 0),
    'saidas_previstas_30d', coalesce((
      select sum(greatest(0, coalesce(i.amount, 0) - coalesce(i."amountPaid", 0)))
        from public.installments i
        left join public.contracts c on c.id = i.contract_id
          and c.environment = p_environment
          and c.organization_id = p_organization_id
       where i.environment = p_environment
         and i.organization_id = p_organization_id
         and i.type = 'expense'
         and i.status in ('Aberto', 'Aberta', 'Parcial', 'Atrasada',
                          'Atrasado', 'Prorrogada', 'Prorrogado',
                          'Estornado', 'Estornada')
         and coalesce(i.is_excess, false) = false
         and coalesce(i.kind, 'honorarios') <> 'excedente'
         and not exists (
           select 1 from public.installments f
            where f.parent_installment_id = i.id
              and f.environment = p_environment
              and f.organization_id = p_organization_id
              and coalesce(f.is_excess, false) = false
              and coalesce(f.kind, 'honorarios') <> 'excedente'
              and f.status not in ('Reabsorvida', 'Reabsorvido',
                                   'Cancelada', 'Cancelado'))
         and coalesce(c.status, '') not in ('Cancelado', 'Cancelada')
         and i."dueDate" >= p_hoje
         and i."dueDate" <= p_hoje + 30), 0),
    'serie_30d', coalesce((
      select jsonb_agg(jsonb_build_object(
               'date', x.dia,
               'entradas', x.entradas,
               'saidas', x.saidas)
             order by x.dia)
        from (
          select d.dia as dia,
                 coalesce(sum(t.amount) filter (where t.type = 'income'), 0) as entradas,
                 coalesce(sum(t.amount) filter (where t.type = 'expense'), 0) as saidas
            from generate_series(p_hoje - 29, p_hoje, interval '1 day') as d(dia)
            left join public.financial_transactions t
              on t.date = d.dia::date
             and t.environment = p_environment
             and t.organization_id = p_organization_id
           group by d.dia
        ) x), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;

revoke all on function public.app_cashflow_home(text, uuid, date)
  from public, anon;
grant execute on function public.app_cashflow_home(text, uuid, date)
  to authenticated;

-- View de previsão do dashboard: mesmas colunas da definição
-- versionada, só folhas ativas. Base:
-- docs/SQL-CORRECAO-VIEWS-DASHBOARD-20261216.sql.
create or replace view public.vw_cash_flow_forecast
with (security_invoker = true) as
select
  i.id::bigint as installment_id,
  i.contract_id::bigint as contract_id,
  i."dueDate"::date as due_date,
  i.amount::numeric(12,2) as amount,
  coalesce(i."amountPaid", 0)::numeric(12,2) as paid_amount,
  i.status::text as status,
  greatest(i.amount - coalesce(i."amountPaid", 0), 0)::numeric
    as expected_amount,
  i.environment::text as environment,
  i.organization_id::uuid as organization_id
from public.installments i
join public.contracts c
  on c.id = i.contract_id
 and c.environment = i.environment
 and c.organization_id = i.organization_id
where i.status in ('Aberto', 'Aberta', 'Parcial', 'Atrasada', 'Atrasado',
                   'Prorrogada', 'Prorrogado', 'Estornado', 'Estornada')
  and c.status not in ('Cancelado', 'Cancelada')
  and coalesce(i.is_excess, false) = false
  and coalesce(i.kind, 'honorarios') <> 'excedente'
  and not exists (
    select 1 from public.installments f
     where f.parent_installment_id = i.id
       and f.environment = i.environment
       and f.organization_id = i.organization_id
       and coalesce(f.is_excess, false) = false
       and coalesce(f.kind, 'honorarios') <> 'excedente'
       and f.status not in ('Reabsorvida', 'Reabsorvido',
                            'Cancelada', 'Cancelado'));

grant select on public.vw_cash_flow_forecast to authenticated;

-- View da lista de Contas a Receber: colunas exatas do VERIFY vivo,
-- cálculo por folhas. Recebido soma os nós ativos (limitado ao valor
-- de cada nó, excedente fora); a receber, próximo vencimento e
-- atraso somam/contam SÓ folhas ativas com saldo. contract_value é
-- o total dos títulos do contrato (recebido + saldo das folhas,
-- honorários+GPS+despesas), para a tela derivar A Receber sem
-- duplicar; contrato cancelado mantém o valor gravado e saldo zero.
create or replace view public.contract_receivables_summary
with (security_invoker = true) as
with ativas as (
  select i.*,
         least(greatest(coalesce(i."amountPaid", 0), 0),
               greatest(coalesce(i.amount, 0), 0)) as recebido_no,
         greatest(coalesce(i.amount, 0)
                  - coalesce(i."amountPaid", 0), 0) as saldo_no,
         not exists (
           select 1 from public.installments f
            where f.parent_installment_id = i.id
              and f.environment = i.environment
              and f.organization_id = i.organization_id
              and coalesce(f.is_excess, false) = false
              and coalesce(f.kind, 'honorarios') <> 'excedente'
              and f.status not in ('Reabsorvida', 'Reabsorvido',
                                   'Cancelada', 'Cancelado')) as folha,
         i.status in ('Aberto', 'Aberta', 'Parcial', 'Atrasada',
                      'Atrasado', 'Prorrogada', 'Prorrogado',
                      'Estornado', 'Estornada') as aberta
    from public.installments i
   where coalesce(i.is_excess, false) = false
     and coalesce(i.kind, 'honorarios') <> 'excedente'
     and i.status not in ('Reabsorvida', 'Reabsorvido',
                          'Cancelada', 'Cancelado')
),
totais as (
  select c.id as contract_id,
         coalesce(sum(a.recebido_no), 0) as amount_received,
         case when c.status in ('Cancelado', 'Cancelada') then 0
              else coalesce(sum(a.saldo_no) filter (where a.folha), 0)
         end as amount_to_receive,
         case when c.status in ('Cancelado', 'Cancelada') then null
              else min(a."dueDate") filter (
                     where a.folha and a.aberta and a.saldo_no > 0)
         end as next_due_date,
         case when c.status in ('Cancelado', 'Cancelada') then 0
              else coalesce(sum(a.saldo_no) filter (
                     where a.folha and a.aberta and a.saldo_no > 0
                       and a."dueDate" < current_date), 0)
         end as overdue_amount,
         case when c.status in ('Cancelado', 'Cancelada') then 0
              else count(*) filter (
                     where a.folha and a.aberta and a.saldo_no > 0
                       and a."dueDate" < current_date)
         end as overdue_installments
    from public.contracts c
    left join ativas a
      on a.contract_id = c.id
     and a.environment = c.environment
     and a.organization_id = c.organization_id
   group by c.id, c.status
)
select c.id::bigint as contract_id,
       cl.name::text as client_name,
       c."processNumber"::text as "processNumber",
       (case when c.status in ('Cancelado', 'Cancelada')
               or (t.amount_received = 0 and t.amount_to_receive = 0)
             then coalesce(c."contractValue", 0)
             else t.amount_received + t.amount_to_receive
        end)::numeric(12,2) as contract_value,
       t.amount_received::numeric(12,2) as amount_received,
       t.amount_to_receive::numeric(12,2) as amount_to_receive,
       t.next_due_date::date as next_due_date,
       c.status::text as contract_status,
       c.environment::text as environment,
       t.overdue_amount::numeric(12,2) as overdue_amount,
       t.overdue_installments::integer as overdue_installments,
       (t.overdue_amount > 0)::boolean as is_overdue,
       c.organization_id::uuid as organization_id
  from public.contracts c
  join totais t on t.contract_id = c.id
  left join public.clients cl
    on cl.id = c.client_id
   and cl.environment = c.environment
   and cl.organization_id = c.organization_id;

comment on view public.contract_receivables_summary is
  'restauracao-modelo-residual-20261217: recebido nos ativos, saldo/vencimento/atraso só folhas';
revoke all on public.contract_receivables_summary from public, anon;
grant select on public.contract_receivables_summary
  to authenticated, service_role;

-- Salvar contrato: proteção da árvore por âncoras na definição viva
-- (precedente das correções mínimas de 16/12). Cada âncora precisa
-- casar exatamente uma vez; se não casar, aborta nomeando e nada
-- muda — rode o VERIFY e envie a última linha.
do $$
declare
  v_sig constant text :=
    'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)';
  v_def text;
  v_patched text;
  v_match text;
  v_insert text;
  v_allowlist boolean;
begin
  v_def := pg_get_functiondef(to_regprocedure('public.' || v_sig));
  if v_def like '%restauracao-modelo-residual-20261217%' then
    raise notice 'app_salvar_contrato_v2 já protegida; nada a fazer.';
    return;
  end if;
  v_allowlist := v_def not like '%jsonb_populate_record%';
  v_patched := replace(v_def, chr(13), '');

  -- Âncora 1: replay de idempotência. Depois dele entra a
  -- pré-validação da árvore (antes de qualquer gravação).
  v_match := (regexp_match(v_patched,
    'return\s+v_existing\.result\s*\|\|\s*jsonb_build_object\(\s*''replayed''\s*,\s*true\s*\);\s*end\s+if;'))[1];
  if v_match is null
     or (length(v_patched) - length(replace(v_patched, v_match, '')))
        <> length(v_match) then
    raise exception 'Abortado: âncora 1 (replay de idempotência) não casou uma única vez em app_salvar_contrato_v2. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  v_insert := $patch$
  -- restauracao-modelo-residual-20261217: arvore preservada no salvar.
  -- Parcela nova nao nasce residual/excedente/despesa pelo salvamento;
  -- no da arvore (folha ou mae com filha ativa) volta intacto do
  -- wizard ou o salvamento e recusado, sem apagar o desdobramento.
  if exists (
    select 1 from jsonb_array_elements(p_installments) x
     where nullif(x->>'id','') is null
       and (nullif(x->>'parent_installment_id','') is not null
            or nullif(x->>'installment_path','') is not null
            or nullif(x->>'expense_id','') is not null
            or (coalesce(x->>'is_excess','') in ('true','false')
                and (x->>'is_excess')::boolean))) then
    return jsonb_build_object('success', false,
      'error', 'Parcela nova não nasce residual, excedente ou despesa salvando o contrato. Nada foi gravado.');
  end if;
  if p_contract_id is not null and exists (
    select 1 from public.installments i
     where i.contract_id = p_contract_id
       and i.environment = p_environment
       and i.organization_id = p_organization_id
       and i.status not in ('Reabsorvida', 'Reabsorvido',
                            'Cancelada', 'Cancelado')
       and (i.parent_installment_id is not null
            or exists (
              select 1 from public.installments f
               where f.parent_installment_id = i.id
                 and f.environment = p_environment
                 and f.organization_id = p_organization_id
                 and coalesce(f.is_excess, false) = false
                 and coalesce(f.kind, 'honorarios') <> 'excedente'
                 and f.status not in ('Reabsorvida', 'Reabsorvido',
                                      'Cancelada', 'Cancelado')))
       and not exists (
         select 1 from jsonb_array_elements(p_installments) x
          where coalesce(x->>'id','') ~ '^[0-9]+$'
            and (x->>'id')::bigint = i.id
            and coalesce(x->>'amount','') ~ '^[0-9]+(\.[0-9]+)?$'
            and abs((x->>'amount')::numeric
                    - coalesce(i.amount, 0)) <= 0.005
            and coalesce(x->>'amountPaid','0') ~ '^[0-9]+(\.[0-9]+)?$'
            and abs(coalesce(nullif(x->>'amountPaid','')::numeric, 0)
                    - coalesce(i."amountPaid", 0)) <= 0.005
            and coalesce(x->>'dueDate','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
            and (x->>'dueDate')::date = i."dueDate"::date
            and coalesce(x->>'status','') = i.status
            and coalesce(x->>'installmentNumber','') ~ '^[0-9]+$'
            and (x->>'installmentNumber')::int = i."installmentNumber"
            and coalesce(nullif(x->>'kind',''), 'honorarios')
                = coalesce(i.kind, 'honorarios')
            and (case when coalesce(x->>'parent_installment_id','')
                           ~ '^[0-9]+$'
                      then (x->>'parent_installment_id')::bigint end)
                is not distinct from i.parent_installment_id
            and nullif(x->>'installment_path','')
                is not distinct from i.installment_path
            and (case when coalesce(x->>'is_excess','')
                           in ('true','false')
                      then (x->>'is_excess')::boolean
                      else false end)
                = coalesce(i.is_excess, false)
            and (case when coalesce(x->>'expense_id','') ~ '^[0-9]+$'
                      then (x->>'expense_id')::bigint end)
                is not distinct from i.expense_id
            and (case when coalesce(x->>'gps_guide_id','') ~ '^[0-9]+$'
                      then (x->>'gps_guide_id')::bigint end)
                is not distinct from i.gps_guide_id)
  ) then
    return jsonb_build_object('success', false,
      'error', 'Parcela da árvore residual (1, 1.1, 1.1.1) é imutável na edição geral: devolva todas as parcelas da árvore intactas. Nada foi gravado.');
  end if;
$patch$;
  v_patched := replace(v_patched, v_match, v_match || v_insert);

  -- Âncora 2: delete do cronograma substituível nunca apaga folha
  -- nem mãe com filha ativa.
  v_match := (regexp_match(v_patched,
    'delete\s+from\s+public\.installments\s+where\s+contract_id\s*=\s*p_contract_id[^;]*not\s*\(\s*id\s*=\s*any\(v_payload_ids\)\s*\);'))[1];
  if v_match is null
     or (length(v_patched) - length(replace(v_patched, v_match, '')))
        <> length(v_match) then
    raise exception 'Abortado: âncora 2 (delete do cronograma) não casou uma única vez em app_salvar_contrato_v2. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  v_patched := replace(v_patched, v_match,
    left(v_match, length(v_match) - 1)
    || ' and parent_installment_id is null'
    || ' and not exists (select 1 from public.installments f'
    || ' where f.parent_installment_id = public.installments.id'
    || ' and f.environment = p_environment'
    || ' and f.organization_id = p_organization_id'
    || ' and coalesce(f.is_excess, false) = false'
    || ' and coalesce(f.kind, ''honorarios'') <> ''excedente'''
    || ' and f.status not in (''Reabsorvida'', ''Reabsorvido'','
    || ' ''Cancelada'', ''Cancelado''));');

  -- Âncora 3: totais finais pelo helper de folhas (não só honorários).
  v_match := (regexp_match(v_patched,
    'v_result\s*:=\s*jsonb_build_object\(\s*''success''\s*,\s*true\s*,\s*''contract_id''\s*,\s*v_contract_id\s*,\s*''replayed''\s*,\s*false\s*\);'))[1];
  if v_match is null
     or (length(v_patched) - length(replace(v_patched, v_match, '')))
        <> length(v_match) then
    raise exception 'Abortado: âncora 3 (resultado final) não casou uma única vez em app_salvar_contrato_v2. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;
  v_patched := replace(v_patched, v_match,
    'perform public._app_recalcular_totais_contrato('
    || 'v_contract_id, p_environment, p_organization_id);'
    || chr(10) || '  ' || v_match);

  -- Âncora 4 (só allowlist): folha não é renumerada nem sai do
  -- caminho; número final de nó da árvore é o número que ele já tem.
  if v_allowlist then
    v_match := (regexp_match(v_patched,
      'update\s+public\.installments\s+set\s+"installmentNumber"\s*=\s*-id[^;]*;'))[1];
    if v_match is null then
      raise exception 'Abortado: âncora 4 (renumeração temporária) não casou em app_salvar_contrato_v2 allowlist. Nada foi alterado; rode o VERIFY e envie a última linha.';
    end if;
    v_patched := replace(v_patched, v_match,
      left(v_match, length(v_match) - 1)
      || ' and parent_installment_id is null;');
    v_match := (regexp_match(v_patched,
      'v_final_number\s*:=\s*\(v_inst->>''installmentNumber''\)::int;'))[1];
    if v_match is null then
      raise exception 'Abortado: âncora 4b (número final) não casou em app_salvar_contrato_v2 allowlist. Nada foi alterado; rode o VERIFY e envie a última linha.';
    end if;
    v_patched := replace(v_patched, v_match, v_match
      || ' if v_inst_id is not null and exists (select 1'
      || ' from public.installments ti where ti.id = v_inst_id'
      || ' and ti.parent_installment_id is not null) then'
      || ' select "installmentNumber" into v_final_number'
      || ' from public.installments where id = v_inst_id; end if;');
  end if;

  execute v_patched;
  if pg_get_functiondef(to_regprocedure('public.' || v_sig))
       not like '%restauracao-modelo-residual-20261217%' then
    raise exception 'Abortado: proteção da árvore não conferiu em app_salvar_contrato_v2. Nada foi alterado.';
  end if;
  revoke all on function public.app_salvar_contrato_v2(
    bigint, jsonb, jsonb, bigint[], text, text, uuid)
    from public, anon;
  grant execute on function public.app_salvar_contrato_v2(
    bigint, jsonb, jsonb, bigint[], text, text, uuid)
    to authenticated;
end $$;

-- Índices da árvore e da paginação servidor (Contas a Receber lista
-- pela view e parcelas por contrato; relatório/cashflow filtram
-- folha). Criados se ausentes; rollback não remove índice.
create index if not exists idx_residual_installments_parent
  on public.installments (parent_installment_id)
  where parent_installment_id is not null;
create index if not exists idx_residual_installments_contrato_escopo
  on public.installments
  (contract_id, environment, organization_id, status, "dueDate");
create index if not exists idx_residual_contracts_escopo
  on public.contracts (environment, organization_id, id);

-- RPCs financeiras do topo de Movimentações: o banco vivo tem as
-- legadas sem organização (summary com conta/categoria bigint) e a
-- tela chama a escopada via rpcScoped (404 + fallback legado).
-- Definição/ACL legadas já estão no backup acima; aqui as legadas
-- são REMOVIDAS e só as escopadas ficam — nunca as duas juntas.
-- Escopo environment+organization conferido contra a claim da
-- sessão (fail-closed) e cashflow.read, sem tocar a tela.
-- p_account_id/p_category_id são text porque a tela manda o id
-- como texto (ou null).
drop function if exists public.get_financial_summary(
  date, date, bigint, bigint, text);
drop function if exists public.get_financial_chart_data(
  date, date, text, text);
create or replace function public.get_financial_summary(
  p_start_date date, p_end_date date,
  p_account_id text, p_category_id text,
  p_environment text, p_organization_id uuid)
returns table (transaction_type text, total_amount numeric)
language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
-- restauracao-modelo-residual-20261217: resumo Movimentações escopado.
declare
  v_account bigint;
  v_category bigint;
begin
  if public._tenant_claim_organization_id() is null
     or p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    raise exception 'Escopo divergente da sessão.';
  end if;
  if not public.user_can('cashflow.read') then
    raise exception 'Sem permissão para o fluxo de caixa.';
  end if;
  if coalesce(p_account_id, '') ~ '^[0-9]+$' then
    v_account := p_account_id::bigint;
  elsif coalesce(p_account_id, '') <> '' then
    raise exception 'Conta inválida no filtro do resumo.';
  end if;
  if coalesce(p_category_id, '') ~ '^[0-9]+$' then
    v_category := p_category_id::bigint;
  elsif coalesce(p_category_id, '') <> '' then
    raise exception 'Categoria inválida no filtro do resumo.';
  end if;
  return query
    select t.type as transaction_type,
           coalesce(sum(t.amount), 0) as total_amount
      from public.financial_transactions t
     where t.environment = p_environment
       and t.organization_id = p_organization_id
       and (p_start_date is null or t.date >= p_start_date)
       and (p_end_date is null or t.date <= p_end_date)
       and (v_account is null or t.account_id = v_account)
       and (v_category is null or t.category_id = v_category)
     group by t.type
     order by t.type;
end $fn$;
revoke all on function public.get_financial_summary(
  date, date, text, text, text, uuid) from public, anon;
grant execute on function public.get_financial_summary(
  date, date, text, text, text, uuid) to authenticated, service_role;

create or replace function public.get_financial_chart_data(
  p_start_date date, p_end_date date, p_type text,
  p_environment text, p_organization_id uuid)
returns table (category_name text, total_amount numeric)
language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
-- restauracao-modelo-residual-20261217: gráfico Movimentações escopado.
begin
  if public._tenant_claim_organization_id() is null
     or p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    raise exception 'Escopo divergente da sessão.';
  end if;
  if not public.user_can('cashflow.read') then
    raise exception 'Sem permissão para o fluxo de caixa.';
  end if;
  return query
    select coalesce(c.name, 'Sem categoria') as category_name,
           coalesce(sum(t.amount), 0) as total_amount
      from public.financial_transactions t
      left join public.financial_categories c
        on c.id = t.category_id
       and c.environment = p_environment
       and c.organization_id = p_organization_id
     where t.environment = p_environment
       and t.organization_id = p_organization_id
       and t.type = p_type
       and (p_start_date is null or t.date >= p_start_date)
       and (p_end_date is null or t.date <= p_end_date)
     group by coalesce(c.name, 'Sem categoria')
     order by total_amount desc, category_name;
end $fn$;
revoke all on function public.get_financial_chart_data(
  date, date, text, text, uuid) from public, anon;
grant execute on function public.get_financial_chart_data(
  date, date, text, text, uuid) to authenticated, service_role;

-- ------------------------------------------- saneamento só do contrato 144 --
do $$
declare
  v_org constant uuid := 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd';
  v_pay1 constant uuid := '9550f321-2587-42f4-91cf-064b85704e73';
  v_pay2 constant uuid := '88c4e783-55a6-4b11-a5de-5c7e502cf9fe';
  v_totais jsonb;
begin
  perform 1 from public.contracts
   where id = 144 and environment = 'test' and organization_id = v_org
   for update;
  perform 1 from public.installments
   where contract_id = 144 and environment = 'test'
     and organization_id = v_org
   for update;

  -- Árvore: 281 fecha com o primeiro 500; 286 (1.1) fecha com o
  -- segundo 500; 287 vira 1.1.1, folha aberta de 2000. GPS intacta.
  -- Idempotente: já saneado, nenhum update casa.
  update public.installments
     set "amountPaid" = 500, status = 'Quitado'
   where id = 281 and contract_id = 144
     and environment = 'test' and organization_id = v_org
     and amount = 3000 and "amountPaid" = 1000 and status = 'Parcial'
     and parent_installment_id is null and installment_path is null;

  update public.installments
     set "amountPaid" = 500, status = 'Quitado'
   where id = 286 and contract_id = 144
     and environment = 'test' and organization_id = v_org
     and amount = 2500 and coalesce("amountPaid", 0) = 0
     and status = 'Aberto' and parent_installment_id = 281
     and installment_path = '1.1';

  update public.installments
     set parent_installment_id = 286, installment_path = '1.1.1'
   where id = 287 and contract_id = 144
     and environment = 'test' and organization_id = v_org
     and amount = 2000 and coalesce("amountPaid", 0) = 0
     and status = 'Aberto' and parent_installment_id = 281
     and installment_path = '1.2';

  -- Único vínculo que muda: segundo pagamento passa da 281 para a 286.
  update public.payments
     set installment_id = 286
   where id = v_pay2 and installment_id = 281 and amount = 500
     and type = 'payment'
     and environment = 'test' and organization_id = v_org;

  v_totais := public._app_recalcular_totais_contrato(144, 'test', v_org);

  if (v_totais ->> 'amount_received')::numeric <> 1178.31
     or (v_totais ->> 'amount_receivable')::numeric <> 2000
     or v_totais ->> 'status' <> 'Parcial'
     or not exists (select 1 from public.installments
                     where id = 281 and contract_id = 144
                       and environment = 'test' and organization_id = v_org
                       and amount = 3000 and "amountPaid" = 500
                       and status = 'Quitado'
                       and parent_installment_id is null
                       and installment_path is null)
     or not exists (select 1 from public.installments
                     where id = 282 and contract_id = 144
                       and environment = 'test' and organization_id = v_org
                       and amount = 178.31 and "amountPaid" = 178.31
                       and status = 'Quitado' and kind = 'gps_reembolso'
                       and gps_guide_id = 1
                       and parent_installment_id is null)
     or not exists (select 1 from public.installments
                     where id = 286 and contract_id = 144
                       and environment = 'test' and organization_id = v_org
                       and amount = 2500 and "amountPaid" = 500
                       and status = 'Quitado' and parent_installment_id = 281
                       and installment_path = '1.1')
     or not exists (select 1 from public.installments
                     where id = 287 and contract_id = 144
                       and environment = 'test' and organization_id = v_org
                       and amount = 2000
                       and coalesce("amountPaid", 0) = 0
                       and status = 'Aberto' and parent_installment_id = 286
                       and installment_path = '1.1.1')
     or not exists (select 1 from public.payments
                     where id = v_pay1 and installment_id = 281
                       and amount = 500 and type = 'payment'
                       and environment = 'test' and organization_id = v_org)
     or not exists (select 1 from public.payments
                     where id = v_pay2 and installment_id = 286
                       and amount = 500 and type = 'payment'
                       and environment = 'test' and organization_id = v_org)
     or (select count(*) from public.financial_transactions t
          where t.environment = 'test' and t.organization_id = v_org
            and ((t.id = 1390 and t.amount = 178.31 and t.type = 'income')
              or (t.id = 1394 and t.amount = 500 and t.type = 'income')
              or (t.id = 1395 and t.amount = 500
                  and t.type = 'income'))) <> 3 then
    raise exception 'Verify interno falhou: contrato 144 não ficou saneado em árvore (recebido 1178.31, a receber 2000, Parcial). Nada foi alterado.';
  end if;

  if to_regprocedure('public.get_financial_summary(date,date,text,text,text,uuid)') is null
     or to_regprocedure('public.get_financial_chart_data(date,date,text,text,uuid)') is null
     or to_regprocedure('public.get_financial_summary(date,date,bigint,bigint,text)') is not null
     or to_regprocedure('public.get_financial_chart_data(date,date,text,text)') is not null then
    raise exception 'Verify interno falhou: RPCs financeiras escopadas ausentes ou legadas ainda presentes. Nada foi alterado.';
  end if;
  if not exists (
       select 1 from public.contract_receivables_summary v
        where v.contract_id = 144 and v.environment = 'test'
          and v.organization_id = v_org
          and v.amount_received = 1178.31
          and v.amount_to_receive = 2000
          and v.contract_value = 3178.31
          and v.contract_status = 'Parcial'
          and v.overdue_amount = 0
          and v.overdue_installments = 0
          and v.is_overdue = false) then
    raise exception 'Verify interno falhou: contract_receivables_summary do 144 divergente (recebido 1178.31, a receber 2000). Nada foi alterado.';
  end if;

  raise notice 'Contrato 144 saneado em árvore: 281 Quitado 500, 286 (1.1) Quitado 500, 287 (1.1.1) Aberto 2000, GPS intacta; amountReceived 1178.31, amountReceivable 2000, status Parcial.';
end $$;

commit;
