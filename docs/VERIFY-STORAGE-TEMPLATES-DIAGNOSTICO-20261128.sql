-- ============================================================================
-- VERIFY — diagnóstico focado no bucket templates (somente leitura)
-- 28/11/2026
--
-- Mostra apenas nome do modelo, environment e basename do arquivo.
-- Sem URLs completas, tokens ou linhas de dado de negócio.
-- ============================================================================

begin;

-- 1. Modelos de documento: nome, ambiente e basename do path gravado.
select current_database() as database,
       'modelos' as bloco,
       name,
       coalesce(environment::text, 'sem environment') as ambiente,
       split_part(
         ltrim(
           regexp_replace(
             regexp_replace(coalesce(file_url, ''), '[?#].*$', ''),
             '^.*/storage/v1/object/(public|sign)/templates/',
             ''
           ),
           '/'
         ),
         '/',
         -1
       ) as basename,
       case when file_url ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
            then 'prefixado' else 'sem prefixo' end as situacao
  from public.document_templates
 order by name;

-- 2. Objetos do bucket templates: basename e se casa com algum modelo.
with modelos as (
  select split_part(
           ltrim(
             regexp_replace(
               regexp_replace(coalesce(file_url, ''), '[?#].*$', ''),
               '^.*/storage/v1/object/(public|sign)/templates/',
               ''
             ),
             '/'
           ),
           '/',
           -1
         ) as basename
    from public.document_templates
)
select current_database() as database,
       'objetos templates' as bloco,
       split_part(o.name, '/', -1) as basename,
       case when exists (select 1 from modelos m where m.basename = split_part(o.name, '/', -1))
            then 'com modelo' else 'sem modelo' end as situacao,
       case when o.name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
            then 'prefixado' else 'sem prefixo' end as prefixo
  from storage.objects o
 where o.bucket_id = 'templates'
 order by 3;

rollback;
