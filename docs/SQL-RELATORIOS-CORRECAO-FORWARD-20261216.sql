-- ============================================================================
-- RELATÓRIOS — CORREÇÃO (FORWARD, 16/12/2026)
-- Recria as 4 RPCs de relatório do Lote 3 (Fase 2) mantendo assinaturas
-- atuais (recebimentos com p_account_id bigint: bank_accounts.id é bigint,
-- conferido no banco em 16/12/2026; a hipótese UUID foi descartada) e o
-- formato {success,total_count,totals,rows}, corrigindo:
--   1) recebimentos: tipo da parcela (Honorários/Reembolso GPS/Despesa
--      financiada/Excedente/Avulso) + subtotais que somam o total;
--   2) a receber: status reais completos (incl. Prorrogado/Estornada/
--      Antecipado(a)) + tipo + subtotais que somam o pendente;
--   3) comissões: joins escopados environment+organization;
--   4) GPS: guias (contract_gps_guides) + legado (contrato sem guia) +
--      despesas financiadas (contract_expenses), totais GPS separados
--      dos totais de despesas, por tipo de despesa.
-- Todos os joins conferem environment+organization (as duas bases:
-- production/test + organization). Escopo e reports.read continuam
-- conferidos contra a sessão por _app_report_scope_error.
-- Transação única, idempotente. Antes de recriar, guarda as definições
-- atuais em _backup_report_functions_20261216 (revogada de todos) para
-- o ROLLBACK; rodar de novo NÃO sobrescreve o backup original.
-- Não altera dado de negócio, não concede acesso além de authenticated.
-- ============================================================================
begin;

-- Guardas: helpers, slug, tabelas e colunas das quais as RPCs dependem.
do $$
declare
  v_missing text;
  v_pay_account text;
  v_bank_account text;
begin
  if to_regprocedure('public._tenant_claim_organization_id()') is null then
    raise exception 'Abortado: helper _tenant_claim_organization_id ausente.'; end if;
  if to_regprocedure('public._rls_environment()') is null then
    raise exception 'Abortado: helper _rls_environment ausente.'; end if;
  if to_regprocedure('public.user_can(text)') is null then
    raise exception 'Abortado: helper user_can(text) ausente.'; end if;
  if to_regprocedure('public._app_report_scope_error(text,uuid)') is null then
    raise exception 'Abortado: helper _app_report_scope_error ausente (rode o Lote 3 antes).'; end if;
  if not exists (select 1 from public.permissions where slug = 'reports.read') then
    raise exception 'Abortado: slug reports.read ausente em permissions.'; end if;

  select string_agg(req.tabela || '.' || req.coluna, ', ' order by req.tabela, req.coluna)
    into v_missing
    from (values
      ('payments','id'),('payments','environment'),('payments','organization_id'),
      ('payments','account_id'),('payments','category_id'),('payments','installment_id'),
      ('bank_accounts','id'),('bank_accounts','environment'),('bank_accounts','organization_id'),
      ('financial_categories','id'),('financial_categories','environment'),('financial_categories','organization_id'),
      ('installments','id'),('installments','environment'),('installments','organization_id'),
      ('installments','contract_id'),('installments','kind'),('installments','expense_id'),
      ('installments','gps_guide_id'),('installments','is_excess'),('installments','status'),
      ('contracts','id'),('contracts','environment'),('contracts','organization_id'),
      ('contracts','client_id'),('contracts','gps_forecast_date'),
      ('clients','id'),('clients','environment'),('clients','organization_id'),
      ('indicators','id'),('indicators','environment'),('indicators','organization_id'),
      ('products','id'),('products','environment'),('products','organization_id'),
      ('commission_payments','contract_id'),('commission_payments','environment'),
      ('commission_payments','organization_id'),
      ('contract_gps_guides','id'),('contract_gps_guides','contract_id'),
      ('contract_gps_guides','environment'),('contract_gps_guides','organization_id'),
      ('contract_gps_guides','competence'),('contract_gps_guides','due_date'),
      ('contract_gps_guides','amount'),('contract_gps_guides','paid_amount'),
      ('contract_gps_guides','paid_date'),('contract_gps_guides','paid_by'),
      ('contract_gps_guides','status'),('contract_gps_guides','installment_id'),
      ('contract_gps_guides','reimbursed_amount'),
      ('contract_expenses','id'),('contract_expenses','contract_id'),
      ('contract_expenses','environment'),('contract_expenses','organization_id'),
      ('contract_expenses','type'),('contract_expenses','description'),
      ('contract_expenses','amount'),('contract_expenses','advanced_date'),
      ('contract_expenses','due_date'),('contract_expenses','advanced_by'),
      ('contract_expenses','status'),('contract_expenses','installment_id'),
      ('contract_expenses','reimbursed_amount')
    ) as req(tabela, coluna)
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = req.tabela
        and c.column_name = req.coluna);
  if v_missing is not null then
    raise exception 'Abortado: tabelas/colunas ausentes: %. Rode antes GPS/Despesas financiadas. Nada foi alterado.', v_missing;
  end if;

  select data_type into v_pay_account
    from information_schema.columns
   where table_schema = 'public' and table_name = 'payments'
     and column_name = 'account_id';
  if v_pay_account is distinct from 'bigint' then
    raise exception 'Abortado: payments.account_id é % (esperado bigint). Nada foi alterado.',
      coalesce(v_pay_account, 'ausente');
  end if;

  select data_type into v_bank_account
    from information_schema.columns
   where table_schema = 'public' and table_name = 'bank_accounts'
     and column_name = 'id';
  if v_bank_account is distinct from 'bigint' then
    raise exception 'Abortado: bank_accounts.id é % (esperado bigint). Nada foi alterado.',
      coalesce(v_bank_account, 'ausente');
  end if;
