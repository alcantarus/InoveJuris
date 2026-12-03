-- VERIFY — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 5 (Documentos) — 03/12/2026
-- Somente leitura. 12 policies esperadas.

select count(*) as backup_rows
from public.backup_fase3d_lote3_prod_rls_onda5_documentos_20261203;

select tablename, policyname, permissive, cmd
from pg_policies
where schemaname = 'public'
  and policyname in (
    'L3 prod crud document_templates select','L3 prod crud document_templates insert',
    'L3 prod crud document_templates update','L3 prod crud document_templates delete',
    'L3 prod crud template_variables select','L3 prod crud template_variables insert',
    'L3 prod crud template_variables update','L3 prod crud template_variables delete',
    'L3 prod crud client_documents select','L3 prod crud client_documents insert',
    'L3 prod crud client_documents update','L3 prod crud client_documents delete'
  )
order by tablename, cmd, policyname;

with expected(name) as (values
  ('L3 prod crud document_templates select'),('L3 prod crud document_templates insert'),
  ('L3 prod crud document_templates update'),('L3 prod crud document_templates delete'),
  ('L3 prod crud template_variables select'),('L3 prod crud template_variables insert'),
  ('L3 prod crud template_variables update'),('L3 prod crud template_variables delete'),
  ('L3 prod crud client_documents select'),('L3 prod crud client_documents insert'),
  ('L3 prod crud client_documents update'),('L3 prod crud client_documents delete')
),
found as (
  select policyname, permissive, qual, with_check
  from pg_policies
  where schemaname = 'public'
    and policyname in (select name from expected)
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
       (select count(*) from public.backup_fase3d_lote3_prod_rls_onda5_documentos_20261203) as backup_rows;
