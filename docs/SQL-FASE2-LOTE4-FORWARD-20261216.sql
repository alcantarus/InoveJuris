-- ============================================================================
-- FASE 2 LOTE 4 — FORWARD (16/12/2026) — contrato e prazo tudo-ou-nada
--   * app_salvar_contrato_v2: contrato + parcelas + doenças numa transação,
--     escopo/permissão conferidos, comissão e totais recalculados no banco,
--     parcela já paga imutável na edição, chave de idempotência na criação;
--   * app_cancelar_contrato_v2: barrado com pagamento, parcelas abertas
--     viram Cancelada na mesma transação, duplo cancelamento sem duplicar;
--   * app_criar_prazo_publicacao_v2: trava a publicação, devolve o prazo
--     existente se já houver, cria prazo escopado e marca a publicação na
--     mesma transação — sem compensação manual, sem órfão.
-- Transação única. Não concede acesso a ninguém.
-- Pré-requisito: Lote 2 (app_idempotency_keys). Guardas abortam se faltar
-- helper, slug ou tabela de chaves.
-- ============================================================================
begin;

do $$
begin
  if to_regprocedure('public._tenant_claim_organization_id()') is null then
    raise exception 'Abortado: helper _tenant_claim_organization_id ausente.'; end if;
  if to_regprocedure('public._rls_environment()') is null then
    raise exception 'Abortado: helper _rls_environment ausente.'; end if;
  if to_regprocedure('public.user_can(text)') is null then
    raise exception 'Abortado: helper user_can(text) ausente.'; end if;
  if to_regclass('public.app_idempotency_keys') is null then
    raise exception 'Abortado: app_idempotency_keys ausente — rode o Lote 2 antes.'; end if;
  if exists (select 1 from unnest(array['contracts.create','contracts.update','prazos.create','publicacoes.update']) s
              where not exists (select 1 from public.permissions p where p.slug = s)) then
    raise exception 'Abortado: slug do Lote 4 ausente em permissions.'; end if;
end $$;

create or replace function public._app_scope_error(p_environment text, p_organization_id uuid, p_slug text)
returns text language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
begin
  if public._tenant_claim_organization_id() is null or public._rls_environment() is null then
    return 'Sessão sem organização/ambiente.'; end if;
  if p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    return 'Escopo divergente da sessão.'; end if;
  if p_environment not in ('production', 'test') then
    return 'Ambiente inválido.'; end if;
  if not public.user_can(p_slug) then
    return 'Sem permissão para esta operação.'; end if;
  return null;
end $fn$;
revoke all on function public._app_scope_error(text, uuid, text) from public, anon, authenticated;

