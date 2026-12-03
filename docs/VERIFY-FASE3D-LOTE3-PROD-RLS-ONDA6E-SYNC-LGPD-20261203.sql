-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6E (Sync/LGPD) — 03/12/2026
-- Somente leitura. 12 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda6e_20261203;

with expected(name) as (values
  ('L3 prod crud process_sync_log select'),('L3 prod crud process_sync_log insert'),('L3 prod crud process_sync_log update'),('L3 prod crud process_sync_log delete'),
  ('L3 prod crud publication_sync_log select'),('L3 prod crud publication_sync_log insert'),('L3 prod crud publication_sync_log update'),('L3 prod crud publication_sync_log delete'),
  ('L3 prod crud lgpd_consents select'),('L3 prod crud lgpd_consents insert'),('L3 prod crud lgpd_consents update'),('L3 prod crud lgpd_consents delete')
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
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda6e_20261203) as backup_rows;
