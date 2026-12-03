-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 4B (Admin) — 03/12/2026
-- Somente leitura. 10 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda4b_admin_20261203;

select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname in (
    'L3 prod crud users select','L3 prod crud users insert',
    'L3 prod crud users update','L3 prod crud users delete',
    'L3 prod crud system_settings select','L3 prod crud system_settings insert',
    'L3 prod crud system_settings update','L3 prod crud system_settings delete',
    'L3 prod crud audit_logs select','L3 prod crud audit_logs delete'
  )
order by tablename, cmd;

with expected(name) as (values
  ('L3 prod crud users select'),('L3 prod crud users insert'),
  ('L3 prod crud users update'),('L3 prod crud users delete'),
  ('L3 prod crud system_settings select'),('L3 prod crud system_settings insert'),
  ('L3 prod crud system_settings update'),('L3 prod crud system_settings delete'),
  ('L3 prod crud audit_logs select'),('L3 prod crud audit_logs delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public'
    and policyname in (select name from expected)
)
select case
         when (select count(*) from found) = 10
          and (select count(*) from found where permissive = 'RESTRICTIVE') = 10
          and (select count(*) from found
               where coalesce(qual, '') ilike '%environment%production%'
                  or coalesce(with_check, '') ilike '%environment%production%') = 10
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda4b_admin_20261203) as backup_rows;
