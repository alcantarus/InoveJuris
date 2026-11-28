-- ============================================================================
-- FORWARD — Storage com path por tenant (PREPARADO, NÃO EXECUTADO)
-- 28/11/2026
--
-- Não confundir com o F6b histórico (buckets privados + 0 policies), já
-- aplicado em 18/11. Aqui o que muda é o PREFIXO do path:
--   antes: templates/0.123.png
--   depois: <organization_id>/templates/0.123.png
--
-- Banco único: a org é resolvida pelo environment da tabela de referência
-- (production/test). Nada é apagado; backup fica no banco.
-- Órfãos de marketing/client_documents -> produção (decisão do usuário).
-- Órfãos de templates -> ABORTAM, pois há modelos de test e de production.
-- ============================================================================

begin;

-- 1. Backups integrais (somente no banco, não no chat).
create table if not exists public.backup_storage_objects_tenant_20261128 as
select id, bucket_id, name, owner, created_at, updated_at, last_accessed_at, metadata
  from storage.objects;

create table if not exists public.backup_client_doc_paths_tenant_20261128 as
select id, file_url from public.client_documents;

create table if not exists public.backup_doc_template_paths_tenant_20261128 as
select id, file_url from public.document_templates;

create table if not exists public.backup_birthday_paths_tenant_20261128 as
select id, image_url from public.birthday_templates;

-- 2. Gate preservando dados.
do $guard$
declare
  v_sem_prefixo bigint;
  v_sem_referencia bigint;
  v_templates_sem_ref bigint;
  v_publicos bigint;
  v_org_producao uuid;
begin
  select count(*) into v_publicos from storage.buckets where public;
  if v_publicos <> 0 then
    raise exception 'Abortado: existem % buckets públicos. Rodar F6b histórico antes.', v_publicos;
  end if;

  select id into v_org_producao
    from public.organizations
   where coalesce(is_demo, false) = false
   limit 1;

  if v_org_producao is null then
    raise exception 'Abortado: nenhuma organização de produção encontrada para órfãos.';
  end if;

  select count(*) into v_sem_prefixo
    from storage.objects
   where name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/';

  if v_sem_prefixo = 0 then
    raise notice 'Nenhum objeto sem prefixo; nada a alterar.';
  end if;

  with referencias as (
    select 'client_documents'::text as bucket, file_url as raw from public.client_documents
    union all
    select 'templates', file_url from public.document_templates
    union all
    select 'marketing', image_url from public.birthday_templates
  ),
  paths as (
    select bucket,
           ltrim(
             regexp_replace(
               regexp_replace(coalesce(raw, ''), '[?#].*$', ''),
               '^.*/storage/v1/object/(public|sign)/' || bucket || '/',
               ''
             ),
             '/'
           ) as path
      from referencias
  )
  select count(*) into v_sem_referencia
    from storage.objects o
   where o.name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
     and not exists (
       select 1 from paths p
        where p.bucket = o.bucket_id
          and (
            p.path = o.name
            or split_part(p.path, '/', -1) = split_part(o.name, '/', -1)
          )
     );

  -- Templates com ambiente misturado não podem cair no fallback cego.
  with referencias as (
    select 'templates'::text as bucket, file_url as raw from public.document_templates
  ),
  paths as (
    select ltrim(
             regexp_replace(
               regexp_replace(coalesce(raw, ''), '[?#].*$', ''),
               '^.*/storage/v1/object/(public|sign)/templates/',
               ''
             ),
             '/'
           ) as path
      from referencias
  )
  select count(*) into v_templates_sem_ref
    from storage.objects o
   where o.bucket_id = 'templates'
     and o.name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
     and not exists (
       select 1 from paths p
        where p.path = o.name
           or split_part(p.path, '/', -1) = split_part(o.name, '/', -1)
     );

  if v_templates_sem_ref > 0 then
    raise exception
      'Abortado: % objeto(s) em templates sem referência. Confissao-de-divida é test; teste01/contrato são production. Mapear antes.',
      v_templates_sem_ref;
  end if;

  raise notice
    'Objetos sem prefixo a migrar: %; sem referência fora de templates (vão para produção): %.',
    v_sem_prefixo, v_sem_referencia;
end
$guard$;

