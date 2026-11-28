-- ============================================================================
-- VERIFY — mapeamento de Storage por tenant (somente leitura)
-- 28/11/2026
--
-- Versão consolidada: UMA única linha de resposta, com contagem por bucket e
-- situacao explícita para o gate do FORWARD.
--
-- Regras:
--   - órfãos de marketing/client_documents -> produção (decisão do usuário);
--   - órfãos de templates -> BLOQUEIAM o FORWARD (ambiente misturado).
-- Sem nomes de arquivos, URLs completas ou linhas completas.
-- Banco único; production/test são rótulos de environment.
-- ============================================================================

begin;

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
objetos as (
  select bucket_id, name
    from storage.objects
   where name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
),
objetos_marcados as (
  select o.bucket_id,
         o.name,
         exists (
           select 1
             from paths p
            where p.bucket = o.bucket_id
              and (
                p.path = o.name
                or split_part(p.path, '/', -1) = split_part(o.name, '/', -1)
              )
         ) as tem_referencia
    from objetos o
),
mapa as (
  select bucket_id,
         count(*) as sem_prefixo,
         count(*) filter (where tem_referencia) as com_referencia,
         count(*) filter (where not tem_referencia) as sem_referencia
    from objetos_marcados
   group by bucket_id
)
select jsonb_pretty(jsonb_build_object(
  'ambiente_declarado', 'production + test (banco unico)',
  'verificado_em', now(),

  'resumo', jsonb_build_object(
    'objetos_sem_prefixo', (select count(*) from objetos),
    'templates_sem_referencia', coalesce(
      (select sem_referencia from mapa where bucket_id = 'templates'), 0
    ),
    'outros_sem_referencia', coalesce(
      (select sum(sem_referencia) from mapa where bucket_id <> 'templates'), 0
    ),
    'buckets_publicos', (select count(*) from storage.buckets where public)
  ),

  'por_bucket', coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'bucket', bucket_id,
               'sem_prefixo', sem_prefixo,
               'com_referencia', com_referencia,
               'sem_referencia', sem_referencia
             )
             order by bucket_id
           )
      from mapa
  ), '[]'::jsonb),

  'situacao_forward', case
    when coalesce((select sem_referencia from mapa where bucket_id = 'templates'), 0) = 0
     and (select count(*) from storage.buckets where public) = 0
    then 'OK PARA FORWARD'
    else 'BLOQUEADO'
  end,

  'proxima_acao', case
    when coalesce((select sem_referencia from mapa where bucket_id = 'templates'), 0) = 0
     and (select count(*) from storage.buckets where public) = 0
    then 'Publicar codigo de Storage e rodar FORWARD-STORAGE-TENANT-PREFIXO'
    else 'Mapear objetos de templates antes de seguir'
  end
)) as resposta;

rollback;
