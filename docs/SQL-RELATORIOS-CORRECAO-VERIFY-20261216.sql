-- ============================================================================
-- RELATÓRIOS — CORREÇÃO (VERIFY, somente leitura, 16/12/2026)
-- Rode ANTES e DEPOIS do FORWARD. Sem dado pessoal: só estrutura,
-- marcadores no corpo das funções e contagens por escopo.
-- A ÚLTIMA consulta é a decisiva: uma linha por item conferido
-- (funções, tabelas/colunas, slug/helper e marcadores), com presente
-- true/false. Antes do FORWARD os marcadores novos vêm false; depois,
-- tudo true.
-- ============================================================================

-- 1) Funções de relatório presentes e suas assinaturas.
select p.proname, pg_get_function_identity_arguments(p.oid) as argumentos
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('app_report_recebimentos', 'app_report_a_receber',
                     'app_report_comissoes', 'app_report_gps',
                     '_app_report_scope_error')
 order by p.proname, argumentos;

-- 2) Tabelas novas e colunas das quais as RPCs dependem.
select req.tabela, req.coluna,
       exists (select 1 from information_schema.columns c
                where c.table_schema = 'public'
                  and c.table_name = req.tabela
                  and c.column_name = req.coluna) as presente
  from (values
    ('contract_gps_guides','contract_id'),('contract_gps_guides','environment'),
    ('contract_gps_guides','organization_id'),('contract_gps_guides','competence'),
    ('contract_gps_guides','due_date'),('contract_gps_guides','amount'),
    ('contract_gps_guides','paid_amount'),('contract_gps_guides','paid_date'),
    ('contract_gps_guides','paid_by'),('contract_gps_guides','status'),
    ('contract_gps_guides','installment_id'),('contract_gps_guides','reimbursed_amount'),
    ('contract_expenses','contract_id'),('contract_expenses','environment'),
    ('contract_expenses','organization_id'),('contract_expenses','type'),
    ('contract_expenses','description'),('contract_expenses','amount'),
    ('contract_expenses','advanced_date'),('contract_expenses','due_date'),
    ('contract_expenses','advanced_by'),('contract_expenses','status'),
    ('contract_expenses','installment_id'),('contract_expenses','reimbursed_amount'),
    ('installments','kind'),('installments','expense_id'),
    ('installments','gps_guide_id'),('installments','is_excess')
  ) as req(tabela, coluna)
 order by req.tabela, req.coluna;

-- 3) Contagens das tabelas novas por environment+organization
--    (as duas bases production/test, sem dado pessoal).
select environment, organization_id, status, count(*) as guias
  from public.contract_gps_guides
 group by environment, organization_id, status
 order by environment, organization_id, status;

select environment, organization_id, type, status, count(*) as despesas
  from public.contract_expenses
 group by environment, organization_id, type, status
 order by environment, organization_id, type, status;

-- 4) Parcelas abertas por status real (confere a lista completa do
--    A Receber) e por tipo, por environment+organization.
select environment, organization_id, status,
       coalesce(kind, 'honorarios') as kind,
       (expense_id is not null) as de_despesa,
       count(*) as parcelas
  from public.installments
 where status in ('Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Prorrogado',
                  'Estornado', 'Estornada', 'Antecipado', 'Antecipada')
 group by environment, organization_id, status, coalesce(kind, 'honorarios'),
          (expense_id is not null)
 order by environment, organization_id, status, kind, de_despesa;

-- 5) Contratos legado de GPS (previsão sem nenhuma guia no escopo),
--    por environment+organization.
select c.environment, c.organization_id, count(*) as contratos_legado_gps
  from public.contracts c
 where c.gps_forecast_date is not null
   and not exists (select 1 from public.contract_gps_guides g
                    where g.contract_id = c.id
                      and g.environment = c.environment
                      and g.organization_id = c.organization_id)
 group by c.environment, c.organization_id
 order by c.environment, c.organization_id;

