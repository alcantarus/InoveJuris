-- VERIFY/DESCOBERTA — Fase 3D Lote 3: tabelas com environment e cobertura RLS prod — 03/12/2026
-- Somente leitura. Executar no SQL Editor.
-- Objetivo: listar tabelas public com coluna environment e indicar se já possuem
-- policies L3 prod crud.

with env_tables as (
  select c.table_name
  from information_schema.columns c
  join information_schema.tables t
    on t.table_schema = c.table_schema and t.table_name = c.table_name
  where c.table_schema = 'public'
    and c.column_name = 'environment'
    and t.table_type = 'BASE TABLE'
),
l3_prod as (
  select tablename, count(*) as l3_prod_policies
  from pg_policies
  where schemaname = 'public'
    and policyname like 'L3 prod crud %'
  group by tablename
),
all_restrictive_prod_like as (
  select tablename, count(*) as restrictive_prod_policies
  from pg_policies
  where schemaname = 'public'
    and permissive = 'RESTRICTIVE'
    and (
      coalesce(qual,'') ilike '%environment%production%'
      or coalesce(with_check,'') ilike '%environment%production%'
    )
  group by tablename
)
select
  e.table_name,
  coalesce(l.l3_prod_policies, 0) as l3_prod_policies,
  coalesce(r.restrictive_prod_policies, 0) as restrictive_prod_scoped_policies,
  case when coalesce(l.l3_prod_policies, 0) > 0 then 'COBERTO_L3' else 'PENDENTE' end as status
from env_tables e
left join l3_prod l on l.tablename = e.table_name
left join all_restrictive_prod_like r on r.tablename = e.table_name
order by status desc, e.table_name;
