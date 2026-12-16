-- ============================================================================
-- CORREÇÃO RELATÓRIOS UUID (16/12/2026)
-- app_report_recebimentos nasceu com p_account_id bigint, mas o id real de
-- conta é UUID: filtrar por conta estourava 22P02 (invalid input syntax
-- for type bigint). Recria a função com p_account_id uuid, conferindo o
-- tipo real das colunas antes e ABORTANDO se divergir do esperado.
-- Não altera dado, não concede acesso a ninguém além do já existente
-- (execute para authenticated, como no Lote 3). Transação única.
-- ============================================================================
begin;

do $$
declare
  v_pay_account text;
  v_bank_id     text;
begin
  select data_type into v_pay_account
    from information_schema.columns
   where table_schema = 'public' and table_name = 'payments'
     and column_name = 'account_id';
  select data_type into v_bank_id
    from information_schema.columns
   where table_schema = 'public' and table_name = 'bank_accounts'
     and column_name = 'id';

  if v_pay_account is distinct from 'uuid' or v_bank_id is distinct from 'uuid' then
    raise exception 'Abortado: tipo real diverge do esperado (payments.account_id=%, bank_accounts.id=%); esperado uuid nos dois. Nada foi alterado.',
      coalesce(v_pay_account, 'ausente'), coalesce(v_bank_id, 'ausente');
  end if;

  if to_regprocedure('public._app_report_scope_error(text,uuid)') is null then
    raise exception 'Abortado: helper _app_report_scope_error ausente (rode o Lote 3 antes).';
  end if;
end $$;

-- Remove a assinatura errada (bigint) e qualquer resíduo dela.
drop function if exists public.app_report_recebimentos(text, uuid, date, date, bigint, text, int, int);

create or replace function public.app_report_recebimentos(
  p_environment text, p_organization_id uuid,
  p_start date, p_end date, p_account_id uuid, p_tag text,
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

revoke all on function public.app_report_recebimentos(text, uuid, date, date, uuid, text, int, int) from public, anon;
grant execute on function public.app_report_recebimentos(text, uuid, date, date, uuid, text, int, int) to authenticated;

commit;

-- Verificação final (somente leitura): assinatura nova no ar, antiga fora,
-- e tipos dos parâmetros de get_financial_summary para conferência.
select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_report_recebimentos', 'get_financial_summary')
 order by p.proname, argumentos;
