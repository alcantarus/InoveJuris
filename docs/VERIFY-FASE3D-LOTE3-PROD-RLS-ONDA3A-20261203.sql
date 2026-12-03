-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 3A — 03/12/2026
-- Somente leitura.

select count(*) as backup_rows from public.backup_fase3d_lote3_prod_rls_onda3a_20261203;

select tablename, policyname, permissive, cmd
from pg_policies
where schemaname='public' and policyname like 'L3 prod crud deadlines %'
   or (schemaname='public' and policyname like 'L3 prod crud publications %')
order by tablename, cmd, policyname;

with expected(name) as (
  values
    ('L3 prod crud deadlines select'),('L3 prod crud deadlines insert'),('L3 prod crud deadlines update'),('L3 prod crud deadlines delete'),
    ('L3 prod crud publications select'),('L3 prod crud publications insert'),('L3 prod crud publications update')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname='public' and policyname in (select name from expected)
)
select
  case
    when (select count(*) from found) = 7
     and (select count(*) from found where permissive='RESTRICTIVE') = 7
     and (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%') = 7
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_onda3a_20261203) as backup_rows;
