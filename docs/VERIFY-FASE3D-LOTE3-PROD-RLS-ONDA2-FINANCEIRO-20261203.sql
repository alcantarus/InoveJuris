-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 2 Financeiro — 03/12/2026
-- Somente leitura.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda2_fin_20261203;

select tablename, policyname, permissive, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and (
    policyname like 'L3 prod crud installments %'
    or policyname like 'L3 prod crud payments %'
  )
order by tablename, cmd, policyname;

with expected(name) as (
  values
    ('L3 prod crud installments select'),('L3 prod crud installments insert'),('L3 prod crud installments update'),
    ('L3 prod crud payments select'),('L3 prod crud payments insert'),('L3 prod crud payments update')
),
found as (
  select policyname, permissive, cmd, qual, with_check
  from pg_policies
  where schemaname='public' and policyname in (select name from expected)
)
select
  case
    when (select count(*) from found) = 6
     and (select count(*) from found where permissive='RESTRICTIVE') = 6
     and (select count(*) from found f join expected e on e.name=f.policyname) = 6
     and (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%') = 6
     and (select count(*) from public.backup_fase3d_lote3_prod_rls_onda2_fin_20261203) >= 6
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%') as escopadas_prod,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_onda2_fin_20261203) as backup_rows;
