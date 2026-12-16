-- ============================================================================
-- FASE 2 — RESTANTE DE UMA SÓ VEZ (16/12/2026)
-- Concatena, nesta ordem, os FORWARD dos Lotes 2B, 3, 4 e 5.
-- Cada lote mantém a SUA transação (begin/commit próprios): se um lote
-- falhar, ele inteiro volta atrás e os lotes anteriores já commitados
-- NÃO são desfeitos. Ao concluir cada lote, um NOTICE nomeia o lote.
-- Pré-requisitos já aplicados por Al: Lote 1 e Lote 2 (item 2.1).
-- No fim, uma verificação única somente leitura lista funções, colunas e
-- índices criados. Arquivos originais de cada lote ficam intactos.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- LOTE 2B (item 2.2 — estorno) — arquivo original: docs/SQL-FASE2-LOTE2B-FORWARD-20261216.sql
-- ----------------------------------------------------------------------------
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

do $$ begin raise notice 'FASE 2 LOTE 2B (item 2.2 — estorno): CONCLUIDO.'; end $$;

-- ----------------------------------------------------------------------------
-- LOTE 3 (item 3.2 — relatórios) — arquivo original: docs/SQL-FASE2-LOTE3-FORWARD-20261216.sql
-- ----------------------------------------------------------------------------
-- ============================================================================
-- FASE 2 LOTE 3 — FORWARD (16/12/2026) — item 3.2, relatórios que fecham
-- Cada função devolve {success,total_count,totals,rows} da MESMA consulta
-- filtrada: KPI = soma da lista filtrada, sem teto silencioso (a página de
-- linhas é limitada, o total não). Escopo environment+organization
-- conferido contra a sessão e permissão reports.read em todas.
-- Comissões pela fonte real (commission_payments), incluindo parcial;
-- parcela de excedente is_excess nunca entra em comissão nem em A Receber.
-- Transação única. Não concede acesso a ninguém, não altera dado.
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
  if not exists (select 1 from public.permissions where slug = 'reports.read') then
    raise exception 'Abortado: slug reports.read ausente em permissions.'; end if;
end $$;

create or replace function public._app_report_scope_error(p_environment text, p_organization_id uuid)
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
  if not public.user_can('reports.read') then
    return 'Sem permissão para relatórios.'; end if;
  return null;
end $fn$;
revoke all on function public._app_report_scope_error(text, uuid) from public, anon, authenticated;

