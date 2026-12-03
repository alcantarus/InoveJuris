-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6H (Auth sensível) — 03/12/2026
-- Somente leitura.
with expected(name) as (values
  ('L3 prod crud login_attempts select'),('L3 prod crud login_attempts insert'),('L3 prod crud login_attempts update'),('L3 prod crud login_attempts delete'),
  ('L3 prod crud trusted_devices select'),('L3 prod crud trusted_devices insert'),('L3 prod crud trusted_devices update'),('L3 prod crud trusted_devices delete'),
  ('L3 prod crud user_sessions select'),('L3 prod crud user_sessions insert'),('L3 prod crud user_sessions update'),('L3 prod crud user_sessions delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname='public' and policyname in (select name from expected)
)
select case
  when (select count(*) from found)=12
   and (select count(*) from found where permissive='RESTRICTIVE')=12
   and (select count(*) from found where coalesce(qual,'') ilike '%environment%production%' or coalesce(with_check,'') ilike '%environment%production%')=12
  then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6h_20261203) as backup_rows;
