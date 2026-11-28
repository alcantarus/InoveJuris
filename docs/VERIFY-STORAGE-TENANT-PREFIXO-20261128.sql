-- VERIFY — Storage com path por tenant (somente leitura)
-- 28/11/2026

begin;

select current_database() as database,
       'objetos' as bloco,
       (select count(*) from storage.objects) as total,
       (select count(*) from storage.objects
         where name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/') as sem_prefixo,
       case when (select count(*) from storage.objects
                   where name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/') = 0
            then 'OK' else 'CONFERIR' end as situacao

union all

select current_database(), 'client_documents',
       (select count(*) from public.client_documents where file_url is not null),
       (select count(*) from public.client_documents
         where file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'),
       case when (select count(*) from public.client_documents
                   where file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/') = 0
            then 'OK' else 'CONFERIR' end

union all

select current_database(), 'document_templates',
       (select count(*) from public.document_templates),
       (select count(*) from public.document_templates
         where file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'),
       case when (select count(*) from public.document_templates
                   where file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/') = 0
            then 'OK' else 'CONFERIR' end

union all

select current_database(), 'birthday_templates',
       (select count(*) from public.birthday_templates where image_url is not null),
       (select count(*) from public.birthday_templates
         where image_url is not null
           and image_url !~ '^https?://'
           and image_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'),
       case when (select count(*) from public.birthday_templates
                   where image_url is not null
                     and image_url !~ '^https?://'
                     and image_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/') = 0
            then 'OK' else 'CONFERIR' end

union all

select current_database(), 'buckets',
       (select count(*) from storage.buckets),
       (select count(*) from storage.buckets where public),
       case when (select count(*) from storage.buckets where public) = 0
            then 'OK' else 'FALHA' end

order by 2;

select current_database() as database,
       (select count(*) from public.backup_storage_objects_tenant_20261128) as backup_objetos,
       (select count(*) from public.backup_client_doc_paths_tenant_20261128) as backup_client_docs,
       (select count(*) from public.backup_doc_template_paths_tenant_20261128) as backup_templates,
       (select count(*) from public.backup_birthday_paths_tenant_20261128) as backup_marketing;

rollback;