create or replace function public.app_salvar_contrato_v2(
  p_contract_id bigint, p_contract jsonb, p_installments jsonb,
  p_disease_ids bigint[], p_idempotency_key text,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare
  v_err text; v_hash text; v_existing record;
  v_contract public.contracts%rowtype;
  v_inst jsonb; v_row public.installments%rowtype;
  v_contract_id bigint; v_received numeric := 0; v_result jsonb;
  v_payload_ids bigint[] := '{}';
begin
  v_err := public._app_scope_error(p_environment, p_organization_id,
    case when p_contract_id is null then 'contracts.create' else 'contracts.update' end);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(p_idempotency_key, '') = '' then
    return jsonb_build_object('success', false, 'error', 'Chave de proteção ausente. Nada foi gravado.'); end if;
  if p_contract is null or coalesce((p_contract->>'client_id')::bigint, 0) = 0 then
    return jsonb_build_object('success', false, 'error', 'Selecione um cliente.'); end if;
  if p_installments is null or jsonb_typeof(p_installments) <> 'array'
     or jsonb_array_length(p_installments) = 0 then
    return jsonb_build_object('success', false, 'error', 'Contrato sem parcelas. Nada foi gravado.'); end if;

  -- Valida parcelas antes de gravar qualquer coisa.
  for v_inst in select * from jsonb_array_elements(p_installments) loop
    if coalesce((v_inst->>'amount')::numeric, -1) < 0
       or coalesce(v_inst->>'dueDate', '') = '' then
      return jsonb_build_object('success', false,
        'error', 'Parcela inválida (valor ou vencimento). Nada foi gravado.');
    end if;
    if v_inst->>'id' is not null then
      v_payload_ids := v_payload_ids || (v_inst->>'id')::bigint;
    end if;
  end loop;

  v_hash := md5(p_contract::text || '|' || p_installments::text || '|'
                || coalesce(p_disease_ids::text, ''));
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text || '|salvar_contrato|' || p_idempotency_key, 0));
  select * into v_existing from public.app_idempotency_keys
   where environment = p_environment and organization_id = p_organization_id
     and operation = 'salvar_contrato' and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
      return jsonb_build_object('success', false,
        'error', 'Esta operação já foi enviada com dados diferentes. Reabra o contrato e tente de novo.');
    end if;
    return v_existing.result || jsonb_build_object('replayed', true);
  end if;

  v_contract := jsonb_populate_record(null::public.contracts, p_contract);
  -- Comissão e totais nascem no banco, nunca do navegador.
  v_contract."commissionValue" := case when coalesce(v_contract."isProBono", false) then 0
    else round(coalesce(v_contract.base_comissao,0)
               * coalesce(v_contract."commissionPercent",0) / 100.0, 2) end;
  v_contract.environment := p_environment;
  v_contract.organization_id := p_organization_id;

  if p_contract_id is null then
    v_contract.id := null;
    select coalesce(sum(coalesce((x->>'amountPaid')::numeric,0)),0) into v_received
      from jsonb_array_elements(p_installments) x;
    v_contract."amountReceived" := case when coalesce(v_contract."isProBono",false) then 0 else v_received end;
    v_contract."amountReceivable" := case when coalesce(v_contract."isProBono",false) then 0
      else greatest(coalesce(v_contract."contractValue",0) - v_received, 0) end;
    insert into public.contracts values (v_contract.*) returning id into v_contract_id;
  else
    -- Trava e confere escopo; parcela paga é imutável.
    perform 1 from public.contracts
     where id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id for update;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.');
    end if;
    if exists (
      select 1 from public.installments i
       where i.contract_id = p_contract_id
         and i.environment = p_environment and i.organization_id = p_organization_id
         and coalesce(i."amountPaid",0) > 0.005
         and not exists (
           select 1 from jsonb_array_elements(p_installments) x
            where (x->>'id')::bigint = i.id
              and abs(coalesce((x->>'amount')::numeric,0) - i.amount) <= 0.005
              and abs(coalesce((x->>'amountPaid')::numeric,0) - i."amountPaid") <= 0.005
              and (x->>'dueDate')::date = i."dueDate"::date
              and coalesce(x->>'status','') = i.status)
    ) then
      return jsonb_build_object('success', false,
        'error', 'Parcela já paga é imutável na edição. Nada foi gravado.');
    end if;
    v_contract_id := p_contract_id;
    select coalesce(sum("amountPaid"),0) into v_received
      from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(is_excess,false) = false
       and status not in ('Reabsorvida','Cancelada');
    v_contract."amountReceived" := case when coalesce(v_contract."isProBono",false) then 0 else v_received end;
    v_contract."amountReceivable" := case when coalesce(v_contract."isProBono",false) then 0
      else greatest(coalesce(v_contract."contractValue",0) - v_received, 0) end;
    update public.contracts c set
      client_id = v_contract.client_id, product_id = v_contract.product_id,
      product = v_contract.product, "lawArea" = v_contract."lawArea",
      status = v_contract.status, "launchDate" = v_contract."launchDate",
      "contractDate" = v_contract."contractDate",
      "processNumber" = v_contract."processNumber",
      "contractValue" = v_contract."contractValue",
      base_comissao = v_contract.base_comissao,
      "paymentMethod" = v_contract."paymentMethod",
      "installmentsCount" = v_contract."installmentsCount",
      "isProBono" = v_contract."isProBono", "isFinanced" = v_contract."isFinanced",
      "contractSigned" = v_contract."contractSigned",
      "proxySigned" = v_contract."proxySigned",
      "inssProtocol" = v_contract."inssProtocol", "inssNB" = v_contract."inssNB",
      "gpsGenerated" = v_contract."gpsGenerated",
      gps_generated_status = v_contract.gps_generated_status,
      "gpsPaid" = v_contract."gpsPaid",
      gps_forecast_date = v_contract.gps_forecast_date,
      gps_payment_date = v_contract.gps_payment_date,
      gps_value = v_contract.gps_value, gps_paid_value = v_contract.gps_paid_value,
      "inssDeferred" = v_contract."inssDeferred",
      "childbirthDate" = v_contract."childbirthDate",
      rn_birth_date = v_contract.rn_birth_date, rn_name = v_contract.rn_name,
      rn_sex = v_contract.rn_sex, indicator_id = v_contract.indicator_id,
      lawyer_id = v_contract.lawyer_id,
      "commissionPercent" = v_contract."commissionPercent",
      "commissionValue" = v_contract."commissionValue",
      "amountReceivable" = v_contract."amountReceivable",
      "amountReceived" = v_contract."amountReceived",
      observations = v_contract.observations, updated_by = v_contract.updated_by
     where c.id = p_contract_id and c.environment = p_environment
       and c.organization_id = p_organization_id;
    -- Parcelas abertas fora do novo desenho somem; pagas já foram conferidas.
    delete from public.installments
     where contract_id = p_contract_id and environment = p_environment
       and organization_id = p_organization_id
       and coalesce("amountPaid",0) <= 0.005 and status = 'Aberto'
       and not (id = any(v_payload_ids));
  end if;

  -- Parcelas do pacote, já escopadas.
  for v_inst in select * from jsonb_array_elements(p_installments) loop
    v_row := jsonb_populate_record(null::public.installments, v_inst);
    v_row.contract_id := v_contract_id;
    v_row.environment := p_environment;
    v_row.organization_id := p_organization_id;
    if v_row.id is not null and p_contract_id is not null then
      update public.installments i set
        "installmentNumber" = v_row."installmentNumber",
        "dueDate" = v_row."dueDate", amount = v_row.amount,
        "amountPaid" = v_row."amountPaid", status = v_row.status,
        interest = v_row.interest, fine = v_row.fine,
        updated_by = v_row.updated_by
       where i.id = v_row.id and i.contract_id = v_contract_id
         and i.environment = p_environment and i.organization_id = p_organization_id;
      if not found then
        raise exception 'Parcela % fora deste contrato/escopo.', v_row.id;
      end if;
    else
      v_row.id := null;
      insert into public.installments values (v_row.*);
    end if;
  end loop;

  -- Doenças vinculadas, se a tabela existir neste banco.
  if to_regclass('public.contract_diseases') is not null then
    delete from public.contract_diseases where contract_id = v_contract_id;
    if p_disease_ids is not null and array_length(p_disease_ids,1) is not null then
      insert into public.contract_diseases (contract_id, disease_id)
      select v_contract_id, d from unnest(p_disease_ids) d;
    end if;
  end if;

  v_result := jsonb_build_object('success', true, 'contract_id', v_contract_id, 'replayed', false);
  insert into public.app_idempotency_keys
    (environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (p_environment, p_organization_id, 'salvar_contrato',
          p_idempotency_key, v_hash, v_result);
  return v_result;
end $fn$;

create or replace function public.app_cancelar_contrato_v2(
  p_contract_id bigint, p_reason text, p_user_id bigint,
  p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_contract record; v_updated int := 0;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'contracts.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(btrim(p_reason),'') = '' then
    return jsonb_build_object('success', false, 'error', 'O motivo do cancelamento é obrigatório.'); end if;
  select * into v_contract from public.contracts
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Contrato não encontrado neste ambiente/organização.'); end if;
  if v_contract.status = 'Cancelado' then
    return jsonb_build_object('success', true, 'replayed', true, 'installments_updated', 0); end if;
  if v_contract.status = 'Quitado' then
    return jsonb_build_object('success', false, 'error', 'Não é possível cancelar um contrato já quitado.'); end if;
  if exists (select 1 from public.installments
              where contract_id = p_contract_id and environment = p_environment
                and organization_id = p_organization_id
                and coalesce("amountPaid",0) > 0.005
                and status not in ('Reabsorvida','Cancelada')) then
    return jsonb_build_object('success', false,
      'error', 'Não é possível cancelar um contrato com parcelas recebidas. Estorne os pagamentos antes.'); end if;
  update public.installments set status = 'Cancelada', updated_by = p_user_id
   where contract_id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id
     and status not in ('Quitado','Cancelada','Reabsorvida');
  get diagnostics v_updated = row_count;
  update public.contracts set
    status = 'Cancelado', "amountReceivable" = 0,
    "commissionValue" = 0, "commissionPaid" = false,
    observations = case when coalesce(observations,'') = ''
      then '[CANCELAMENTO]: ' || btrim(p_reason)
      else observations || E'\n\n[CANCELAMENTO]: ' || btrim(p_reason) end,
    updated_by = p_user_id
   where id = p_contract_id and environment = p_environment
     and organization_id = p_organization_id;
  return jsonb_build_object('success', true, 'replayed', false,
                            'installments_updated', v_updated);
end $fn$;

create or replace function public.app_criar_prazo_publicacao_v2(
  p_publication_id bigint, p_process_id bigint, p_deadline_date text,
  p_description text, p_responsible_id bigint, p_business_days int,
  p_calculation_memory text, p_publication_date date, p_justification text,
  p_importance text, p_user_id bigint, p_environment text, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_pub record; v_deadline_id bigint;
begin
  v_err := public._app_scope_error(p_environment, p_organization_id, 'prazos.create');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  v_err := public._app_scope_error(p_environment, p_organization_id, 'publicacoes.update');
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  if coalesce(btrim(p_justification),'') = '' then
    return jsonb_build_object('success', false, 'error', 'A criação do prazo exige justificativa.'); end if;
  select * into v_pub from public.publications
   where id = p_publication_id and environment = p_environment
     and organization_id = p_organization_id for update;
  if not found then
    return jsonb_build_object('success', false,
      'error', 'Publicação não encontrada neste ambiente/organização.'); end if;
  if v_pub.deadline_id is not null then
    return jsonb_build_object('success', true, 'deadline_id', v_pub.deadline_id, 'replayed', true);
  end if;
  if not exists (select 1 from public.processes
                  where id = p_process_id and environment = p_environment
                    and organization_id = p_organization_id) then
    return jsonb_build_object('success', false,
      'error', 'Processo fora deste ambiente/organização. Nenhum prazo foi criado.'); end if;
  insert into public.process_deadlines (
    process_id, deadline_date, description, responsible_id, business_days,
    calculation_memory, notification_date, publication_date, count_start_date,
    confirmed_at, confirmed_by, justification, environment, organization_id)
  values (
    p_process_id, p_deadline_date::timestamptz, p_description, p_responsible_id,
    p_business_days, p_calculation_memory, p_publication_date, p_publication_date,
    p_publication_date, now(), p_user_id, btrim(p_justification),
    p_environment, p_organization_id)
  returning id into v_deadline_id;
  update public.publications set
    status = 'Triada', decision = 'Prazo criado',
    decision_notes = btrim(p_justification), importance = p_importance,
    suggested_days = p_business_days, responsible_id = p_responsible_id,
    process_id = p_process_id, deadline_id = v_deadline_id,
    read_at = coalesce(read_at, now()), updated_at = now()
   where id = p_publication_id and environment = p_environment
     and organization_id = p_organization_id;
  return jsonb_build_object('success', true, 'deadline_id', v_deadline_id, 'replayed', false);
end $fn$;

revoke all on function public.app_salvar_contrato_v2(bigint, jsonb, jsonb, bigint[], text, text, uuid) from public, anon;
revoke all on function public.app_cancelar_contrato_v2(bigint, text, bigint, text, uuid) from public, anon;
revoke all on function public.app_criar_prazo_publicacao_v2(bigint, bigint, text, text, bigint, int, text, date, text, text, bigint, text, uuid) from public, anon;
grant execute on function public.app_salvar_contrato_v2(bigint, jsonb, jsonb, bigint[], text, text, uuid) to authenticated;
grant execute on function public.app_cancelar_contrato_v2(bigint, text, bigint, text, uuid) to authenticated;
grant execute on function public.app_criar_prazo_publicacao_v2(bigint, bigint, text, text, bigint, int, text, date, text, text, bigint, text, uuid) to authenticated;

commit;
