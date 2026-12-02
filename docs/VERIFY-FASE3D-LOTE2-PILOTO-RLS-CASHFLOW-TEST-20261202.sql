-- VERIFY — Fase 3D Lote 2 Piloto RLS restritiva CASHFLOW (TEST) — 02/12/2026
select count(*) as backup_rows from public.backup_fase3d_lote2_piloto_rls_cashflow_20261202;

select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname='public' and policyname in (
  'L2 test crud fin_tx select','L2 test crud fin_tx insert','L2 test crud fin_tx update','L2 test crud fin_tx delete',
  'L2 test crud bank_accounts select','L2 test crud bank_accounts insert','L2 test crud bank_accounts update','L2 test crud bank_accounts delete',
  'L2 test crud fin_cat select','L2 test crud fin_cat insert','L2 test crud fin_cat update','L2 test crud fin_cat delete'
)
order by tablename, cmd, policyname;

with expected(name) as (
  values
    ('L2 test crud fin_tx select'),('L2 test crud fin_tx insert'),('L2 test crud fin_tx update'),('L2 test crud fin_tx delete'),
    ('L2 test crud bank_accounts select'),('L2 test crud bank_accounts insert'),('L2 test crud bank_accounts update'),('L2 test crud bank_accounts delete'),
    ('L2 test crud fin_cat select'),('L2 test crud fin_cat insert'),('L2 test crud fin_cat update'),('L2 test crud fin_cat delete')
),
found as (
  select policyname, permissive, cmd, qual, with_check from pg_policies
  where schemaname='public' and policyname in (select name from expected)
)
select
  case when (select count(*) from found)=12
    and (select count(*) from found where permissive='RESTRICTIVE')=12
    and (select count(*) from found f join expected e on e.name=f.policyname)=12
    and (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%')=12
    then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from found where coalesce(qual,'') ilike '%environment%test%' or coalesce(with_check,'') ilike '%environment%test%') as escopadas_test,
  (select count(*) from public.backup_fase3d_lote2_piloto_rls_cashflow_20261202) as backup_rows;
