-- VERIFY somente leitura — correção do tipo 'extrajudicial' (17/12/2026).
-- Causa do 400 vivo: 23514 em contract_expenses_type_check. A tela e a RPC
-- já conhecem 'extrajudicial', mas a constraint viva ficou na lista antiga.
-- Banco único: a estrutura alcança production e test; nenhum dado é lido
-- além de contagens agregadas e nenhuma linha é alterada.
-- Última (e única) linha é a decisiva: rode o FORWARD só com
-- PRONTO_PARA_FORWARD; depois do FORWARD, o esperado é APLICADO_OK.
with
con as (
  select c.conname, c.convalidated, pg_get_constraintdef(c.oid) as definicao
    from pg_constraint c
   where c.conrelid = to_regclass('public.contract_expenses')
     and c.conname = 'contract_expenses_type_check'
     and c.contype = 'c'
),
con_tipos as (
  select coalesce(array_agg(m[1] order by m[1]), array[]::text[]) as tipos
    from con, regexp_matches(con.definicao, '''([^'']+)''', 'g') as m
),
rpc as (
  select p.oid, pg_get_functiondef(p.oid) as definicao
    from pg_proc p
   where p.oid = to_regprocedure(
     'public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid)')
),
rpc_lista as (
  select (regexp_match(
           definicao,
           '(p_type[[:space:]]+not[[:space:]]+in[[:space:]]*\(([^)]*)\))',
           'i'))[2] as trecho
    from rpc
),
rpc_tipos as (
  select coalesce(array_agg(m[1] order by m[1]), array[]::text[]) as tipos
    from rpc_lista, regexp_matches(coalesce(trecho, ''), '''([^'']+)''', 'g') as m
),
estado as (
  select
    to_regclass('public.contract_expenses') is not null as tabela_existe,
    exists (select 1 from con) as constraint_existe,
    coalesce((select convalidated from con), false) as constraint_validada,
    (select definicao from con) as constraint_definicao,
    (select tipos from con_tipos) as constraint_tipos,
    exists (select 1 from rpc) as rpc_existe,
    (select tipos from rpc_tipos) as rpc_tipos,
    to_regclass('public._backup_despesa_extrajudicial_20261217') is not null
      as backup_existe
)
select
  case
    when tabela_existe
     and constraint_existe and constraint_validada
     and constraint_tipos = array['autenticacao','combustivel','deslocamento','extrajudicial','gps','outra','xerox']::text[]
     and rpc_existe
     and rpc_tipos = array['autenticacao','combustivel','deslocamento','extrajudicial','gps','outra','xerox']::text[]
      then 'APLICADO_OK'
    when tabela_existe
     and constraint_existe and constraint_validada
     and constraint_tipos in (
       array['autenticacao','combustivel','deslocamento','gps','outra','xerox']::text[],
       array['autenticacao','combustivel','deslocamento','extrajudicial','gps','outra','xerox']::text[])
     and rpc_existe
     and rpc_tipos in (
       array['autenticacao','combustivel','deslocamento','gps','outra','xerox']::text[],
       array['autenticacao','combustivel','deslocamento','extrajudicial','gps','outra','xerox']::text[])
      then 'PRONTO_PARA_FORWARD'
    else 'NAO_PRONTO_MANDE_ESTA_LINHA'
  end as decisao,
  tabela_existe,
  constraint_existe,
  constraint_validada,
  constraint_tipos,
  constraint_definicao,
  rpc_existe,
  rpc_tipos,
  backup_existe,
  (constraint_tipos @> array['extrajudicial']::text[]) as constraint_aceita_extrajudicial,
  (rpc_tipos @> array['extrajudicial']::text[]) as rpc_aceita_extrajudicial
from estado;
