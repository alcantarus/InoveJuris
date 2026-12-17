-- VERIFY somente leitura — despesa financiada em contrato quitado
-- (17/12/2026).
-- Causa do 400 vivo: P0001 "Não é possível reabrir um contrato quitado."
-- A RPC app_lancar_despesa_financiada já foi desenhada para operação avulsa:
-- insere despesa + parcela de reembolso em aberto e só então volta o
-- contrato de Quitado para Aberto, sem tocar parcela paga. Uma trava viva
-- de status em contracts (não versionada com essa mensagem) barra essa
-- transição. Banco único: a estrutura alcança production e test; a leitura
-- abaixo separa as contagens por environment e não altera nenhuma linha.
-- Última (e única) linha é a decisiva: rode o FORWARD só com
-- PRONTO_PARA_FORWARD; depois do FORWARD, o esperado é APLICADO_OK.
with
rpc as (
  select p.oid, pg_get_functiondef(p.oid) as definicao
    from pg_proc p
   where p.oid = to_regprocedure(
     'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)')
),
gatilhos as (
  select t.tgname,
         t.tgenabled,
         pg_get_triggerdef(t.oid) as gatilho_definicao,
         p.oid as funcao_oid,
         p.proname as funcao,
         pg_get_function_identity_arguments(p.oid) as argumentos,
         pg_get_functiondef(p.oid) as funcao_definicao
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    join pg_namespace n on n.oid = p.pronamespace
   where t.tgrelid = to_regclass('public.contracts')
     and not t.tgisinternal
     and n.nspname = 'public'
),
guardas as (
  select distinct on (funcao_oid)
         funcao_oid, funcao, argumentos, funcao_definicao
    from gatilhos
   where funcao = 'fn_protect_contracts_status'
      or funcao_definicao ilike '%Não é possível reabrir um contrato quitado%'
      or funcao_definicao ilike '%Nao e possivel reabrir um contrato quitado%'
      or (funcao_definicao ilike '%reabrir%'
          and funcao_definicao ilike '%quitado%')
      or funcao_definicao ilike '%alterar um contrato já quitado%'
      or funcao_definicao ilike '%despesa-contrato-quitado-20261217%'
   order by funcao_oid, tgname
),
estado as (
  select
    to_regclass('public.contracts') is not null as contratos_existe,
    to_regclass('public.contract_expenses') is not null as despesas_existe,
    to_regclass('public.installments') is not null as parcelas_existe,
    exists (select 1 from rpc) as rpc_existe,
    coalesce((select definicao ilike '%despesa-contrato-quitado-20261217%'
                   and definicao ilike '%app.despesa_financiada_reabertura%'
                from rpc), false) as rpc_corrigida,
    coalesce((select definicao ilike '%update public.contracts%'
                   and definicao ilike '%"isFinanced"%'
                   and definicao ilike '%v_expense_id%'
                   and definicao ilike '%v_installment_id%'
                from rpc), false) as rpc_ancora_conhecida,
    (select count(*) from guardas) as guardas_total,
    (select count(*) from guardas
      where funcao_definicao ilike '%despesa-contrato-quitado-20261217%')
      as guardas_corrigidas,
    to_regclass('public._backup_despesa_contrato_quitado_20261217') is not null
      as backup_existe
)
select
  case
    when contratos_existe and despesas_existe and parcelas_existe
     and rpc_existe and rpc_corrigida
     and guardas_total > 0 and guardas_corrigidas = guardas_total
      then 'APLICADO_OK'
    when contratos_existe and despesas_existe and parcelas_existe
     and rpc_existe and rpc_ancora_conhecida
     and guardas_total > 0
      then 'PRONTO_PARA_FORWARD'
    else 'NAO_PRONTO_MANDE_ESTA_LINHA'
  end as decisao,
  contratos_existe,
  despesas_existe,
  parcelas_existe,
  rpc_existe,
  rpc_corrigida,
  rpc_ancora_conhecida,
  guardas_total,
  guardas_corrigidas,
  backup_existe,
  coalesce((
    select jsonb_agg(jsonb_build_object(
             'gatilho', g.tgname,
             'habilitado', g.tgenabled,
             'funcao', g.funcao,
             'argumentos', g.argumentos,
             'corrigida', g.funcao_definicao
               ilike '%despesa-contrato-quitado-20261217%',
             'definicao', case
               when e.rpc_corrigida
                and e.guardas_total > 0
                and e.guardas_corrigidas = e.guardas_total
                 then null
               else g.funcao_definicao end
           ) order by g.tgname)
      from gatilhos g
      join guardas gd on gd.funcao_oid = g.funcao_oid
      cross join estado e
  ), '[]'::jsonb) as guardas,
  coalesce((
    select jsonb_object_agg(environment, qtd order by environment)
      from (
        select c.environment, count(*) as qtd
          from public.contracts c
         where c.environment in ('production','test')
           and c.status = 'Quitado'
         group by c.environment
      ) x
  ), '{}'::jsonb) as contratos_quitados_por_ambiente
from estado;
