-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6F (Catálogo/Leitura) — 03/12/2026
-- Somente leitura. 6 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda6f_20261203;

with expected(name) as (values
  ('L3 prod crud legal_contracts select'),
  ('L3 prod crud legal_contract_workflow select'),
  ('L3 prod crud permissions select'),
  ('L3 prod crud roles select'),
  ('L3 prod crud role_permissions select'),
  ('L3 prod crud user_roles select')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public' and policyname in (select name from expected)
)
select case
         when (select count(*) from found) = 6
          and (select count(*) from found where permissive = 'RESTRICTIVE') = 6
          and (select count(*) from found where coalesce(qual, '') ilike '%environment%production%') = 6
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6f_20261203) as backup_rows;
