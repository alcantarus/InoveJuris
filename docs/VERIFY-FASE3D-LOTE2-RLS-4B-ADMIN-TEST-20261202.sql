-- VERIFY — Fase 3D Lote 2 RLS 4B (Administração/TEST) — 02/12/2026
-- Cobertura: users (4), system_settings (4), audit_logs (2) = 10 policies.
-- organizations ficou fora do 4B (catálogo global, sem coluna environment).
select count(*) as backup_rows
from public.backup_fase3d_lote2_rls_4b_test_20261202;

select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname in (
    'L2 test crud users select','L2 test crud users insert',
    'L2 test crud users update','L2 test crud users delete',
    'L2 test crud system_settings select','L2 test crud system_settings insert',
    'L2 test crud system_settings update','L2 test crud system_settings delete',
    'L2 test crud audit_logs select','L2 test crud audit_logs delete'
  )
order by tablename, cmd;

with expected(name) as (values
  ('L2 test crud users select'),('L2 test crud users insert'),
  ('L2 test crud users update'),('L2 test crud users delete'),
  ('L2 test crud system_settings select'),('L2 test crud system_settings insert'),
  ('L2 test crud system_settings update'),('L2 test crud system_settings delete'),
  ('L2 test crud audit_logs select'),('L2 test crud audit_logs delete')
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
               where coalesce(qual, '') ilike '%environment%test%'
                  or coalesce(with_check, '') ilike '%environment%test%') = 10
         then 'OK'
         else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from found
        where coalesce(qual, '') ilike '%environment%test%'
           or coalesce(with_check, '') ilike '%environment%test%') as escopadas_test,
       (select count(*) from public.backup_fase3d_lote2_rls_4b_test_20261202) as backup_rows;
