-- VERIFY — exclusão dos 2 órfãos de templates (somente leitura)
-- 28/11/2026

begin;

select current_database() as database,
       (select count(*) from public.backup_storage_orfaos_templates_20261128) as backup_objetos,
       (select count(*) from storage.objects
         where bucket_id = 'templates'
           and split_part(name, '/', -1) in (
             '1772776048729_clients.docx',
             '1772776174546_clients1.docx'
           )) as orfaos_restantes,
       (select count(*) from storage.objects where bucket_id = 'templates') as objetos_templates,
       case when (select count(*) from public.backup_storage_orfaos_templates_20261128) = 2
                 and (select count(*) from storage.objects
                       where bucket_id = 'templates'
                         and split_part(name, '/', -1) in (
                           '1772776048729_clients.docx',
                           '1772776174546_clients1.docx'
                         )) = 0
            then 'OK' else 'CONFERIR' end as situacao;

rollback;