-- Recebimentos líquidos: pagamento estornado e sua reversão fora, mesmo
-- que o estorno caia fora da janela do relatório.
create or replace function public.app_report_recebimentos(
  p_environment text, p_organization_id uuid,
  p_start date, p_end date, p_account_id bigint, p_tag text,
  p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_result jsonb;
begin
  v_err := public._app_report_scope_error(p_environment, p_organization_id);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  with filtered as (
    select pay.id, pay.payment_date, pay.amount, pay.description,
           ba.name as account_name, fc.name as category_name,
           i."installmentNumber" as installment_number,
           c."processNumber" as process_number, cl.name as client_name
      from public.payments pay
      left join public.bank_accounts ba on ba.id = pay.account_id
      left join public.financial_categories fc on fc.id = pay.category_id
      left join public.installments i on i.id = pay.installment_id
      left join public.contracts c on c.id = i.contract_id
      left join public.clients cl on cl.id = c.client_id
     where pay.environment = p_environment
       and pay.organization_id = p_organization_id
       and coalesce(pay.type, 'payment') = 'payment'
       and pay.payment_date >= p_start and pay.payment_date <= p_end
       and (p_account_id is null or pay.account_id = p_account_id)
       and (coalesce(p_tag, '') = '' or cl.tags::text ilike '%' || p_tag || '%')
       and not exists (select 1 from public.payments r
                        where r.type = 'reversal' and r.reverses_payment_id = pay.id
                          and r.environment = p_environment
                          and r.organization_id = p_organization_id)
  )
  select jsonb_build_object(
    'success', true,
    'total_count', (select count(*) from filtered),
    'totals', jsonb_build_object('total_amount',
      (select coalesce(sum(amount), 0) from filtered)),
    'rows', coalesce((select jsonb_agg(row_to_json(f) order by f.payment_date, f.id)
                        from (select * from filtered order by payment_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f), '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;

-- A Receber: regra única de status, fora Cancelada/Reabsorvida/excedente e
-- contrato Cancelado; KPIs sobre o mesmo conjunto filtrado.
create or replace function public.app_report_a_receber(
  p_environment text, p_organization_id uuid,
  p_start date, p_end date, p_show_all boolean,
  p_search text, p_tag text, p_status_filter text,
  p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_result jsonb;
begin
  v_err := public._app_report_scope_error(p_environment, p_organization_id);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  with filtered as (
    select i.id, i.amount, i."amountPaid" as amount_paid, i."dueDate" as due_date,
           i.status, i."installmentNumber" as installment_number, i.contract_id,
           c."processNumber" as process_number, c.status as contract_status,
           cl.name as client_name, cl.tags as client_tags,
           greatest(coalesce(i.amount,0) - coalesce(i."amountPaid",0), 0) as remaining
      from public.installments i
      join public.contracts c on c.id = i.contract_id
        and c.environment = p_environment and c.organization_id = p_organization_id
      left join public.clients cl on cl.id = c.client_id
     where i.environment = p_environment
       and i.organization_id = p_organization_id
       and i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado')
       and coalesce(i.is_excess, false) = false
       and c.status <> 'Cancelado'
       and coalesce(i.amount,0) - coalesce(i."amountPaid",0) > 0.005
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
      'vencendo_este_mes', (select coalesce(sum(remaining),0) from filtered
        where date_trunc('month', due_date) = date_trunc('month', current_date)),
      'total_em_atraso', (select coalesce(sum(remaining),0) from filtered
        where due_date < current_date),
      'total_residuais', (select coalesce(sum(remaining),0) from filtered
        where amount_paid > 0 and amount_paid < amount)),
    'rows', coalesce((select jsonb_agg(row_to_json(f) order by f.due_date, f.id)
                        from (select * from filtered order by due_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f), '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;

-- Comissões pela fonte real: pago = soma de commission_payments do
-- contrato no escopo, parcial aparece; excedente is_excess não gera
-- comissão (comissão é do contrato, nunca da parcela de excedente).
create or replace function public.app_report_comissoes(
  p_environment text, p_organization_id uuid, p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_result jsonb;
begin
  v_err := public._app_report_scope_error(p_environment, p_organization_id);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  with filtered as (
    select c.id, c."contractValue" as contract_value, c.base_comissao,
           c."commissionPercent" as commission_percent,
           c."commissionValue" as commission_value,
           c."contractDate" as contract_date, c.status as contract_status,
           cl.name as client_name, ind.name as indicator_name, pr.name as product_name,
           coalesce(cp.paid, 0) as commission_paid_amount,
           case
             when c.status = 'Cancelado' then 'Cancelado'
             when coalesce(c."commissionPaid", false)
               or coalesce(cp.paid,0) >= coalesce(c."commissionValue",0) - 0.005 then 'Quitado'
             when coalesce(cp.paid,0) > 0.005 then 'Parcial'
             else 'Aberto' end as status
      from public.contracts c
      left join public.clients cl on cl.id = c.client_id
      left join public.indicators ind on ind.id = c.indicator_id
      left join public.products pr on pr.id = c.product_id
      left join lateral (
        select sum(amount_paid) as paid from public.commission_payments x
         where x.contract_id = c.id
           and x.environment = p_environment
           and x.organization_id = p_organization_id
      ) cp on true
     where c.environment = p_environment
       and c.organization_id = p_organization_id
       and coalesce(c."commissionValue", 0) <> 0
  )
  select jsonb_build_object(
    'success', true,
    'total_count', (select count(*) from filtered),
    'totals', jsonb_build_object(
      'total_comissao', (select coalesce(sum(commission_value),0) from filtered
                          where contract_status <> 'Cancelado'),
      'total_pago', (select coalesce(sum(commission_paid_amount),0) from filtered
                      where contract_status <> 'Cancelado'),
      'total_pendente', (select coalesce(sum(greatest(commission_value - commission_paid_amount,0)),0)
                           from filtered where contract_status <> 'Cancelado')),
    'rows', coalesce((select jsonb_agg(row_to_json(f) order by f.contract_date, f.id)
                        from (select * from filtered order by contract_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f), '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;

-- GPS agregado: totais sobre o mesmo filtro da lista.
create or replace function public.app_report_gps(
  p_environment text, p_organization_id uuid, p_filter text,
  p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_result jsonb;
begin
  v_err := public._app_report_scope_error(p_environment, p_organization_id);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  with filtered as (
    select c.id, cl.name as client_name, c."childbirthDate" as childbirth_date,
           c.gps_forecast_date, c."gpsGenerated" as gps_generated,
           c."gpsPaid" as gps_paid, c.gps_payment_date,
           coalesce(c.gps_value,0) as gps_value,
           coalesce(c.gps_paid_value,0) as gps_paid_value,
           c."inssProtocol" as inss_protocol_number,
           coalesce(c."isFinanced", false) as is_financed, c.status
      from public.contracts c
      left join public.clients cl on cl.id = c.client_id
     where c.environment = p_environment
       and c.organization_id = p_organization_id
       and c.gps_forecast_date is not null
       and (coalesce(p_filter,'all') = 'all'
            or (p_filter = 'paid' and coalesce(c."gpsPaid", false))
            or (p_filter = 'unpaid' and not coalesce(c."gpsPaid", false))
            or (p_filter = 'financed' and coalesce(c."isFinanced", false))
            or (p_filter = 'normal' and not coalesce(c."isFinanced", false))
            or (p_filter = 'divergence'
                and coalesce(c.gps_value,0) <> coalesce(c.gps_paid_value,0)))
  )
  select jsonb_build_object(
    'success', true,
    'total_count', (select count(*) from filtered),
    'totals', jsonb_build_object(
      'total_pendente', (select coalesce(sum(gps_value - gps_paid_value),0) from filtered
                          where lower(coalesce(status,'')) <> 'cancelado'),
      'total_pago', (select coalesce(sum(gps_paid_value),0) from filtered
                      where lower(coalesce(status,'')) <> 'cancelado'),
      'total_geral', (select coalesce(sum(gps_value),0) from filtered
                       where lower(coalesce(status,'')) <> 'cancelado'),
      'total_gps', (select coalesce(sum(gps_value),0) from filtered)),
    'rows', coalesce((select jsonb_agg(row_to_json(f)
                        order by (lower(coalesce(f.status,'')) = 'cancelado'),
                                 coalesce(f.gps_paid,false), f.gps_forecast_date, f.id)
                        from (select * from filtered
                               order by (lower(coalesce(status,'')) = 'cancelado'),
                                        coalesce(gps_paid,false), gps_forecast_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f), '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;

revoke all on function public.app_report_recebimentos(text, uuid, date, date, bigint, text, int, int) from public, anon;
revoke all on function public.app_report_a_receber(text, uuid, date, date, boolean, text, text, text, int, int) from public, anon;
revoke all on function public.app_report_comissoes(text, uuid, int, int) from public, anon;
revoke all on function public.app_report_gps(text, uuid, text, int, int) from public, anon;
grant execute on function public.app_report_recebimentos(text, uuid, date, date, bigint, text, int, int) to authenticated;
grant execute on function public.app_report_a_receber(text, uuid, date, date, boolean, text, text, text, int, int) to authenticated;
grant execute on function public.app_report_comissoes(text, uuid, int, int) to authenticated;
grant execute on function public.app_report_gps(text, uuid, text, int, int) to authenticated;

commit;

do $$ begin raise notice 'FASE 2 LOTE 3 (item 3.2 — relatórios): CONCLUIDO.'; end $$;

-- ----------------------------------------------------------------------------
-- LOTE 4 (contrato e prazo tudo-ou-nada) — arquivo original: docs/SQL-FASE2-LOTE4-FORWARD-20261216.sql
-- ----------------------------------------------------------------------------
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

do $$ begin raise notice 'FASE 2 LOTE 4 (contrato e prazo tudo-ou-nada): CONCLUIDO.'; end $$;

-- ----------------------------------------------------------------------------
-- LOTE 5 (índices de paginação) — arquivo original: docs/SQL-FASE2-LOTE5-FORWARD-20261216.sql
-- ----------------------------------------------------------------------------
-- FASE 2 LOTE 5 — FORWARD (16/12/2026): índices das consultas paginadas.
-- Só índice, nenhum dado alterado, nenhum acesso concedido. Coluna ausente
-- numa tabela legada pula o índice dela com aviso, sem abortar o lote.
begin;
do $$
declare r record;
begin
  for r in select * from (values
    ('idx_fase2_tx_escopo_data', 'financial_transactions', '(environment, organization_id, date desc, id desc)'),
    ('idx_fase2_parcelas_escopo_status_venc', 'installments', '(environment, organization_id, status, "dueDate", id)'),
    ('idx_fase2_pagamentos_escopo_data', 'payments', '(environment, organization_id, payment_date, id)'),
    ('idx_fase2_publicacoes_escopo_data_status', 'publications', '(environment, organization_id, publication_date desc, status, id)'),
    ('idx_fase2_clientes_escopo_nome', 'clients', '(environment, organization_id, name, id)'),
    ('idx_fase2_clientes_escopo_documento', 'clients', '(environment, organization_id, document)'),
    ('idx_fase2_processos_cliente', 'processes', '(client_id, id)'),
    ('idx_fase2_contratos_cliente', 'contracts', '(client_id, id)')
  ) as t(nome, tabela, cols) loop
    begin
      execute format('create index if not exists %I on public.%I %s', r.nome, r.tabela, r.cols);
    exception when undefined_column or undefined_table then
      raise notice '%: coluna/tabela ausente, índice pulado.', r.nome;
    end;
  end loop;
end $$;
commit;

do $$ begin raise notice 'FASE 2 LOTE 5 (índices de paginação): CONCLUIDO.'; end $$;

-- ----------------------------------------------------------------------------
-- VERIFICAÇÃO ÚNICA (somente leitura): funções, colunas e índices criados.
-- Esperado: 10 funções, 3 colunas de reversão/excedente e 9 índices.
-- ----------------------------------------------------------------------------
select 'funcao' as tipo, p.proname as nome
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_estornar_pagamento_v2',
                     '_app_report_scope_error', 'app_report_recebimentos',
                     'app_report_a_receber', 'app_report_comissoes',
                     'app_report_gps', '_app_scope_error',
                     'app_salvar_contrato_v2', 'app_cancelar_contrato_v2',
                     'app_criar_prazo_publicacao_v2')
union all
select 'coluna', table_name || '.' || column_name
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'payments' and column_name in ('reverses_payment_id', 'type'))
     or (table_name = 'financial_transactions' and column_name = 'reverses_payment_id'))
union all
select 'indice', indexname
  from pg_indexes
 where schemaname = 'public'
   and indexname in ('uq_payments_reverses_payment',
                     'idx_fase2_tx_escopo_data',
                     'idx_fase2_parcelas_escopo_status_venc',
                     'idx_fase2_pagamentos_escopo_data',
                     'idx_fase2_publicacoes_escopo_data_status',
                     'idx_fase2_clientes_escopo_nome',
                     'idx_fase2_clientes_escopo_documento',
                     'idx_fase2_processos_cliente',
                     'idx_fase2_contratos_cliente')
 order by tipo, nome;
