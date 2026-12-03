-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 4A — 03/12/2026
-- Somente leitura.

select count(*) as backup_rows from public.backup_fase3d_lote3_prod_rls_onda4a_20261203;

select tablename, policyname, permissive, cmd
from pg_policies
where schemaname='public' and policyname like 'L3 prod crud %'
  and tablename in ('leads','products','product_diseases','law_areas','diseases','indicators','indicator_tokens')
order by tablename, cmd, policyname;

with expected(name) as (values
  ('L3 prod crud leads select'),('L3 prod crud leads insert'),('L3 prod crud leads update'),
  ('L3 prod crud products select'),('L3 prod crud products insert'),('L3 prod crud products update'),('L3 prod crud products delete'),
  ('L3 prod crud product_diseases select'),('L3 prod crud product_diseases insert'),('L3 prod crud product_diseases update'),
  ('L3 prod crud law_areas select'),('L3 prod crud law_areas insert'),('L3 prod crud law_areas update'),
  ('L3 prod crud diseases select'),('L3 prod crud diseases insert'),('L3 prod crud diseases update'),('L3 prod crud diseases delete'),
  ('L3 prod crud indicators select'),('L3 prod crud indicators insert'),('L3 prod crud indicators update'),('L3 prod crud indicators delete'),
  ('L3 prod crud indicator_tokens insert'),('L3 prod crud indicator_tokens update')
), found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname='public' and policyname in (select name from expected)
)
select case
  when (select count(*) from found)=23
   and (select count(*) from found where permissive='RESTRICTIVE')=23
   and (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%')=23
  then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_onda4a_20261203) as backup_rows;
