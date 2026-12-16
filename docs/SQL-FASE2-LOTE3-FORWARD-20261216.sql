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