end $$;

-- Backup das definições atuais (só na primeira vez; nunca sobrescreve).
create table if not exists public._backup_report_functions_20261216 (
  function_name text not null,
  identity_arguments text not null,
  definition text not null,
  backed_up_at timestamptz not null default now(),
  primary key (function_name, identity_arguments)
);
alter table public._backup_report_functions_20261216 enable row level security;
revoke all on table public._backup_report_functions_20261216
  from public, anon, authenticated;

insert into public._backup_report_functions_20261216
  (function_name, identity_arguments, definition)
select p.proname,
       pg_get_function_identity_arguments(p.oid),
       pg_get_functiondef(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_report_recebimentos', 'app_report_a_receber',
                     'app_report_comissoes', 'app_report_gps')
on conflict (function_name, identity_arguments) do nothing;

-- Assinatura errada de recebimentos com p_account_id uuid, se existir:
-- já está no backup acima; sai para não disputar com a bigint correta
-- (payments.account_id e bank_accounts.id são bigint).
drop function if exists public.app_report_recebimentos(text, uuid, date, date, uuid, text, int, int);

-- 1) Recebimentos líquidos (estornado e reversão fora), com tipo da
--    parcela e subtotais por tipo somando total_amount.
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
           i.id as installment_id,
           i."installmentNumber" as installment_number,
           i.kind as installment_kind,
           i.expense_id, ex.type as expense_type, i.gps_guide_id,
           case
             when i.id is null then 'Avulso'
             when i.expense_id is not null then 'Despesa financiada'
             when coalesce(i.is_excess, false) or coalesce(i.kind, 'honorarios') = 'excedente'
               then 'Excedente'
             when coalesce(i.kind, 'honorarios') = 'gps_reembolso' then 'Reembolso GPS'
             else 'Honorários' end as type_label,
           c.id as contract_id,
           c."processNumber" as process_number, cl.name as client_name
      from public.payments pay
      left join public.bank_accounts ba on ba.id = pay.account_id
        and ba.environment = p_environment and ba.organization_id = p_organization_id
      left join public.financial_categories fc on fc.id = pay.category_id
        and fc.environment = p_environment and fc.organization_id = p_organization_id
      left join public.installments i on i.id = pay.installment_id
        and i.environment = p_environment and i.organization_id = p_organization_id
      left join public.contract_expenses ex on ex.id = i.expense_id
        and ex.environment = p_environment and ex.organization_id = p_organization_id
      left join public.contracts c on c.id = i.contract_id
        and c.environment = p_environment and c.organization_id = p_organization_id
      left join public.clients cl on cl.id = c.client_id
        and cl.environment = p_environment and cl.organization_id = p_organization_id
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
    'totals', jsonb_build_object(
      'total_amount', (select coalesce(sum(amount), 0) from filtered),
      'subtotal_honorarios', (select coalesce(sum(amount), 0) from filtered
                               where type_label = 'Honorários'),
      'subtotal_gps', (select coalesce(sum(amount), 0) from filtered
                        where type_label = 'Reembolso GPS'),
      'subtotal_despesas', (select coalesce(sum(amount), 0) from filtered
                             where type_label = 'Despesa financiada'),
      'subtotal_excedente', (select coalesce(sum(amount), 0) from filtered
                              where type_label = 'Excedente'),
      'subtotal_avulso', (select coalesce(sum(amount), 0) from filtered
                           where type_label = 'Avulso')),
    'rows', coalesce((select jsonb_agg(row_to_json(f) order by f.payment_date, f.id)
                        from (select * from filtered order by payment_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f), '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;

-- 2) A Receber: status reais completos, fora excedente (is_excess ou
--    kind excedente) e contrato Cancelado; tipo + subtotais somando
--    total_pendente.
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
       and i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Prorrogado',
                        'Estornado', 'Estornada', 'Antecipado', 'Antecipada')
       and coalesce(i.is_excess, false) = false
       and coalesce(i.kind, 'honorarios') <> 'excedente'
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
        where amount_paid > 0 and amount_paid < amount)),
    'rows', coalesce((select jsonb_agg(row_to_json(f) order by f.due_date, f.id)
                        from (select * from filtered order by due_date, id
                               limit greatest(coalesce(p_limit, 1000), 0)
                              offset greatest(coalesce(p_offset, 0), 0)) f), '[]'::jsonb))
  into v_result;
  return v_result;
