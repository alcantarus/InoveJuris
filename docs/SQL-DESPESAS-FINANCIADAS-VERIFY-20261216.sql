-- ============================================================================
-- DESPESAS FINANCIADAS — VERIFY (16/12/2026)
-- SOMENTE LEITURA: não grava, não cria, não concede nem revoga nada.
-- Rode ANTES do FORWARD (estado atual/pré-requisitos) e DEPOIS (conferir).
-- Escopo sempre environment ('production'/'test') + organization_id.
-- Nenhum dado pessoal é selecionado: só contagens e metadados.
--
-- Como ler:
--   ANTES:  tabela/RPC/triggers de despesas ausentes (false/null);
--           pré-requisitos true. Se pré-requisito vier false, o FORWARD
--           aborta nomeando o que falta — rode o pacote anterior antes.
--   DEPOIS: tabela/RPC/triggers presentes, anon sem EXECUTE, authenticated
--           com EXECUTE na RPC e só SELECT na tabela, census de
--           inconsistências zerado.
-- ============================================================================

-- 1) Pré-requisitos e objetos das despesas.
select 'pre_requisitos_e_objetos' as checagem,
       to_regprocedure('public._tenant_claim_organization_id()') is not null as claim_org,
       to_regprocedure('public._rls_environment()') is not null as claim_env,
       to_regprocedure('public.user_can(text)') is not null as user_can,
       to_regprocedure('public._app_scope_error(text,uuid,text)') is not null as scope_error,
       to_regprocedure('public._seg_contratos_gps_actor(bigint,text,uuid)') is not null as actor_seguranca,
       to_regclass('public.app_idempotency_keys') is not null as idempotencia,
       to_regclass('public.contract_gps_events') is not null as eventos_gps,
       to_regclass('public.contract_expenses') is not null as tabela_despesas,
       to_regprocedure('public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)') is not null as rpc_despesas,
       exists (select 1 from information_schema.columns c
                where c.table_schema = 'public' and c.table_name = 'installments'
                  and c.column_name = 'expense_id') as coluna_expense_id,
       exists (select 1 from pg_trigger
                where tgname = 'trg_despesa_guard_installment'
                  and not tgisinternal) as trigger_trava,
       exists (select 1 from pg_trigger
                where tgname = 'trg_despesa_sync_from_installment'
                  and not tgisinternal) as trigger_sync,
       to_regclass('public.contracts_bkp_despesas_20261216') is not null as backup_contracts,
       to_regclass('public.installments_bkp_despesas_20261216') is not null as backup_installments;

-- 2) Permissões que o FORWARD exige no catálogo.
select s.slug,
       exists (select 1 from public.permissions p where p.slug = s.slug) as presente
  from unnest(array['contracts.read','contracts.update']) as s(slug)
 order by s.slug;

-- 3) RPC: search_path fixo, SECURITY DEFINER e quem executa.
--    DEPOIS: anon_executa false, authenticated_executa true.
select 'app_lancar_despesa_financiada' as funcao,
       p.prosecdef as security_definer,
       exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c
                where c like 'search_path=%') as search_path_fixo,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa
  from pg_proc p
 where p.oid = to_regprocedure(
   'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)');

-- 4) Tabela: RLS ligada, policy de leitura escopada e grants mínimos.
--    DEPOIS: authenticated só SELECT; anon sem nada.
select 'contract_expenses' as tabela,
       c.relrowsecurity as rls_ligada,
       exists (select 1 from pg_policies pol
                where pol.schemaname = 'public'
                  and pol.tablename = 'contract_expenses'
                  and pol.cmd = 'SELECT') as policy_select,
       has_table_privilege('anon', 'public.contract_expenses', 'select') as anon_select,
       has_table_privilege('authenticated', 'public.contract_expenses', 'select') as auth_select,
       has_table_privilege('authenticated', 'public.contract_expenses', 'insert') as auth_insert,
       has_table_privilege('authenticated', 'public.contract_expenses', 'update') as auth_update,
       has_table_privilege('authenticated', 'public.contract_expenses', 'delete') as auth_delete
  from pg_class c
 where c.oid = to_regclass('public.contract_expenses');

-- 5) Census + inconsistências (DEPOIS: inconsistências zeradas). Bloco
--    seguro nos dois momentos: antes do FORWARD avisa que a tabela ainda
--    não existe, sem erro; depois imprime contagens nas mensagens.
do $$
declare r record; v_total int;
begin
  if to_regclass('public.contract_expenses') is null then
    raise notice 'despesas: tabela contract_expenses ainda ausente (estado ANTES do FORWARD).';
    return;
  end if;
  for r in
    select environment, status, count(*) as despesas,
           coalesce(sum(amount),0) as total_adiantado,
           coalesce(sum(reimbursed_amount),0) as total_reembolsado
      from public.contract_expenses
     group by environment, status
     order by environment, status
  loop
    raise notice 'despesas %/%: % despesa(s), adiantado %, reembolsado %',
      r.environment, r.status, r.despesas, r.total_adiantado, r.total_reembolsado;
  end loop;

  select
    (select count(*) from public.contract_expenses e
      where e.status <> 'cancelada' and e.installment_id is null)
    + (select count(*) from public.installments i
        where i.expense_id is not null
          and not exists (select 1 from public.contract_expenses e
                           where e.id = i.expense_id
                             and e.contract_id = i.contract_id
                             and e.environment = i.environment
                             and e.organization_id = i.organization_id))
    + (select count(*) from public.installments i
        where i.expense_id is not null
          and (coalesce(i.kind,'honorarios') <> 'gps_reembolso'
               or i.gps_guide_id is not null))
    + (select count(*) from public.contract_expenses e
        where e.status = 'reembolsada'
          and e.reimbursed_amount < e.amount - 0.005)
    + (select count(*) from public.contract_expenses e
         join public.contracts c on c.id = e.contract_id
          and c.environment = e.environment
          and c.organization_id = e.organization_id
        where e.status = 'aguardando_reembolso'
          and coalesce(c."isFinanced", false) = false)
    + (select count(*) from public.contract_expenses e
        where e.environment not in ('production','test')
           or e.organization_id is null)
    into v_total;
  raise notice 'despesas inconsistencias_total = % (esperado 0 depois do FORWARD)', v_total;
end $$;

-- 7) Idempotência das despesas (operações já lançadas, por ambiente).
select environment, count(*) as lancamentos_idempotentes
  from public.app_idempotency_keys
 where operation = 'lancar_despesa_financiada'
 group by environment
 order by environment;
