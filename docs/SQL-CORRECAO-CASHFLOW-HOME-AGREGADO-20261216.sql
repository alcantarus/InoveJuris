-- ============================================================================
-- CORREÇÃO — app_cashflow_home: "aggregate function calls cannot be nested"
-- (16/12/2026)
--
-- Causa: na série de 30 dias, sum(...) estava dentro de jsonb_agg(...) na
-- MESMA consulta. O Postgres recusa agregado dentro de agregado. A correção
-- separa em duas camadas: a subconsulta soma entradas/saídas por dia e a
-- consulta externa monta o jsonb_agg ordenado. Mesmo resultado, mesmo
-- escopo environment+organization conferido contra a sessão, mesma
-- permissão cashflow.read e mesma regra de previstas de 30 dias.
--
-- Conferidas pelo mesmo defeito:
--   app_cashflow_account_balances — sem defeito: os sum() ficam na
--     subconsulta lateral e o jsonb_agg fica na consulta externa.
--   app_cashflow_category_totals — sem defeito: o sum() fica na
--     subconsulta e o jsonb_agg fica na consulta externa.
-- Por isso só app_cashflow_home é recriada aqui.
--
-- Como rodar: cole o arquivo INTEIRO no Supabase e rode uma vez. A
-- definição anterior é guardada antes da troca (rollback no fim do
-- arquivo, comentado). Transação única: erro aborta tudo e nada muda.
-- ============================================================================
begin;

-- Guardas: sem helper, sem slug ou sem a função atual, aborta nomeando.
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
  if to_regprocedure('public.app_cashflow_home(text,uuid,date)') is null then
    raise exception 'Abortado: app_cashflow_home(text,uuid,date) ausente; rode antes o SQL da Fase 2, Lote 1.'; end if;
  if to_regprocedure('public.app_cashflow_account_balances(text,uuid,date,date)') is null then
    raise exception 'Abortado: app_cashflow_account_balances ausente; rode antes o SQL da Fase 2, Lote 1.'; end if;
  if to_regprocedure('public.app_cashflow_category_totals(text,uuid,date,date)') is null then
    raise exception 'Abortado: app_cashflow_category_totals ausente; rode antes o SQL da Fase 2, Lote 1.'; end if;
end $$;

-- Backup da definição anterior (só a primeira captura fica, para uma
-- reaplicação não sobrescrever o original com a versão já corrigida).
create table if not exists public._backup_app_cashflow_home_20261216 (
  capturado_em timestamptz not null default now(),
  definicao text not null
);
revoke all on table public._backup_app_cashflow_home_20261216
  from public, anon, authenticated;

insert into public._backup_app_cashflow_home_20261216 (definicao)
select pg_get_functiondef('public.app_cashflow_home(text,uuid,date)'::regprocedure)
 where not exists (select 1 from public._backup_app_cashflow_home_20261216);

-- Função corrigida: idêntica à do Lote 1, exceto a série de 30 dias em
-- duas camadas (soma por dia dentro, jsonb_agg fora).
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

commit;

-- ============================================================================
-- VERIFICAÇÃO (somente leitura) — roda logo após, no mesmo arquivo.
-- O editor do Supabase mostra o resultado deste último bloco.
-- Executa a lógica corrigida da série de 30 dias para cada escopo
-- (environment+organization) que existe em bank_accounts, sem depender
-- da sessão: esperado 1 linha por escopo, dias_na_serie = 30 e nenhum
-- erro de agregado aninhado. Não mostra valores por cliente, só totais
-- do escopo.
-- ============================================================================
with escopos as (
  select distinct environment::text as environment, organization_id
    from public.bank_accounts
   where organization_id is not null
),
por_dia as (
  select e.environment,
         e.organization_id,
         d.dia as dia,
         coalesce(sum(t.amount) filter (where t.type = 'income'), 0) as entradas,
         coalesce(sum(t.amount) filter (where t.type = 'expense'), 0) as saidas
    from escopos e
    cross join generate_series(current_date - 29, current_date, interval '1 day') as d(dia)
    left join public.financial_transactions t
      on t.date = d.dia::date
     and t.environment::text = e.environment
     and t.organization_id = e.organization_id
   group by e.environment, e.organization_id, d.dia
)
select environment,
       organization_id,
       count(*) as dias_na_serie,
       sum(entradas) as entradas_30d,
       sum(saidas) as saidas_30d,
       jsonb_array_length(jsonb_agg(jsonb_build_object(
         'date', dia, 'entradas', entradas, 'saidas', saidas)
         order by dia)) as pontos_no_json
  from por_dia
 group by environment, organization_id
 order by environment, organization_id;

-- ============================================================================
-- ROLLBACK (NÃO rodar agora) — restaura a definição anterior guardada.
-- Só usar se a correção precisar ser desfeita; a definição antiga tem o
-- defeito do agregado aninhado, então o caixa volta a falhar com ela.
--
-- begin;
-- do $$
-- declare v_def text;
-- begin
--   select definicao into v_def
--     from public._backup_app_cashflow_home_20261216
--    order by capturado_em
--    limit 1;
--   if v_def is null then
--     raise exception 'Sem backup de app_cashflow_home para restaurar.';
--   end if;
--   execute v_def;
-- end $$;
-- revoke all on function public.app_cashflow_home(text, uuid, date) from public, anon;
-- grant execute on function public.app_cashflow_home(text, uuid, date) to authenticated;
-- commit;
-- ============================================================================
