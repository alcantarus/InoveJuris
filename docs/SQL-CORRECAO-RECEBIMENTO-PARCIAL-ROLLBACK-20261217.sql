-- ============================================================================
-- RESTAURAÇÃO DO MODELO RESIDUAL (árvore 1 → 1.1 → 1.1.1) — ROLLBACK
-- guardado (17/12/2026)
-- ----------------------------------------------------------------------------
-- Restaura, a partir do backup revogado gravado pelo FORWARD:
--   * as definições antigas de app_receber_parcela_v2 e
--     app_estornar_pagamento_v2 (assinaturas vivas de 17/12/2026);
--   * as linhas do contrato 144 de homologação
--     (environment = 'test',
--      organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'):
--     281/286/287 voltam a status/amountPaid/parent/path do backup,
--     o segundo pagamento volta vinculado à 281 e o contrato volta a
--     amountReceived/amountReceivable/status do backup;
--   * as definições anteriores de app_report_a_receber,
--     app_cashflow_home, app_salvar_contrato_v2 e
--     vw_cash_flow_forecast guardadas no backup de integração
--     (função/view que não existia antes é removida);
--   * get_financial_summary/get_financial_chart_data: as escopadas
--     são removidas e as LEGADAS sem organização voltam do backup
--     (definição + ACL capturadas; se não existiam, o 404 volta);
--   * contract_receivables_summary volta à definição/opções/ACL/
--     comentário anteriores guardados no backup (removida se não
--     existia antes);
--   * e remove o helper privado de totais. Índices criados pelo
--     FORWARD ficam (índice não é dado).
--
-- Só roda se o estado atual for exatamente o saneado em árvore pelo
-- FORWARD e NÃO tiver havido uso posterior das funções novas:
-- nenhuma chave de idempotência de receber/estornar gravada depois
-- do FORWARD (em qualquer environment + organization), pagamentos do
-- 144 idênticos ao retrato salvo o vínculo do segundo pagamento,
-- caixa 1390/1394/1395 idêntico, GPS 282 idêntica, 281/286/287
-- idênticas salvo os campos do saneamento e contrato idêntico salvo
-- os três campos recalculados. Qualquer divergência aborta sem
-- alterar nada.
--
-- Aviso: o rollback traz de volta a rotina da Fase 2 (mãe Parcial +
-- filha residual, saldo duplicado, irmã 1.2) e o contrato 144
-- duplicado. A tabela de backup é mantida, para um novo FORWARD
-- renovar o retrato.
-- ============================================================================
begin;

do $$
declare
  v_org constant uuid := 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd';
  v_pay2 constant uuid := '88c4e783-55a6-4b11-a5de-5c7e502cf9fe';
  v_receber_sig constant text :=
    'app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,'
    || 'bigint,numeric,numeric,text,text,uuid)';
  v_estornar_sig constant text :=
    'app_estornar_pagamento_v2(uuid,text,boolean,bigint,text,text,uuid)';
  v_receber_backup text;
  v_estornar_backup text;
  v_dados jsonb;
  v_meta jsonb;
  v_aplicado_em timestamptz;
  v_uso_posterior bigint;
  v_contrato_atual jsonb;
  v_contrato_backup jsonb;
  v_pagamentos_atual jsonb;
  v_caixa_atual jsonb;
begin
  if to_regclass('public._restauracao_modelo_residual_backup_20261217')
       is null then
    raise exception 'Abortado: backup da restauração ausente. Nada foi alterado.';
  end if;
  if to_regprocedure('public.' || v_receber_sig) is null
     or to_regprocedure('public.' || v_estornar_sig) is null then
    raise exception 'Abortado: assinatura viva de receber/estornar não encontrada. Nada foi alterado.';
  end if;
  if pg_get_functiondef(to_regprocedure('public.' || v_receber_sig))
       not like '%restauracao-modelo-residual-20261217%'
     or pg_get_functiondef(to_regprocedure('public.' || v_estornar_sig))
       not like '%restauracao-modelo-residual-20261217%' then
    raise exception 'Abortado: funções atuais não são as da restauração (rollback já feito ou versão divergente). Nada foi alterado.';
  end if;
  if to_regprocedure(
       'public._app_recalcular_totais_contrato(bigint,text,uuid)') is null then
    raise exception 'Abortado: helper de totais ausente; estado divergente do FORWARD. Nada foi alterado.';
  end if;

  select definicao into v_receber_backup
    from public._restauracao_modelo_residual_backup_20261217
   where objeto = v_receber_sig;
  select definicao into v_estornar_backup
    from public._restauracao_modelo_residual_backup_20261217
   where objeto = v_estornar_sig;
  select dados into v_dados
    from public._restauracao_modelo_residual_backup_20261217
   where objeto = 'contrato_144';
  select dados into v_meta
    from public._restauracao_modelo_residual_backup_20261217
   where objeto = 'meta';
  if v_receber_backup is null or v_estornar_backup is null
     or v_dados is null or v_meta is null then
    raise exception 'Abortado: backup incompleto (definições, contrato 144 ou meta). Nada foi alterado.';
  end if;
  if v_receber_backup like '%restauracao-modelo-residual-20261217%'
     or v_estornar_backup like '%restauracao-modelo-residual-20261217%'
     or v_receber_backup like '%correcao-recebimento-parcial-20261217%'
     or v_estornar_backup like '%correcao-recebimento-parcial-20261217%' then
    raise exception 'Abortado: backup não contém as funções originais. Nada foi alterado.';
  end if;
  v_aplicado_em := (v_meta ->> 'aplicado_em')::timestamptz;
  if v_aplicado_em is null then
    raise exception 'Abortado: meta do backup sem aplicado_em. Nada foi alterado.';
  end if;

  -- Uso posterior das funções novas, em qualquer escopo: cada
  -- recebimento/estorno bem-sucedido grava uma chave de idempotência.
  select count(*) into v_uso_posterior
    from public.app_idempotency_keys
   where operation in ('receber_parcela', 'estornar_pagamento',
                   'salvar_contrato')
     and created_at > v_aplicado_em;
  if v_uso_posterior > 0 then
    raise exception 'Abortado: houve uso posterior das funções novas (% operação(ões) de receber/estornar/salvar depois do FORWARD). Rollback recusado; nada foi alterado.', v_uso_posterior;
  end if;

  -- Trava o contrato 144 e as parcelas até o fim da transação.
  perform 1 from public.contracts
   where id = 144 and environment = 'test' and organization_id = v_org
   for update;
  perform 1 from public.installments
   where contract_id = 144 and environment = 'test'
     and organization_id = v_org
   order by id
   for update;

  -- Contrato: só os três campos recalculados podem diferir do backup,
  -- e eles têm de estar exatamente nos valores saneados.
  select to_jsonb(c) into v_contrato_atual
    from public.contracts c
   where c.id = 144 and c.environment = 'test'
     and c.organization_id = v_org;
  if v_contrato_atual is null then
    raise exception 'Abortado: contrato 144 não encontrado em homologação nesta organização. Nada foi alterado.';
  end if;
  v_contrato_backup := v_dados -> 'contract';
  if (v_contrato_atual - 'amountReceived' - 'amountReceivable' - 'status'
        - 'updated_at' - 'created_at')
       is distinct from
     (v_contrato_backup - 'amountReceived' - 'amountReceivable' - 'status'
        - 'updated_at' - 'created_at')
     or (v_contrato_atual ->> 'amountReceived')::numeric <> 1178.31
     or (v_contrato_atual ->> 'amountReceivable')::numeric <> 2000
     or v_contrato_atual ->> 'status' <> 'Parcial' then
    raise exception 'Abortado: contrato 144 divergente do estado saneado em árvore. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- Parcelas: mesmo conjunto do backup; GPS (282) idêntica;
  -- 281/286/287 idênticas salvo status/amountPaid/parent/path, que
  -- têm de estar exatamente nos valores da árvore saneada.
  if (select count(*) from public.installments
       where contract_id = 144 and environment = 'test'
         and organization_id = v_org)
     <> jsonb_array_length(v_dados -> 'installments') then
    raise exception 'Abortado: quantidade de parcelas do contrato 144 mudou depois do FORWARD. Nada foi alterado.';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(v_dados -> 'installments') b
      left join public.installments i
        on i.id = (b ->> 'id')::bigint
       and i.contract_id = 144
       and i.environment = 'test'
       and i.organization_id = v_org
     where i.id is null
        or case
             when (b ->> 'id')::bigint = 281 then
               (to_jsonb(i) - 'status' - 'amountPaid'
                  - 'parent_installment_id' - 'installment_path'
                  - 'updated_at' - 'created_at')
                 is distinct from
               (b - 'status' - 'amountPaid'
                  - 'parent_installment_id' - 'installment_path'
                  - 'updated_at' - 'created_at')
               or i.status <> 'Quitado' or i."amountPaid" <> 500
               or i.parent_installment_id is not null
               or i.installment_path is not null
             when (b ->> 'id')::bigint = 286 then
               (to_jsonb(i) - 'status' - 'amountPaid'
                  - 'parent_installment_id' - 'installment_path'
                  - 'updated_at' - 'created_at')
                 is distinct from
               (b - 'status' - 'amountPaid'
                  - 'parent_installment_id' - 'installment_path'
                  - 'updated_at' - 'created_at')
               or i.status <> 'Quitado' or i."amountPaid" <> 500
               or i.parent_installment_id <> 281
               or i.installment_path <> '1.1'
             when (b ->> 'id')::bigint = 287 then
               (to_jsonb(i) - 'status' - 'amountPaid'
                  - 'parent_installment_id' - 'installment_path'
                  - 'updated_at' - 'created_at')
                 is distinct from
               (b - 'status' - 'amountPaid'
                  - 'parent_installment_id' - 'installment_path'
                  - 'updated_at' - 'created_at')
               or i.status <> 'Aberto'
               or coalesce(i."amountPaid", 0) <> 0
               or i.parent_installment_id <> 286
               or i.installment_path <> '1.1.1'
             else (to_jsonb(i) - 'updated_at' - 'created_at')
                    is distinct from (b - 'updated_at' - 'created_at')
           end
  ) then
    raise exception 'Abortado: parcelas do contrato 144 divergentes da árvore saneada. Nada foi alterado; rode o VERIFY e envie a última linha.';
  end if;

  -- Pagamentos do 144 idênticos ao retrato, salvo o vínculo do
  -- segundo pagamento (286 no saneado, 281 no backup).
  select coalesce(jsonb_agg(
           case when p.id = v_pay2
                then to_jsonb(p) - 'installment_id'
                else to_jsonb(p) end
           order by p.payment_date, p.id), '[]'::jsonb)
    into v_pagamentos_atual
    from public.payments p
   where p.environment = 'test' and p.organization_id = v_org
     and p.installment_id in (281, 282, 286, 287);
  if v_pagamentos_atual is distinct from (
       select coalesce(jsonb_agg(
                case when (b ->> 'id')::uuid = v_pay2
                     then b - 'installment_id'
                     else b end
                order by b ->> 'payment_date', b ->> 'id'), '[]'::jsonb)
         from jsonb_array_elements(v_dados -> 'payments') b)
     or not exists (select 1 from public.payments
                     where id = v_pay2 and installment_id = 286
                       and amount = 500 and type = 'payment'
                       and environment = 'test'
                       and organization_id = v_org) then
    raise exception 'Abortado: pagamentos do contrato 144 mudaram depois do FORWARD. Nada foi alterado.';
  end if;

  -- Caixa 1390/1394/1395 idêntico ao retrato.
  select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb)
    into v_caixa_atual
    from public.financial_transactions t
   where t.environment = 'test' and t.organization_id = v_org
     and t.id in (1390, 1394, 1395);
  if v_caixa_atual is distinct from (v_dados -> 'transactions') then
    raise exception 'Abortado: caixa do contrato 144 mudou depois do FORWARD. Nada foi alterado.';
  end if;

  -- Restaura as linhas do 144 a partir do backup.
  update public.installments i
     set status = b ->> 'status',
         "amountPaid" = (b ->> 'amountPaid')::numeric,
         parent_installment_id =
           (b ->> 'parent_installment_id')::bigint,
         installment_path = b ->> 'installment_path'
    from jsonb_array_elements(v_dados -> 'installments') b
   where i.id = (b ->> 'id')::bigint
     and i.id in (281, 286, 287)
     and i.contract_id = 144
     and i.environment = 'test'
     and i.organization_id = v_org;

  update public.payments
     set installment_id = 281
   where id = v_pay2 and installment_id = 286
     and environment = 'test' and organization_id = v_org;

  update public.contracts
     set "amountReceived" =
           (v_contrato_backup ->> 'amountReceived')::numeric,
         "amountReceivable" =
           (v_contrato_backup ->> 'amountReceivable')::numeric,
         status = v_contrato_backup ->> 'status'
   where id = 144 and environment = 'test' and organization_id = v_org;

  -- Integração: restaura relatório/cashflow/salvar/view do backup
  -- (antes de remover o helper, que o salvar protegido chama).
  -- Objeto sem backup e sem marcador = FORWARD antigo sem
  -- integração: nada a restaurar. Com marcador e sem backup: aborta.
  declare
    v_objeto text;
    v_def_backup text;
    v_dados_objeto jsonb;
    v_def_atual text;
  begin
    foreach v_objeto in array array[
      'app_report_a_receber(text,uuid,date,date,boolean,text,text,text,int,int)',
      'app_cashflow_home(text,uuid,date)',
      'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)'
    ] loop
      select definicao, dados into v_def_backup, v_dados_objeto
        from public._restauracao_modelo_residual_backup_20261217
       where objeto = v_objeto;
      if not found then
        if to_regprocedure('public.' || v_objeto) is not null
           and pg_get_functiondef(to_regprocedure('public.' || v_objeto))
               like '%restauracao-modelo-residual-20261217%' then
          raise exception 'Abortado: % integrada sem backup da definição original. Nada foi alterado.', v_objeto;
        end if;
      elsif coalesce((v_dados_objeto ->> 'existe')::boolean, true) then
        execute v_def_backup;
      else
        execute 'drop function if exists public.' || v_objeto;
      end if;
    end loop;

    foreach v_objeto in array array[
      'vw_cash_flow_forecast', 'contract_receivables_summary'
    ] loop
      select definicao, dados into v_def_backup, v_dados_objeto
        from public._restauracao_modelo_residual_backup_20261217
       where objeto = v_objeto;
      if not found then
        if to_regclass('public.' || v_objeto) is not null
           and pg_get_viewdef(to_regclass('public.' || v_objeto), true)
               like '%parent_installment_id%' then
          raise exception 'Abortado: % integrada sem backup da definição original. Nada foi alterado.', v_objeto;
        end if;
      elsif coalesce((v_dados_objeto ->> 'existe')::boolean, true) then
        -- Drop+recria (não CREATE OR REPLACE): os tipos originais
        -- podem diferir dos novos (dinheiro numeric(12,2)) e replace
        -- abortaria com 42P16. Opções/ACL/comentário restaurados
        -- logo abaixo a partir do backup.
        execute 'drop view if exists public.' || v_objeto;
        execute 'create view public.' || v_objeto
          || ' as ' || v_def_backup;
        -- Opções originais (ex.: security_invoker) e ACL capturadas.
        if jsonb_typeof(v_dados_objeto -> 'reloptions') = 'array'
           and jsonb_array_length(v_dados_objeto -> 'reloptions') > 0 then
          execute 'alter view public.' || v_objeto || ' set ('
            || (select string_agg(x, ', ')
                  from jsonb_array_elements_text(
                         v_dados_objeto -> 'reloptions') x)
            || ')';
        elsif v_objeto = 'vw_cash_flow_forecast' then
          execute 'alter view public.' || v_objeto
            || ' set (security_invoker = true)';
        else
          execute 'alter view public.' || v_objeto
            || ' reset (security_invoker)';
        end if;
        execute 'revoke all on public.' || v_objeto
          || ' from public, anon, authenticated, service_role';
        if coalesce(v_dados_objeto ->> 'acl', '') like '%authenticated=%' then
          execute 'grant select on public.' || v_objeto
            || ' to authenticated';
        end if;
        if coalesce(v_dados_objeto ->> 'acl', '') like '%service_role=%' then
          execute 'grant select on public.' || v_objeto
            || ' to service_role';
        end if;
        if coalesce(v_dados_objeto ->> 'acl', '') like '%anon=%' then
          execute 'grant select on public.' || v_objeto || ' to anon';
        end if;
        if coalesce(v_dados_objeto ->> 'acl', '') like '=%'
           or coalesce(v_dados_objeto ->> 'acl', '') like '%,=%' then
          execute 'grant select on public.' || v_objeto || ' to public';
        end if;
        execute format('comment on view public.%I is %L', v_objeto,
                       v_dados_objeto ->> 'comentario');
      else
        execute 'drop view if exists public.' || v_objeto;
      end if;
    end loop;
  -- RPCs financeiras: remove as novas e restaura as anteriores.
  foreach v_objeto in array array[
    'get_financial_summary', 'get_financial_chart_data'
  ] loop
    select definicao, dados into v_def_backup, v_dados_objeto
      from public._restauracao_modelo_residual_backup_20261217
     where objeto = v_objeto;
    if not found then
      if exists (select 1 from pg_proc p
                   join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = v_objeto
                    and pg_get_functiondef(p.oid)
                        like '%restauracao-modelo-residual-20261217%') then
        raise exception 'Abortado: % criada sem backup do estado anterior. Nada foi alterado.', v_objeto;
      end if;
    else
      if v_objeto = 'get_financial_summary' then
        drop function if exists public.get_financial_summary(
          date, date, text, text, text, uuid);
      else
        drop function if exists public.get_financial_chart_data(
          date, date, text, text, uuid);
      end if;
      if coalesce((v_dados_objeto ->> 'existe')::boolean, true)
         and v_def_backup is not null then
        execute v_def_backup;
        -- ACL legada capturada no backup, assinatura a assinatura.
        for v_def_atual in
          select v_objeto || '(' || (a ->> 'assinatura') || ')'
                 || '|' || coalesce(a ->> 'acl', '(acl padrao)')
            from jsonb_array_elements(
                   coalesce(v_dados_objeto -> 'assinaturas',
                            '[]'::jsonb)) a
        loop
          execute 'revoke all on function public.'
            || split_part(v_def_atual, '|', 1)
            || ' from public, anon, authenticated, service_role';
          if split_part(v_def_atual, '|', 2) like '%authenticated=%' then
            execute 'grant execute on function public.'
              || split_part(v_def_atual, '|', 1) || ' to authenticated';
          end if;
          if split_part(v_def_atual, '|', 2) like '%service_role=%' then
            execute 'grant execute on function public.'
              || split_part(v_def_atual, '|', 1) || ' to service_role';
          end if;
          if split_part(v_def_atual, '|', 2) like '%anon=%' then
            execute 'grant execute on function public.'
              || split_part(v_def_atual, '|', 1) || ' to anon';
          end if;
          if split_part(v_def_atual, '|', 2) like '=%'
             or split_part(v_def_atual, '|', 2) like '%,=%' then
            execute 'grant execute on function public.'
              || split_part(v_def_atual, '|', 1) || ' to public';
          end if;
        end loop;
      end if;
    end if;
  end loop;

  end;

  -- Grants das funções de integração restauradas.
  if to_regprocedure('public.app_report_a_receber(text,uuid,date,date,'
                     || 'boolean,text,text,text,int,int)') is not null then
    revoke all on function public.app_report_a_receber(
      text, uuid, date, date, boolean, text, text, text, int, int)
      from public, anon;
    grant execute on function public.app_report_a_receber(
      text, uuid, date, date, boolean, text, text, text, int, int)
      to authenticated;
  end if;
  if to_regprocedure('public.app_cashflow_home(text,uuid,date)')
       is not null then
    revoke all on function public.app_cashflow_home(text, uuid, date)
      from public, anon;
    grant execute on function public.app_cashflow_home(text, uuid, date)
      to authenticated;
  end if;
  if to_regprocedure('public.app_salvar_contrato_v2(bigint,jsonb,jsonb,'
                     || 'bigint[],text,text,uuid)') is not null then
    revoke all on function public.app_salvar_contrato_v2(
      bigint, jsonb, jsonb, bigint[], text, text, uuid)
      from public, anon;
    grant execute on function public.app_salvar_contrato_v2(
      bigint, jsonb, jsonb, bigint[], text, text, uuid)
      to authenticated;
  end if;

  -- Restaura as definições antigas e remove o helper.
  execute v_receber_backup;
  execute v_estornar_backup;
  drop function public._app_recalcular_totais_contrato(bigint, text, uuid);

  revoke all on function public.app_receber_parcela_v2(
    bigint, numeric, date, text, bigint, bigint, text, bigint,
    numeric, numeric, text, text, uuid) from public, anon;
  grant execute on function public.app_receber_parcela_v2(
    bigint, numeric, date, text, bigint, bigint, text, bigint,
    numeric, numeric, text, text, uuid) to authenticated, service_role;
  revoke all on function public.app_estornar_pagamento_v2(
    uuid, text, boolean, bigint, text, text, uuid) from public, anon;
  grant execute on function public.app_estornar_pagamento_v2(
    uuid, text, boolean, bigint, text, text, uuid)
    to authenticated, service_role;

  if pg_get_functiondef(to_regprocedure('public.' || v_receber_sig))
       like '%restauracao-modelo-residual-20261217%'
     or pg_get_functiondef(to_regprocedure('public.' || v_estornar_sig))
       like '%restauracao-modelo-residual-20261217%'
     or to_regprocedure(
          'public._app_recalcular_totais_contrato(bigint,text,uuid)')
        is not null
     or coalesce(pg_get_functiondef(to_regprocedure(
          'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],'
          || 'text,text,uuid)'))
          like '%restauracao-modelo-residual-20261217%', false) then
    raise exception 'Verify interno falhou: restauração ainda presente após o rollback. Nada foi alterado.';
  end if;

  raise notice 'Rollback concluído: definições antigas e contrato 144 restaurados do backup.';
end $$;

commit;
