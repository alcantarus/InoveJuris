-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 3 Cashflow — 03/12/2026
-- Somente leitura.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda3_cashflow_20261203;

select tablename, policyname, permissive, cmd
from pg_policies
where schemaname = 'public'
  and policyname like 'L3 prod crud fin_%'
   or (schemaname='public' and policyname like 'L3 prod crud bank_accounts %')
order by tablename, cmd, policyname;

with expected(name) as (
  values
    ('L3 prod crud fin_tx select'),('L3 prod crud fin_tx insert'),('L3 prod crud fin_tx update'),('L3 prod crud fin_tx delete'),
    ('L3 prod crud bank_accounts select'),('L3 prod crud bank_accounts insert'),('L3 prod crud bank_accounts update'),('L3 prod crud bank_accounts delete'),
    ('L3 prod crud fin_cat select'),('L3 prod crud fin_cat insert'),('L3 prod crud fin_cat update'),('L3 prod crud fin_cat delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname='public' and policyname in (select name from expected)
)
select
  case
    when (select count(*) from found) = 12
     and (select count(*) from found where permissive='RESTRICTIVE') = 12
     and (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%') = 12
    then 'OK' else 'INVESTIGAR'
  end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_onda3_cashflow_20261203) as backup_rows;