end $fn$;

-- 3) Comissões pela fonte real (commission_payments), joins escopados.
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
        and cl.environment = p_environment and cl.organization_id = p_organization_id
      left join public.indicators ind on ind.id = c.indicator_id
        and ind.environment = p_environment and ind.organization_id = p_organization_id
      left join public.products pr on pr.id = c.product_id
        and pr.environment = p_environment and pr.organization_id = p_organization_id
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

-- 4) GPS + despesas financiadas: três fontes na mesma lista.
--    source='guia'    -> contract_gps_guides (uma linha por guia)
--    source='legado'  -> contrato com gps_forecast_date e NENHUMA guia
--                        no escopo (não duplica quem já migrou p/ guias)
--    source='despesa' -> contract_expenses (todos os tipos, incl. gps)
--    Filtros paid/unpaid/financed/normal/divergence valem nas três
--    fontes (normal = não financiado; despesa é sempre financiada).
--    Totais total_* são SÓ GPS (guia+legado); despesas têm totais
--    próprios e pendente por tipo. Cancelados fora de todos os totais
--    e por último na lista.
create or replace function public.app_report_gps(
  p_environment text, p_organization_id uuid, p_filter text,
  p_limit int, p_offset int)
returns jsonb language plpgsql stable security definer
set search_path to 'public', 'extensions' as $fn$
declare v_err text; v_result jsonb;
begin
  v_err := public._app_report_scope_error(p_environment, p_organization_id);
  if v_err is not null then return jsonb_build_object('success', false, 'error', v_err); end if;
  with all_rows as (
    -- Guias de GPS
    select g.id::bigint as id, 'guia'::text as source,
           g.contract_id::bigint as contract_id,
           cl.name::text as client_name,
           nullif(btrim(coalesce(c."childbirthDate"::text, '')), '')::date as childbirth_date,
           g.due_date::date as gps_forecast_date,
           true as gps_generated,
           (g.paid_date is not null
             or g.status in ('paga_escritorio', 'paga_cliente', 'reembolsada')) as gps_paid,
           g.paid_date::date as gps_payment_date,
           coalesce(g.amount, 0)::numeric as gps_value,
           coalesce(g.paid_amount, 0)::numeric as gps_paid_value,
           c."inssProtocol"::text as inss_protocol_number,
           coalesce(g.paid_by = 'escritorio', false) as is_financed,
           g.status::text as status,
           g.status::text as guide_status,
           g.competence::text as competence,
           null::text as expense_type,
           null::text as description,
           g.paid_by::text as paid_by,
           g.installment_id::bigint as installment_id,
           coalesce(g.reimbursed_amount, 0)::numeric as reimbursed_amount,
           (case when g.paid_by = 'escritorio'
                 then greatest(coalesce(g.amount,0) - coalesce(g.reimbursed_amount,0), 0)
                 else 0 end)::numeric as pending_reimbursement
      from public.contract_gps_guides g
      join public.contracts c on c.id = g.contract_id
        and c.environment = p_environment and c.organization_id = p_organization_id
      left join public.clients cl on cl.id = c.client_id
        and cl.environment = p_environment and cl.organization_id = p_organization_id
     where g.environment = p_environment
       and g.organization_id = p_organization_id
    union all
    -- Legado: contrato com previsão de GPS e nenhuma guia no escopo
    select c.id::bigint, 'legado'::text,
           c.id::bigint,
           cl.name::text,
           nullif(btrim(coalesce(c."childbirthDate"::text, '')), '')::date,
           nullif(btrim(coalesce(c.gps_forecast_date::text, '')), '')::date,
           coalesce(c."gpsGenerated", false),
           coalesce(c."gpsPaid", false),
           nullif(btrim(coalesce(c.gps_payment_date::text, '')), '')::date,
           coalesce(c.gps_value, 0)::numeric,
           coalesce(c.gps_paid_value, 0)::numeric,
           c."inssProtocol"::text,
           coalesce(c."isFinanced", false),
           c.status::text,
           null::text,
           null::text,
           null::text,
           null::text,
           null::text,
           null::bigint,
           coalesce(c.gps_paid_value, 0)::numeric,
           (case when coalesce(c."isFinanced", false)
                 then greatest(coalesce(c.gps_value,0) - coalesce(c.gps_paid_value,0), 0)
                 else 0 end)::numeric
      from public.contracts c
      left join public.clients cl on cl.id = c.client_id
        and cl.environment = p_environment and cl.organization_id = p_organization_id
     where c.environment = p_environment
       and c.organization_id = p_organization_id
       and c.gps_forecast_date is not null
       and not exists (select 1 from public.contract_gps_guides g2
                        where g2.contract_id = c.id
                          and g2.environment = p_environment
                          and g2.organization_id = p_organization_id)
    union all
    -- Despesas financiadas (todos os tipos)
    select e.id::bigint, 'despesa'::text,
           e.contract_id::bigint,
           cl.name::text,
           nullif(btrim(coalesce(c."childbirthDate"::text, '')), '')::date,
           e.due_date::date,
           false,
           (e.status = 'reembolsada'),
           null::date,
           coalesce(e.amount, 0)::numeric,
           coalesce(e.reimbursed_amount, 0)::numeric,
           c."inssProtocol"::text,
           true,
           e.status::text,
           null::text,
           null::text,
           e.type::text,
           e.description::text,
           e.advanced_by::text,
           e.installment_id::bigint,
           coalesce(e.reimbursed_amount, 0)::numeric,
           greatest(coalesce(e.amount,0) - coalesce(e.reimbursed_amount,0), 0)::numeric
      from public.contract_expenses e
      join public.contracts c on c.id = e.contract_id
        and c.environment = p_environment and c.organization_id = p_organization_id
      left join public.clients cl on cl.id = c.client_id
        and cl.environment = p_environment and cl.organization_id = p_organization_id
     where e.environment = p_environment
       and e.organization_id = p_organization_id
  ),
  filtered as materialized (
    select * from all_rows
     where coalesce(p_filter, 'all') = 'all'
        or (p_filter = 'paid' and gps_paid)
        or (p_filter = 'unpaid' and not gps_paid)
        or (p_filter = 'financed' and is_financed)
        or (p_filter = 'normal' and not is_financed)
        or (p_filter = 'divergence' and gps_value <> gps_paid_value)
  )
  select jsonb_build_object(
    'success', true,
    'total_count', (select count(*) from filtered),
    'totals', jsonb_build_object(
      'total_pendente', (select coalesce(sum(gps_value - gps_paid_value),0) from filtered
                          where source in ('guia','legado')
                            and lower(coalesce(status,'')) not like 'cancelad%'),
      'total_pago', (select coalesce(sum(gps_paid_value),0) from filtered
                      where source in ('guia','legado')
                        and lower(coalesce(status,'')) not like 'cancelad%'),
      'total_geral', (select coalesce(sum(gps_value),0) from filtered
                       where source in ('guia','legado')
                         and lower(coalesce(status,'')) not like 'cancelad%'),
      'total_gps', (select coalesce(sum(gps_value),0) from filtered
                     where source in ('guia','legado')
                       and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesas_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                             where source = 'despesa'
                               and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesas_reembolsado', (select coalesce(sum(reimbursed_amount),0) from filtered
                                where source = 'despesa'
                                  and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesas_total', (select coalesce(sum(gps_value),0) from filtered
                          where source = 'despesa'
                            and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesa_gps_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                                where source = 'despesa' and expense_type = 'gps'
                                  and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesa_autenticacao_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                                where source = 'despesa' and expense_type = 'autenticacao'
                                  and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesa_xerox_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                                where source = 'despesa' and expense_type = 'xerox'
                                  and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesa_deslocamento_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                                where source = 'despesa' and expense_type = 'deslocamento'
                                  and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesa_combustivel_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                                where source = 'despesa' and expense_type = 'combustivel'
                                  and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesa_extrajudicial_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                                where source = 'despesa' and expense_type = 'extrajudicial'
                                  and lower(coalesce(status,'')) not like 'cancelad%'),
      'despesa_outra_pendente', (select coalesce(sum(pending_reimbursement),0) from filtered
                                where source = 'despesa' and expense_type = 'outra'
                                  and lower(coalesce(status,'')) not like 'cancelad%')),
    'rows', coalesce((select jsonb_agg(row_to_json(f)
                        order by (lower(coalesce(f.status,'')) like 'cancelad%'),
                                 f.gps_paid, f.gps_forecast_date nulls last,
                                 f.source, f.id)
                        from (select * from filtered
                               order by (lower(coalesce(status,'')) like 'cancelad%'),
                                        gps_paid, gps_forecast_date nulls last,
                                        source, id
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

-- Autoteste sem sessão falsa: só confere existência e marcadores no
-- corpo das funções recriadas. Se algo faltar, a transação inteira cai.
do $$
declare v_missing text;
begin
  select string_agg(x.item, ', ') into v_missing
    from (values
      ('app_report_recebimentos(bigint)',
        to_regprocedure('public.app_report_recebimentos(text,uuid,date,date,bigint,text,int,int)') is not null),
      ('app_report_a_receber',
        to_regprocedure('public.app_report_a_receber(text,uuid,date,date,boolean,text,text,text,int,int)') is not null),
      ('app_report_comissoes',
        to_regprocedure('public.app_report_comissoes(text,uuid,int,int)') is not null),
      ('app_report_gps',
        to_regprocedure('public.app_report_gps(text,uuid,text,int,int)') is not null),
      ('recebimentos.type_label',
        exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'app_report_recebimentos'
                   and pg_get_functiondef(p.oid) ilike '%type_label%')),
      ('a_receber.Prorrogado',
        exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'app_report_a_receber'
                   and pg_get_functiondef(p.oid) ilike '%Prorrogado%')),
      ('gps.contract_gps_guides',
        exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'app_report_gps'
                   and pg_get_functiondef(p.oid) ilike '%contract_gps_guides%')),
      ('gps.contract_expenses',
        exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'app_report_gps'
                   and pg_get_functiondef(p.oid) ilike '%contract_expenses%'))
    ) as x(item, ok)
   where not x.ok;
  if v_missing is not null then
    raise exception 'Abortado no autoteste: faltou %. Nada foi alterado.', v_missing;
  end if;
end $$;

commit;