-- 3. Cada objeto recebe a org da referência; fallback só fora de templates.
with referencias as (
  select 'client_documents'::text as bucket,
         file_url as raw,
         case when lower(coalesce(environment, '')) = 'test'
              then (select id from public.organizations where is_demo limit 1)
              else (select id from public.organizations where coalesce(is_demo, false) = false limit 1)
         end as org
    from public.client_documents
  union all
  select 'templates', file_url,
         case when lower(coalesce(environment, '')) = 'test'
              then (select id from public.organizations where is_demo limit 1)
              else (select id from public.organizations where coalesce(is_demo, false) = false limit 1)
         end
    from public.document_templates
  union all
  select 'marketing', image_url,
         case when lower(coalesce(environment, '')) = 'test'
              then (select id from public.organizations where is_demo limit 1)
              else (select id from public.organizations where coalesce(is_demo, false) = false limit 1)
         end
    from public.birthday_templates
),
paths as (
  select bucket,
         ltrim(
           regexp_replace(
             regexp_replace(coalesce(raw, ''), '[?#].*$', ''),
             '^.*/storage/v1/object/(public|sign)/' || bucket || '/',
             ''
           ),
           '/'
         ) as path,
         org
    from referencias
),
alvo as (
  select o.id,
         coalesce(
           (
             select p.org
               from paths p
              where p.bucket = o.bucket_id
                and (
                  p.path = o.name
                  or split_part(p.path, '/', -1) = split_part(o.name, '/', -1)
                )
              order by case when p.path = o.name then 0 else 1 end
              limit 1
           ),
           case when o.bucket_id <> 'templates'
                then (select id from public.organizations where coalesce(is_demo, false) = false limit 1)
                else null
           end
         ) as org
    from storage.objects o
   where o.name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
)
-- 4. Renomeia os objetos no Storage, inclusive órfãos fora de templates.
update storage.objects o
   set name = a.org::text || '/' || o.name
  from alvo a
 where o.id = a.id
   and a.org is not null;

-- 5. Atualiza as referências gravadas nas tabelas para o novo path relativo.
update public.client_documents d
   set file_url = (
         case when lower(coalesce(d.environment, '')) = 'test'
              then (select id from public.organizations where is_demo limit 1)
              else (select id from public.organizations where coalesce(is_demo, false) = false limit 1)
         end
       )::text || '/' || ltrim(
         regexp_replace(
           regexp_replace(d.file_url, '[?#].*$', ''),
           '^.*/storage/v1/object/(public|sign)/client_documents/',
           ''
         ),
         '/'
       )
 where coalesce(d.file_url, '') <> ''
   and d.file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
   and (d.file_url !~ '^https?://' or d.file_url ~ '/storage/v1/object/');

update public.document_templates d
   set file_url = (
         case when lower(coalesce(d.environment, '')) = 'test'
              then (select id from public.organizations where is_demo limit 1)
              else (select id from public.organizations where coalesce(is_demo, false) = false limit 1)
         end
       )::text || '/' || ltrim(
         regexp_replace(
           regexp_replace(d.file_url, '[?#].*$', ''),
           '^.*/storage/v1/object/(public|sign)/templates/',
           ''
         ),
         '/'
       )
 where coalesce(d.file_url, '') <> ''
   and d.file_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
   and (d.file_url !~ '^https?://' or d.file_url ~ '/storage/v1/object/');

update public.birthday_templates b
   set image_url = (
         case when lower(coalesce(b.environment, '')) = 'test'
              then (select id from public.organizations where is_demo limit 1)
              else (select id from public.organizations where coalesce(is_demo, false) = false limit 1)
         end
       )::text || '/' || ltrim(
         regexp_replace(
           regexp_replace(b.image_url, '[?#].*$', ''),
           '^.*/storage/v1/object/(public|sign)/marketing/',
           ''
         ),
         '/'
       )
 where coalesce(b.image_url, '') <> ''
   and b.image_url !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
   and (b.image_url !~ '^https?://' or b.image_url ~ '/storage/v1/object/');

select current_database() as database,
       (select count(*) from storage.objects
         where name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/') as objetos_sem_prefixo,
       (select count(*) from public.backup_storage_objects_tenant_20261128) as backup_objetos,
       (select count(*) from storage.buckets where public) as buckets_publicos;

commit;
