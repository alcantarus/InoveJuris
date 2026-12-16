-- =============================================================================
-- Verificacao abrangente do Motor de Documentos
-- =============================================================================
-- Rodar no banco (todas as consultas de inconsistencia devem voltar VAZIAS
-- ou com contagem zero).
--
--   psql "$DATABASE_URL" -f supabase/migrations/documentos_engine/verify.sql
--
-- O isolamento e logico: homologacao e producao vivem no mesmo banco e se
-- distinguem pela coluna environment. Por isso as consultas abaixo NAO
-- filtram ambiente: elas procuram justamente divergencia entre ambientes.
-- =============================================================================

\set ON_ERROR_STOP on
\pset pager off

-- A. Preenchimento basico ------------------------------------------------
select 'versao_sem_organizacao' as check, count(*) as total
from public.document_template_versions where organization_id is null
union all
select 'versao_sem_hash', count(*)
from public.document_template_versions where sha256 is null
union all
select 'binding_sem_organizacao', count(*)
from public.template_variable_bindings where organization_id is null;

-- B. Versao x modelo (ambiente e organizacao) ---------------------------
select v.id as versao, 'versao x modelo' as check,
       v.environment as env_versao, t.environment as env_modelo,
       v.organization_id as org_versao, t.organization_id as org_modelo
from public.document_template_versions v
join public.document_templates t on t.id = v.template_id
where v.environment is distinct from t.environment
   or v.organization_id is distinct from t.organization_id;

-- C. Versao x arquivo do Acervo -----------------------------------------
select v.id as versao, 'versao x arquivo' as check,
       v.environment as env_versao, f.environment as env_arquivo,
       v.organization_id as org_versao, f.organization_id as org_arquivo,
       f.status
from public.document_template_versions v
join public.files f on v.storage_path = 'drive://' || f.id
where v.environment is distinct from f.environment
   or v.organization_id is distinct from f.organization_id
   or f.status <> 'active';

-- D. Binding x versao ----------------------------------------------------
select b.id as binding, 'binding x versao' as check,
       b.environment as env_binding, v.environment as env_versao,
       b.organization_id as org_binding, v.organization_id as org_versao
from public.template_variable_bindings b
join public.document_template_versions v on v.id = b.version_id
where b.environment is distinct from v.environment
   or b.organization_id is distinct from v.organization_id;

-- E. Uma unica versao publicada por modelo/ambiente ----------------------
select template_id, environment, count(*) as publicadas
from public.document_template_versions
where status = 'published'
group by 1, 2
having count(*) > 1;

-- F. Modelos sem versao publicada ---------------------------------------
select t.id, t.name, t.environment
from public.document_templates t
where not exists (
  select 1 from public.document_template_versions v
  where v.template_id = t.id and v.status = 'published'
);

-- G. Mesmo arquivo do Acervo usado por versoes de ambientes diferentes --
select f.id as arquivo, count(distinct v.environment) as ambientes, count(*) as versoes
from public.files f
join public.document_template_versions v on v.storage_path = 'drive://' || f.id
group by 1
having count(distinct v.environment) > 1;

-- H. Publicada sem aprovacao registrada (informativo) -------------------
select id, template_id, version, environment, created_at
from public.document_template_versions
where status = 'published' and approved_at is null;

-- I. Legado: file_url do modelo difere da versao publicada --------------
select t.id as modelo, t.environment, t.file_url, v.storage_path as versao_publicada
from public.document_templates t
join public.document_template_versions v
  on v.template_id = t.id and v.status = 'published' and v.environment = t.environment
where t.file_url is distinct from v.storage_path;
