-- VERIFY — órfãos de templates após exclusão pela Storage API
-- 28/11/2026 — somente leitura, sem dependência de backup
--
-- Decisão do usuário: sem download e sem backup. Verifica apenas que os
-- dois objetos autorizados não existem mais no Storage.

begin;

select current_database() as database,
       (select count(*) from storage.objects
         where bucket_id = 'templates'
           and split_part(name, '/', -1) in (
             '1772776048729_clients.docx',
             '1772776174546_clients1.docx'
           )) as orfaos_restantes,
       (select count(*) from storage.objects where bucket_id = 'templates') as objetos_templates,
       case when (select count(*) from storage.objects
                   where bucket_id = 'templates'
                     and split_part(name, '/', -1) in (
                       '1772776048729_clients.docx',
                       '1772776174546_clients1.docx'
                     )) = 0
            then 'OK' else 'CONFERIR' end as situacao;

rollback;
