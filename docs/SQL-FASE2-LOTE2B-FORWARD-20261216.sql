-- ============================================================================
-- FASE 2 LOTE 2B — FORWARD (16/12/2026) — item 2.2
-- Estorno de pagamento específico, sem duplicidade:
--   * o dinheiro volta OBRIGATORIAMENTE para a conta do recebimento
--     original (decisão de Al) — a função nem recebe conta de destino;
--   * chave de idempotência reaproveitando app_idempotency_keys do Lote 2;
--     repetir devolve o mesmo resultado; mesma chave com dados diferentes
--     = erro; pagamento já estornado = recusa legível;
--   * reversão vinculada ao pagamento original (reverses_payment_id) e
--     lançamento de caixa vinculado ao mesmo pagamento;
--   * parcela de excedente quitada vinculada é cancelada junto, e o
--     recálculo de parcela/contrato acontece na mesma transação;
--   * desdobramento (collapse): reabsorve descendentes sem pagamento;
--     descendente com valor pago barra o estorno.
-- Transação única: erro aborta tudo. Não concede acesso a ninguém.
-- Pré-requisito: Lote 2 aplicado (app_idempotency_keys e colunas de
-- excedente). As guardas abortam se faltar helper, slug ou coluna.
-- ============================================================================
begin;

do $$
declare
  v_faltando text;
begin
  if to_regprocedure('public._tenant_claim_organization_id()') is null then
    raise exception 'Abortado: helper _tenant_claim_organization_id ausente.'; end if;
  if to_regprocedure('public._rls_environment()') is null then
    raise exception 'Abortado: helper _rls_environment ausente.'; end if;
  if to_regprocedure('public.user_can(text)') is null then
    raise exception 'Abortado: helper user_can(text) ausente.'; end if;
  if to_regclass('public.app_idempotency_keys') is null then
    raise exception 'Abortado: app_idempotency_keys ausente — rode o Lote 2 antes.'; end if;
  if not exists (select 1 from public.permissions where slug = 'receivables.update') then
    raise exception 'Abortado: slug receivables.update ausente em permissions.'; end if;

  select string_agg(tabela || '.' || coluna, ', ') into v_faltando
    from (values
      ('payments','id'), ('payments','installment_id'),
      ('payments','payment_date'), ('payments','amount'),
      ('payments','description'), ('payments','account_id'),
      ('payments','category_id'), ('payments','environment'),
      ('payments','organization_id'),
      ('installments','id'), ('installments','contract_id'),
      ('installments','amount'), ('installments','amountPaid'),
      ('installments','status'), ('installments','environment'),
      ('installments','organization_id'), ('installments','is_excess'),
      ('installments','excess_of_payment_id'),
      ('installments','parent_installment_id'),
      ('financial_transactions','date'), ('financial_transactions','amount'),
      ('financial_transactions','type'), ('financial_transactions','account_id'),
      ('financial_transactions','category_id'),
      ('financial_transactions','description'),
      ('financial_transactions','environment'),
      ('financial_transactions','organization_id'),
      ('contracts','id'), ('contracts','status'),
      ('contracts','amountReceived'), ('contracts','amountReceivable'),
      ('contracts','contractValue'), ('contracts','environment'),
      ('contracts','organization_id'),
      ('bank_accounts','id'), ('bank_accounts','environment'),
      ('bank_accounts','organization_id')
    ) as req(tabela, coluna)
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = req.tabela
        and c.column_name = req.coluna);
  if v_faltando is not null then
    raise exception 'Abortado: colunas ausentes: %', v_faltando; end if;
end $$;

-- Vínculo formal da reversão com o pagamento original, nos dois registros.
alter table public.payments
  add column if not exists reverses_payment_id bigint,
  add column if not exists type text;
alter table public.financial_transactions
  add column if not exists reverses_payment_id bigint;

-- Uma reversão por pagamento original, mesmo sob concorrência.
create unique index if not exists uq_payments_reverses_payment
  on public.payments (reverses_payment_id)
  where type = 'reversal' and reverses_payment_id is not null;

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

  -- Serializa a mesma chave: concorrência devolve o mesmo resultado.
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

  -- Pagamento específico, travado, no escopo da sessão.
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

  -- Descendentes do desdobramento (filhas do parcial), sem a de excedente.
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

  -- Excedente quitado vinculado a este pagamento sai junto com o estorno.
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

  -- Reversão vinculada, na conta ORIGINAL do recebimento.
  insert into public.payments (
    installment_id, payment_date, amount, description, account_id,
    category_id, type, reverses_payment_id, environment, organization_id)
  values (
    v_pay.installment_id, current_date, v_pay.amount,
    'Estorno: ' || btrim(p_reason),
    v_pay.account_id, v_pay.category_id, 'reversal', p_payment_id,
    p_environment, p_organization_id)
  returning id into v_reversal_id;

  -- Caixa: saída do valor cheio na conta original, vinculada ao pagamento.
  insert into public.financial_transactions (
    date, amount, type, account_id, category_id, description,
    reverses_payment_id, environment, organization_id)
  values (
    current_date, v_pay.amount, 'expense', v_pay.account_id, v_pay.category_id,
    'Estorno de recebimento: ' || btrim(p_reason),
    p_payment_id, p_environment, p_organization_id)
  returning id into v_transaction_id;

  -- Parcela de excedente vinculada: cancelada, vínculo preservado.
  update public.installments
     set status = 'Cancelada', "amountPaid" = 0
   where excess_of_payment_id = p_payment_id
     and coalesce(is_excess, false)
     and status <> 'Cancelada'
     and environment = p_environment
     and organization_id = p_organization_id;

  -- Desdobramento desfeito: descendentes reabsorvidos e ocultos.
  if coalesce(p_collapse, false) and array_length(v_descendants, 1) is not null then
    update public.installments
       set status = 'Reabsorvida', parent_installment_id = null
     where id = any(v_descendants)
       and environment = p_environment
       and organization_id = p_organization_id;
    get diagnostics v_collapsed = row_count;
  end if;

  -- Parcela original recalculada.
  update public.installments
     set "amountPaid" = v_new_paid, status = v_new_status
   where id = v_inst.id
     and environment = p_environment
     and organization_id = p_organization_id;

  -- Contrato recalculado na mesma transação, sem a parcela de excedente.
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

revoke all on function public.app_estornar_pagamento_v2(
  bigint, text, boolean, bigint, text, text, uuid)
  from public, anon;
grant execute on function public.app_estornar_pagamento_v2(
  bigint, text, boolean, bigint, text, text, uuid)
  to authenticated;

commit;
