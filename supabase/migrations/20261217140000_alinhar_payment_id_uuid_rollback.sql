-- Rollback de 20261217140000_alinhar_payment_id_uuid.sql.
-- Aborta se já houver pagamentos vinculados nas colunas uuid (não há
-- conversão segura uuid -> bigint). Restaura o esquema/definições anteriores.

do $$
begin
  if exists (select 1 from public.installments where excess_of_payment_id is not null) then
    raise exception 'Abortado: installments.excess_of_payment_id tem valores; rollback exigiria limpeza manual.';
  end if;
  if exists (select 1 from public.financial_transactions where reverses_payment_id is not null) then
    raise exception 'Abortado: financial_transactions.reverses_payment_id tem valores; rollback exigiria limpeza manual.';
  end if;
end $$;

alter table public.installments
  drop constraint if exists installments_excess_of_payment_id_fkey;
alter table public.installments
  alter column excess_of_payment_id type bigint using null::bigint;

alter table public.financial_transactions
  drop constraint if exists financial_transactions_reverses_payment_id_fkey;
alter table public.financial_transactions
  alter column reverses_payment_id type bigint using null::bigint;

drop function public.app_estornar_pagamento_v2(uuid, text, boolean, bigint, text, text, uuid);

create or replace function public.app_estornar_pagamento_v2(
  p_payment_id bigint,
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
declare
  v_org_claim uuid;
  v_env_claim text;
  v_hash text;
  v_existing record;
  v_pay record;
  v_inst record;
  v_excess_amount numeric := 0;
  v_applied numeric;
  v_new_paid numeric;
  v_new_status text;
  v_descendants bigint[] := '{}';
  v_collapsed int := 0;
  v_reversal_id bigint;
  v_transaction_id bigint;
  v_new_received numeric;
  v_new_receivable numeric;
  v_contract_status text;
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

  v_hash := md5(concat_ws('|', p_payment_id, btrim(p_reason), coalesce(p_collapse, false)));

  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text || '|estornar_pagamento|' || p_idempotency_key, 0));

  select * into v_existing
    from public.app_idempotency_keys
   where environment = p_environment
     and organization_id = p_organization_id
     and operation = 'estornar_pagamento'
     and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.payload_hash <> v_hash then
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
  if v_inst.status = 'Cancelada' then
    return jsonb_build_object('success', false, 'error', 'Parcela cancelada não pode ser estornada.');
  end if;

  with recursive tree as (
    select id from public.installments
     where parent_installment_id = v_inst.id
       and environment = p_environment
       and organization_id = p_organization_id
       and coalesce(is_excess, false) = false
       and status not in ('Reabsorvida', 'Cancelada')
    union all
    select i.id from public.installments i
      join tree t on i.parent_installment_id = t.id
     where i.environment = p_environment
       and i.organization_id = p_organization_id
       and coalesce(i.is_excess, false) = false
       and i.status not in ('Reabsorvida', 'Cancelada')
  )
  select coalesce(array_agg(id), '{}') into v_descendants from tree;

  if array_length(v_descendants, 1) is not null then
    if not coalesce(p_collapse, false) then
      return jsonb_build_object('success', false,
        'error', 'Parcela com desdobramento: use Desfazer desdobramento para estornar. Nada foi gravado.');
    end if;
    if exists (select 1 from public.installments
                where id = any(v_descendants) and coalesce("amountPaid", 0) > 0.005) then
      return jsonb_build_object('success', false,
        'error', 'Subparcela com valor pago: estorne as subparcelas antes de desfazer o desdobramento. Nada foi gravado.');
    end if;
  end if;

  select coalesce(sum(amount), 0) into v_excess_amount
    from public.installments
   where excess_of_payment_id = p_payment_id
     and coalesce(is_excess, false)
     and status <> 'Cancelada'
     and environment = p_environment
     and organization_id = p_organization_id;

  v_applied := greatest(v_pay.amount - v_excess_amount, 0);
  v_new_paid := greatest(coalesce(v_inst."amountPaid", 0) - v_applied, 0);
  v_new_status := case
    when v_new_paid <= 0.005 then 'Estornado'
    when v_new_paid >= coalesce(v_inst.amount, 0) - 0.005 then 'Quitado'
    else 'Parcial' end;

  insert into public.payments (
    installment_id, payment_date, amount, description, account_id,
    category_id, type, reverses_payment_id, environment, organization_id)
  values (
    v_pay.installment_id, current_date, v_pay.amount,
    'Estorno: ' || btrim(p_reason),
    v_pay.account_id, v_pay.category_id, 'reversal', p_payment_id,
    p_environment, p_organization_id)
  returning id into v_reversal_id;

  insert into public.financial_transactions (
    date, amount, type, account_id, category_id, description,
    reverses_payment_id, environment, organization_id)
  values (
    current_date, v_pay.amount, 'expense', v_pay.account_id, v_pay.category_id,
    'Estorno de recebimento: ' || btrim(p_reason),
    p_payment_id, p_environment, p_organization_id)
  returning id into v_transaction_id;

  update public.installments
     set status = 'Cancelada', "amountPaid" = 0
   where excess_of_payment_id = p_payment_id
     and coalesce(is_excess, false)
     and status <> 'Cancelada'
     and environment = p_environment
     and organization_id = p_organization_id;

  if coalesce(p_collapse, false) and array_length(v_descendants, 1) is not null then
    update public.installments
       set status = 'Reabsorvida', parent_installment_id = null
     where id = any(v_descendants)
       and environment = p_environment
       and organization_id = p_organization_id;
    get diagnostics v_collapsed = row_count;
  end if;

  update public.installments
     set "amountPaid" = v_new_paid, status = v_new_status
   where id = v_inst.id
     and environment = p_environment
     and organization_id = p_organization_id;

  select coalesce(sum("amountPaid"), 0) into v_new_received
    from public.installments
   where contract_id = v_inst.contract_id
     and environment = p_environment
     and organization_id = p_organization_id
     and coalesce(is_excess, false) = false
     and status not in ('Reabsorvida', 'Cancelada');

  update public.contracts c
     set "amountReceived" = v_new_received,
         "amountReceivable" = greatest(coalesce(c."contractValue", 0) - v_new_received, 0)
   where c.id = v_inst.contract_id
     and c.environment = p_environment
     and c.organization_id = p_organization_id
  returning c."amountReceivable", c.status into v_new_receivable, v_contract_status;

  v_result := jsonb_build_object(
    'success', true,
    'reversal_payment_id', v_reversal_id,
    'transaction_id', v_transaction_id,
    'installment_id', v_inst.id,
    'account_id', v_pay.account_id,
    'amount', v_pay.amount,
    'excess_amount', v_excess_amount,
    'collapsed_count', v_collapsed,
    'new_received', v_new_received,
    'new_receivable', v_new_receivable,
    'new_status', v_contract_status,
    'replayed', false);

  insert into public.app_idempotency_keys (
    environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (
    p_environment, p_organization_id, 'estornar_pagamento',
    p_idempotency_key, v_hash, v_result);

  return v_result;
end;
$function$;

revoke all on function public.app_estornar_pagamento_v2(bigint, text, boolean, bigint, text, text, uuid) from public;
grant execute on function public.app_estornar_pagamento_v2(bigint, text, boolean, bigint, text, text, uuid) to authenticated, service_role;

-- Restaura app_receber_parcela_v2 gravando null em excess_of_payment_id
-- (coluna bigint de volta).
-- ============================================================================
-- app_receber_parcela_v2: filha e excedente não podem repetir o
-- "installmentNumber" da parcela-mãe.
--
-- Sintoma: 23505 duplicate key value violates unique constraint
-- "uq_installments_contract_number" ao receber parcialmente uma parcela.
-- A função copiava v_inst."installmentNumber" para a parcela-filha e para o
-- excedente, e o contrato já tem esse número (o da própria mãe).
--
-- Correção (mesmo critério já usado em rpc_recebimento_com_desdobramento):
--   * parcela-filha: número = max("installmentNumber")+1 no contrato;
--     installment_path = path da mãe (ou número da mãe) || '.' || índice;
--   * excedente: número = max+1 no contrato e parent_installment_id nulo —
--     o vínculo fica em excess_of_installment_id (não entra na árvore de
--     desdobramento nem bloqueia o colapso do recebimento parcial).
--   * excess_of_payment_id segue nulo até a coluna bigint virar uuid.
-- ============================================================================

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
declare
  v_org_claim uuid;
  v_env_claim text;
  v_hash text;
  v_existing record;
  v_inst record;
  v_contract_status text;
  v_saldo numeric;
  v_aplicado numeric;
  v_excedente numeric;
  v_payment_id uuid;
  v_transaction_id bigint;
  v_child_id bigint;
  v_excess_id bigint;
  v_numero_novo integer;
  v_path_pai text;
  v_indice_filha integer;
  v_path_novo text;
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
    coalesce(p_payment_method, ''), coalesce(p_interest, 0), coalesce(p_fine, 0)));

  -- Serializa a mesma chave: concorrência devolve o mesmo resultado.
  perform pg_advisory_xact_lock(hashtextextended(
    p_environment || '|' || p_organization_id::text || '|receber_parcela|' || p_idempotency_key, 0));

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
  if coalesce(v_inst.is_excess, false) then
    return jsonb_build_object('success', false, 'error', 'Parcela de excedente já está quitada.');
  end if;
  if v_inst.status = 'Cancelada' then
    return jsonb_build_object('success', false, 'error', 'Parcela cancelada não pode ser recebida.');
  end if;
  if v_inst.status = 'Quitado' then
    return jsonb_build_object('success', false, 'error', 'Parcela já quitada.');
  end if;

  select status into v_contract_status
    from public.contracts
   where id = v_inst.contract_id
     and environment = p_environment
     and organization_id = p_organization_id;
  if v_contract_status = 'Cancelado' then
    return jsonb_build_object('success', false, 'error', 'Contrato cancelado não pode receber parcela.');
  end if;

  if not exists (select 1 from public.bank_accounts
                  where id = p_account_id and environment = p_environment
                    and organization_id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Conta fora deste ambiente/organização.');
  end if;
  if not exists (select 1 from public.financial_categories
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

  -- Pagamento: valor cheio que entrou no caixa, vinculado à parcela.
  insert into public.payments (
    installment_id, payment_date, amount, description, account_id,
    category_id, payment_method, type, environment, organization_id)
  values (
    p_installment_id, p_date, p_amount_paid,
    coalesce(nullif(p_description, ''), 'Recebimento de parcela'),
    p_account_id, p_category_id, p_payment_method, 'payment',
    p_environment, p_organization_id)
  returning id into v_payment_id;

  -- Caixa: lançamento único do valor cheio (saldo da conta via trigger).
  insert into public.financial_transactions (
    date, amount, type, account_id, category_id, description,
    environment, organization_id)
  values (
    p_date, p_amount_paid, 'income', p_account_id, p_category_id,
    coalesce(nullif(p_description, ''), 'Recebimento de parcela'),
    p_environment, p_organization_id)
  returning id into v_transaction_id;

  -- Parcela original: só o aplicado abate o saldo dela.
  update public.installments
     set "amountPaid" = coalesce("amountPaid", 0) + v_aplicado,
         status = case when v_aplicado >= v_saldo - 0.005 then 'Quitado' else 'Parcial' end
   where id = p_installment_id
     and environment = p_environment
     and organization_id = p_organization_id;

  -- Parcial: filha com o saldo restante, mesmo vencimento e contrato.
  -- Número novo (max+1) porque (contract_id, installmentNumber) é único;
  -- installment_path monta a árvore (ex.: 1 -> 1.1 -> 1.1.1).
  if p_amount_paid < v_saldo - 0.005 then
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
     where parent_installment_id = p_installment_id;
    v_path_novo := v_path_pai || '.' || v_indice_filha::text;

    insert into public.installments (
      contract_id, "installmentNumber", "dueDate", amount, "amountPaid",
      status, environment, organization_id, parent_installment_id, type,
      kind, gps_guide_id, gps_competence, awaiting_benefit, installment_path)
    values (
      v_inst.contract_id, v_numero_novo, v_inst."dueDate",
      v_saldo - p_amount_paid, 0, 'Aberto', p_environment, p_organization_id,
      p_installment_id, coalesce(v_inst.type, 'income'),
      coalesce(v_inst.kind, 'honorarios'), v_inst.gps_guide_id,
      v_inst.gps_competence, coalesce(v_inst.awaiting_benefit, false),
      v_path_novo)
    returning id into v_child_id;
  end if;

  -- Excedente: parcela automática já quitada, vinculada ao pagamento.
  -- Fora de previstas (Quitado) e fora de comissão (is_excess). Não entra na
  -- árvore de desdobramento (parent_installment_id nulo); o vínculo com a
  -- parcela de origem fica em excess_of_installment_id.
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
      parent_installment_id, type, kind)
    values (
      v_inst.contract_id, v_numero_novo, p_date,
      v_excedente, v_excedente, 'Quitado', p_environment, p_organization_id,
      true, null, p_installment_id,
      null, coalesce(v_inst.type, 'income'), 'excedente')
    returning id into v_excess_id;
  end if;

  v_result := jsonb_build_object(
    'success', true,
    'payment_id', v_payment_id,
    'transaction_id', v_transaction_id,
    'child_installment_id', v_child_id,
    'excess_installment_id', v_excess_id,
    'excess_amount', v_excedente,
    'applied_amount', v_aplicado,
    'replayed', false);

  insert into public.app_idempotency_keys (
    environment, organization_id, operation, idempotency_key, payload_hash, result)
  values (
    p_environment, p_organization_id, 'receber_parcela',
    p_idempotency_key, v_hash, v_result);

  return v_result;
end;
$function$;

