-- VERIFY — Fase 3D Lote 2 Piloto RLS restritiva FINANCEIRO (TEST) — 02/12/2026
-- Somente leitura.

select count(*) as backup_rows
from public.backup_fase3d_lote2_piloto_rls_fin_20261202;

select tablename, policyname, permissive, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname like 'L2 test crud installments %'
   or (schemaname='public' and policyname like 'L2 test crud payments %')
order by tablename, cmd, policyname;

with expected(name) as (
  values
    ('L2 test crud installments select'),('L2 test crud installments insert'),('L2 test crud installments update'),
    ('L2 test crud payments select'),('L2 test crud payments insert'),('L2 test crud payments update')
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
     and (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%') = 6
     and (select count(*) from public.backup_fase3d_lote2_piloto_rls_fin_20261202) >= 6
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%') as escopadas_test,
  (select count(*) from public.backup_fase3d_lote2_piloto_rls_fin_20261202) as backup_rows;
