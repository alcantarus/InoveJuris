-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6D (Histórico/Marketing) — 03/12/2026
-- Somente leitura. 16 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda6d_20261203;

with expected(name) as (values
  ('L3 prod crud process_deadline_history select'),('L3 prod crud process_deadline_history insert'),('L3 prod crud process_deadline_history update'),('L3 prod crud process_deadline_history delete'),
  ('L3 prod crud birthday_templates select'),('L3 prod crud birthday_templates insert'),('L3 prod crud birthday_templates update'),('L3 prod crud birthday_templates delete'),
  ('L3 prod crud birthday_messages select'),('L3 prod crud birthday_messages insert'),('L3 prod crud birthday_messages update'),('L3 prod crud birthday_messages delete'),
  ('L3 prod crud marketing_logs select'),('L3 prod crud marketing_logs insert'),('L3 prod crud marketing_logs update'),('L3 prod crud marketing_logs delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public' and policyname in (select name from expected)
)
select case
         when (select count(*) from found) = 16
          and (select count(*) from found where permissive = 'RESTRICTIVE') = 16
          and (select count(*) from found
               where coalesce(qual, '') ilike '%environment%production%'
                  or coalesce(with_check, '') ilike '%environment%production%') = 16
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6d_20261203) as backup_rows;
