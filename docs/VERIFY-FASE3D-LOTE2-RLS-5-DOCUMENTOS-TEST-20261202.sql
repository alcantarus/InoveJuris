-- VERIFY — Fase 3D Lote 2 RLS Onda 5 (Documentos/TEST) — 02/12/2026
-- Cobertura: document_templates (4), template_variables (4),
--            client_documents (4) = 12 policies.
select count(*) as backup_rows
from public.backup_fase3d_lote2_rls_5_documentos_test_20261202;

-- Diagnóstico: policies legadas do endurecimento (p8) em client_documents.
-- Se existirem, são RESTRICTIVE e ficam ANDadas com as novas; a leitura abaixo
-- mostra se exigem o legado p8 (que hoje aponta para documents.read).
select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename = 'client_documents'
  and policyname like 'D demo documentos %'
order by cmd;

select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname in (
    'L2 test crud document_templates select','L2 test crud document_templates insert',
    'L2 test crud document_templates update','L2 test crud document_templates delete',
    'L2 test crud template_variables select','L2 test crud template_variables insert',
    'L2 test crud template_variables update','L2 test crud template_variables delete',
    'L2 test crud client_documents select','L2 test crud client_documents insert',
    'L2 test crud client_documents update','L2 test crud client_documents delete'
  )
order by tablename, cmd;

with expected(name) as (values
  ('L2 test crud document_templates select'),('L2 test crud document_templates insert'),
  ('L2 test crud document_templates update'),('L2 test crud document_templates delete'),
  ('L2 test crud template_variables select'),('L2 test crud template_variables insert'),
  ('L2 test crud template_variables update'),('L2 test crud template_variables delete'),
  ('L2 test crud client_documents select'),('L2 test crud client_documents insert'),
  ('L2 test crud client_documents update'),('L2 test crud client_documents delete')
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
               where coalesce(qual, '') ilike '%environment%test%'
                  or coalesce(with_check, '') ilike '%environment%test%') = 12
         then 'OK'
         else 'INVESTIGAR'
       end as situacao,
       (select count(*) from found) as policies_encontradas,
       (select count(*) from found where permissive = 'RESTRICTIVE') as restritivas,
       (select count(*) from found
        where coalesce(qual, '') ilike '%environment%test%'
           or coalesce(with_check, '') ilike '%environment%test%') as escopadas_test,
       (select count(*) from public.backup_fase3d_lote2_rls_5_documentos_test_20261202) as backup_rows;
