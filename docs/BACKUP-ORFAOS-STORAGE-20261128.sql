-- ============================================================================
-- BACKUP — metadados dos 2 órfãos de templates (somente leitura/DDL)
-- 28/11/2026
--
-- Não apaga nada. Não substitui o download dos arquivos pelo painel Storage.
-- ============================================================================

begin;

create table if not exists public.backup_storage_orfaos_templates_20261128 as
select *
  from storage.objects
 where bucket_id = 'templates'
   and split_part(name, '/', -1) in (
     '1772776048729_clients.docx',
     '1772776174546_clients1.docx'
   );

select current_database() as database,
       (select count(*) from public.backup_storage_orfaos_templates_20261128) as backup_objetos,
       (select count(*) from storage.objects
         where bucket_id = 'templates'
           and split_part(name, '/', -1) in (
             '1772776048729_clients.docx',
             '1772776174546_clients1.docx'
           )) as orfaos_presentes;

commit;
