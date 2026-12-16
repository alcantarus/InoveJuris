-- ============================================================================
-- CORREÇÃO SALDOS DAS CONTAS — 16/12/2026
-- Causa: a tela nova de Contas passou a mostrar, como saldo atual, o
-- recálculo initial_balance + transações até hoje da função
-- app_cashflow_account_balances. O saldo verdadeiro do sistema é o
-- gravado (bank_accounts.current_balance, mantido pelo trigger
-- trigger_update_balance) — mesma fonte da tela principal do Fluxo de
-- Caixa e do app_cashflow_home. Recalcular diverge: agendada futura já
-- entra no trigger mas ficava fora do recálculo (date <= hoje),
-- reclassificação/edição antiga pode não ter migrado saldo e
-- initial_balance nem sempre é a abertura real.
-- Correção: saldo atual volta a ser o gravado (código); esta função,
-- usada só no período filtrado, passa a ancorar no saldo gravado:
--   saldo final do período = current_balance - mudanças após p_end
--   saldo anterior = final - entradas do período + saídas do período
-- Nenhuma transação e nenhum saldo gravado são alterados aqui.
-- Rode o arquivo inteiro uma vez; o editor mostra a verificação final.
-- ============================================================================

begin;

do $$
declare
  v_faltando text;
begin
  select string_agg(tabela || '.' || coluna, ', ')
    into v_faltando
    from (values
      ('bank_accounts', 'current_balance'),
      ('bank_accounts', 'initial_balance'),
      ('bank_accounts', 'environment'),
      ('bank_accounts', 'organization_id'),
      ('financial_transactions', 'account_id'),
      ('financial_transactions', 'destination_account_id'),
      ('financial_transactions', 'type'),
      ('financial_transactions', 'amount'),
      ('financial_transactions', 'date'),
      ('financial_transactions', 'environment'),
      ('financial_transactions', 'organization_id')
    ) as esperado(tabela, coluna)
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = esperado.tabela
        and c.column_name = esperado.coluna);
  if v_faltando is not null then
    raise exception 'Abortado: colunas ausentes: %. Nada foi alterado.', v_faltando;
  end if;
  if to_regprocedure('public._tenant_claim_organization_id()') is null
     or to_regprocedure('public._rls_environment()') is null
     or to_regprocedure('public.user_can(text)') is null then
    raise exception 'Abortado: helper de sessão/permissão ausente. Nada foi alterado.';
  end if;
end $$;

-- Backup da definição anterior (só a primeira captura fica).
create table if not exists public._backup_app_cashflow_account_balances_20261216 (
  capturado_em timestamptz not null default now(),
  definicao text
);
insert into public._backup_app_cashflow_account_balances_20261216 (definicao)
select pg_get_functiondef(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname = 'app_cashflow_account_balances'
   and not exists (select 1 from public._backup_app_cashflow_account_balances_20261216);
revoke all on table public._backup_app_cashflow_account_balances_20261216 from public, anon, authenticated;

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

revoke all on function public.app_cashflow_account_balances(text, uuid, date, date) from public, anon;
grant execute on function public.app_cashflow_account_balances(text, uuid, date, date) to authenticated;

commit;

-- ============================================================================
-- VERIFICAÇÃO final (somente leitura): por ambiente+organização+conta,
-- saldo gravado × recálculo antigo (initial + transações até hoje) e a
-- parte explicada por agendadas futuras. Divergência restante é histórico
-- que o trigger não migrou (reclassificação/edição) ou initial_balance
-- que não é abertura — NÃO corrigir saldo gravado sem decisão de Al.
-- ============================================================================
select a.environment::text as environment,
       a.organization_id,
       a.id as conta_id,
       a.name as conta,
       coalesce(a.current_balance, 0) as saldo_gravado,
       coalesce(a.initial_balance, 0) + coalesce(m.ate_hoje, 0) as recalculo_antigo,
       coalesce(a.current_balance, 0)
         - (coalesce(a.initial_balance, 0) + coalesce(m.ate_hoje, 0)) as divergencia,
       coalesce(m.futuras, 0) as agendadas_futuras_no_gravado
  from public.bank_accounts a
  left join lateral (
    select
      sum(case when t.date <= current_date then ch.change else 0 end) as ate_hoje,
      sum(case when t.date > current_date then ch.change else 0 end) as futuras
    from public.financial_transactions t
    cross join lateral (select case
      when t.account_id = a.id and t.type = 'income' then t.amount
      when t.account_id = a.id and t.type in ('expense','transfer') then -t.amount
      when t.destination_account_id = a.id and t.type = 'transfer' then t.amount
      else 0 end as change) ch
    where t.environment = a.environment
      and t.organization_id = a.organization_id
      and (t.account_id = a.id or t.destination_account_id = a.id)
  ) m on true
 order by a.environment, a.organization_id, a.name;

-- Rollback (não rodar agora): recriar a função a partir da definição
-- guardada em _backup_app_cashflow_account_balances_20261216.
