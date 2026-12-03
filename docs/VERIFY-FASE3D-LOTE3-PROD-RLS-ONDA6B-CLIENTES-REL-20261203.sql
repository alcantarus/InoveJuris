-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6B (Clientes relacionados) — 03/12/2026
-- Somente leitura. 12 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda6b_20261203;

with expected(name) as (values
  ('L3 prod crud client_tags select'),('L3 prod crud client_tags insert'),('L3 prod crud client_tags update'),('L3 prod crud client_tags delete'),
  ('L3 prod crud client_interactions select'),('L3 prod crud client_interactions insert'),('L3 prod crud client_interactions update'),('L3 prod crud client_interactions delete'),
  ('L3 prod crud client_relationships select'),('L3 prod crud client_relationships insert'),('L3 prod crud client_relationships update'),('L3 prod crud client_relationships delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public' and policyname in (select name from expected)
)
select case
         when (select count(*) from found) = 12
          and (select count(*) from found where permissive = 'RESTRICTIVE') = 12
          and (select count(*) from found
               where coalesce(qual, '') ilike '%environment%production%'
                  or coalesce(with_check, '') ilike '%environment%production%') = 12
         then 'OK' else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6b_20261203) as backup_rows;
