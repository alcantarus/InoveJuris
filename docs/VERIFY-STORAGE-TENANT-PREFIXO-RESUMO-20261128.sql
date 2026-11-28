-- ============================================================================
-- VERIFY — resumo pós-migração do Storage por tenant (somente leitura)
-- 28/11/2026
--
-- UMA única tabela de resultado. Banco único; production/test são rótulos de
-- environment. Sem nomes de arquivos, URLs completas ou linhas completas.
-- ============================================================================

begin;

select current_database() as database,
       'objetos' as bloco,
       (select count(*) from storage.objects) as total,
       (select count(*) from storage.objects
         where name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
       ) as divergente,
       case when (select count(*) from storage.objects
                   where name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
                 ) = 0
            then 'OK' else 'CONFERIR' end as situacao

union all

select current_database(), 'client_documents',
       (select count(*) from public.client_documents where file_url is not null),
       (select count(*) from public.client_documents
         where file_url is not null
           and file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
           and (file_url !~ '^https?://' or file_url ~ '/storage/v1/object/')
       ),
       case when not exists (
         select 1 from public.client_documents
          where file_url is not null
            and file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
            and (file_url !~ '^https?://' or file_url ~ '/storage/v1/object/')
       ) then 'OK' else 'CONFERIR' end

union all

select current_database(), 'document_templates',
       (select count(*) from public.document_templates),
       (select count(*) from public.document_templates
         where file_url is not null
           and file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
           and (file_url !~ '^https?://' or file_url ~ '/storage/v1/object/')
       ),
       case when not exists (
         select 1 from public.document_templates
          where file_url is not null
            and file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
            and (file_url !~ '^https?://' or file_url ~ '/storage/v1/object/')
       ) then 'OK' else 'CONFERIR' end

union all

select current_database(), 'birthday_templates',
       (select count(*) from public.birthday_templates where image_url is not null),
       (select count(*) from public.birthday_templates
         where image_url is not null
           and image_url !~ '^https?://'
           and image_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
       ),
       case when not exists (
         select 1 from public.birthday_templates
          where image_url is not null
            and image_url !~ '^https?://'
            and image_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
       ) then 'OK' else 'CONFERIR' end

union all

select current_database(), 'buckets',
       (select count(*) from storage.buckets),
       (select count(*) from storage.buckets where public),
       case when (select count(*) from storage.buckets where public) = 0
            then 'OK' else 'FALHA' end

order by 2;

rollback;
