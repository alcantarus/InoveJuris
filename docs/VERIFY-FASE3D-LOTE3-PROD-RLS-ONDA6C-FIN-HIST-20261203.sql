-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6C (Financeiro histórico/comissões) — 03/12/2026
-- Somente leitura. 8 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda6c_20261203;

select tablename, policyname, permissive, cmd
from pg_policies
where schemaname = 'public'
  and policyname in (
    'L3 prod crud commission_payments select','L3 prod crud commission_payments insert','L3 prod crud commission_payments update','L3 prod crud commission_payments delete',
    'L3 prod crud installment_history select','L3 prod crud installment_history insert','L3 prod crud installment_history update','L3 prod crud installment_history delete'
  )
order by tablename, cmd, policyname;

with expected(name) as (values
  ('L3 prod crud commission_payments select'),('L3 prod crud commission_payments insert'),('L3 prod crud commission_payments update'),('L3 prod crud commission_payments delete'),
  ('L3 prod crud installment_history select'),('L3 prod crud installment_history insert'),('L3 prod crud installment_history update'),('L3 prod crud installment_history delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public' and policyname in (select name from expected)
)
select case
         when (select count(*) from found) = 8
          and (select count(*) from found where permissive = 'RESTRICTIVE') = 8
          and (select count(*) from found
               where coalesce(qual, '') ilike '%environment%production%'
                  or coalesce(with_check, '') ilike '%environment%production%') = 8
          and exists (select 1 from found where policyname='L3 prod crud commission_payments select' and coalesce(qual,'') ilike '%_rls_portal_indicator_id%')
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6c_20261203) as backup_rows;