-- 6) DECISIVA (última): funções presentes, tabelas/colunas, slug,
--    helper, backup e marcadores no corpo de cada função.
--    Depois do FORWARD, presente = true em todas as linhas.
select item, presente, detalhe
  from (
    select 'funcao app_report_recebimentos(bigint)' as item,
           to_regprocedure('public.app_report_recebimentos(text,uuid,date,date,bigint,text,int,int)') is not null as presente,
           coalesce((select pg_get_function_identity_arguments(p.oid)
                       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname = 'app_report_recebimentos'
                      limit 1), 'ausente') as detalhe
    union all
    select 'coluna payments.account_id bigint',
           exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'payments'
                      and column_name = 'account_id' and data_type = 'bigint'),
           'p_account_id bigint na RPC de recebimentos'
    union all
    select 'coluna bank_accounts.id bigint',
           exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'bank_accounts'
                      and column_name = 'id' and data_type = 'bigint'),
           'join payments.account_id = bank_accounts.id'
    union all
    select 'funcao app_report_a_receber',
           to_regprocedure('public.app_report_a_receber(text,uuid,date,date,boolean,text,text,text,int,int)') is not null,
           coalesce((select pg_get_function_identity_arguments(p.oid)
                       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname = 'app_report_a_receber'
                      limit 1), 'ausente')
    union all
    select 'funcao app_report_comissoes',
           to_regprocedure('public.app_report_comissoes(text,uuid,int,int)') is not null,
           coalesce((select pg_get_function_identity_arguments(p.oid)
                       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname = 'app_report_comissoes'
                      limit 1), 'ausente')
    union all
    select 'funcao app_report_gps',
           to_regprocedure('public.app_report_gps(text,uuid,text,int,int)') is not null,
           coalesce((select pg_get_function_identity_arguments(p.oid)
                       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname = 'app_report_gps'
                      limit 1), 'ausente')
    union all
    select 'helper _app_report_scope_error',
           to_regprocedure('public._app_report_scope_error(text,uuid)') is not null,
           'escopo environment+organization + reports.read'
    union all
    select 'slug reports.read',
           exists (select 1 from public.permissions where slug = 'reports.read'),
           'permissions'
    union all
    select 'tabela contract_gps_guides',
           to_regclass('public.contract_gps_guides') is not null,
           'guias de GPS'
    union all
    select 'tabela contract_expenses',
           to_regclass('public.contract_expenses') is not null,
           'despesas financiadas'
    union all
    select 'colunas installments kind/expense_id/gps_guide_id/is_excess',
           (select count(*) = 4 from information_schema.columns
             where table_schema = 'public' and table_name = 'installments'
               and column_name in ('kind','expense_id','gps_guide_id','is_excess')),
           'tipo da parcela'
    union all
    select 'tabela _backup_report_functions_20261216',
           to_regclass('public._backup_report_functions_20261216') is not null,
           'backup p/ rollback (false antes do FORWARD, true depois)'
    union all
    select 'marcador recebimentos: type_label',
           exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'app_report_recebimentos'
                      and pg_get_functiondef(p.oid) ilike '%type_label%'),
           'tipo + subtotais'
    union all
    select 'marcador recebimentos: contract_expenses',
           exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'app_report_recebimentos'
                      and pg_get_functiondef(p.oid) ilike '%contract_expenses%'),
           'despesa financiada no recebimento'
    union all
    select 'marcador a_receber: Prorrogado',
           exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'app_report_a_receber'
                      and pg_get_functiondef(p.oid) ilike '%Prorrogado%'),
           'status reais completos'
    union all
    select 'marcador a_receber: type_label',
           exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'app_report_a_receber'
                      and pg_get_functiondef(p.oid) ilike '%type_label%'),
           'tipo + subtotais'
    union all
    select 'marcador gps: contract_gps_guides',
           exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'app_report_gps'
                      and pg_get_functiondef(p.oid) ilike '%contract_gps_guides%'),
           'fonte guia'
    union all
    select 'marcador gps: contract_expenses',
           exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'app_report_gps'
                      and pg_get_functiondef(p.oid) ilike '%contract_expenses%'),
           'fonte despesa'
    union all
    select 'marcador gps: despesas_pendente',
           exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'app_report_gps'
                      and pg_get_functiondef(p.oid) ilike '%despesas_pendente%'),
           'totais de despesas separados'
  ) decisiva
 order by item;
