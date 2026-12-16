-- ============================================================================
-- FASE 2 LOTE 1 — FORWARD (16/12/2026)
-- Cria app_cashflow_home: KPI do Fluxo de Caixa somado no banco, sem teto
-- de 100 transações, escopado por environment+organization conferidos
-- contra a sessão (claim). Divergente ou sem sessão = erro, nada vaza.
-- Previstas: próximos 30 dias, regra única de status, fora contrato
-- Cancelado, saldo nunca negativo. Não concede acesso a ninguém além de
-- executar a função como authenticated (permissão cashflow.read conferida
-- dentro dela). Transação única: erro aborta tudo.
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
  if not exists (select 1 from public.permissions where slug = 'cashflow.read') then
    raise exception 'Abortado: slug cashflow.read ausente em permissions.'; end if;
end $$;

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
       where i.environment = p_environment
         and i.organization_id = p_organization_id
         and i.type = 'income'
         and i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado')
         and coalesce(c.status, '') <> 'Cancelado'
         and i."dueDate" >= p_hoje
         and i."dueDate" <= p_hoje + 30), 0),
    'saidas_previstas_30d', coalesce((
      select sum(greatest(0, coalesce(i.amount, 0) - coalesce(i."amountPaid", 0)))
        from public.installments i
        left join public.contracts c on c.id = i.contract_id
       where i.environment = p_environment
         and i.organization_id = p_organization_id
         and i.type = 'expense'
         and i.status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado')
         and coalesce(c.status, '') <> 'Cancelado'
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

revoke all on function public.app_cashflow_home(text, uuid, date) from public, anon;
grant execute on function public.app_cashflow_home(text, uuid, date) to authenticated;


-- Item 1.3: saldo histórico por conta e totais por categoria agregados no
-- banco, mesmo escopo conferido contra a sessão. Transferência conta dos
-- dois lados (sai da origem, entra no destino).
create or replace function public.app_cashflow_account_balances(
  p_environment text, p_organization_id uuid,
  p_start date default null, p_end date default null
) returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $function$
declare v_end date := coalesce(p_end, current_date);
begin
  if public._tenant_claim_organization_id() is null
     or p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if not public.user_can('cashflow.read') then
    return jsonb_build_object('success', false, 'error', 'Sem permissão para o fluxo de caixa.');
  end if;
  return jsonb_build_object('success', true, 'accounts', coalesce((
    select jsonb_agg(jsonb_build_object(
      'account_id', a.id,
      'previous_balance',
        coalesce(a.current_balance,0) - coalesce(m.after_change,0)
        - coalesce(m.period_income,0) + coalesce(m.period_expense,0),
      'period_income', coalesce(m.period_income,0),
      'period_expense', coalesce(m.period_expense,0),
      'final_balance', coalesce(a.current_balance,0) - coalesce(m.after_change,0))
      order by a.name)
    from public.bank_accounts a
    left join lateral (
      select
        sum(case when t.date > v_end then ch.change else 0 end) as after_change,
        sum(case when t.date <= v_end
                  and (p_start is null or t.date >= p_start)
                  and ch.change > 0 then ch.change else 0 end) as period_income,
        sum(case when t.date <= v_end
                  and (p_start is null or t.date >= p_start)
                  and ch.change < 0 then -ch.change else 0 end) as period_expense
      from public.financial_transactions t
      cross join lateral (select case
        when t.account_id = a.id and t.type = 'income' then t.amount
        when t.account_id = a.id and t.type in ('expense','transfer') then -t.amount
        when t.destination_account_id = a.id and t.type = 'transfer' then t.amount
        else 0 end as change) ch
      where t.environment = p_environment
        and t.organization_id = p_organization_id
        and (t.account_id = a.id or t.destination_account_id = a.id)
    ) m on true
    where a.environment = p_environment
      and a.organization_id = p_organization_id), '[]'::jsonb));
end;
$function$;

create or replace function public.app_cashflow_category_totals(
  p_environment text, p_organization_id uuid,
  p_start date default null, p_end date default null
) returns jsonb language plpgsql security definer
set search_path to 'public', 'extensions' as $function$
begin
  if public._tenant_claim_organization_id() is null
     or p_organization_id is distinct from public._tenant_claim_organization_id()
     or p_environment is distinct from public._rls_environment() then
    return jsonb_build_object('success', false, 'error', 'Escopo divergente da sessão.');
  end if;
  if not public.user_can('cashflow.read') then
    return jsonb_build_object('success', false, 'error', 'Sem permissão para o fluxo de caixa.');
  end if;
  return jsonb_build_object('success', true, 'categories', coalesce((
    select jsonb_agg(jsonb_build_object('category_id', category_id, 'total', total))
    from (
      select category_id, sum(amount) as total
        from public.financial_transactions
       where environment = p_environment
         and organization_id = p_organization_id
         and category_id is not null
         and (p_start is null or date >= p_start)
         and (p_end is null or date <= p_end)
       group by category_id
    ) x), '[]'::jsonb));
end;
$function$;

revoke all on function public.app_cashflow_account_balances(text, uuid, date, date) from public, anon;
grant execute on function public.app_cashflow_account_balances(text, uuid, date, date) to authenticated;
revoke all on function public.app_cashflow_category_totals(text, uuid, date, date) from public, anon;
grant execute on function public.app_cashflow_category_totals(text, uuid, date, date) to authenticated;

commit;
