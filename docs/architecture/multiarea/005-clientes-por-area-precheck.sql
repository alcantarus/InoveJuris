-- ============================================================================
-- 005 / CLIENTES POR AREA / PRECHECK - SOMENTE LEITURA
-- ============================================================================
-- Execute antes de supabase/migrations/20261214212000_clientes_por_area.sql.
-- Nao le dados de clientes, credenciais ou clients.inssPassword.
-- ============================================================================

BEGIN READ ONLY;

SELECT current_database() AS banco, current_user AS papel,
       current_setting('server_version_num')::int AS server_version_num;

-- 1. Funcoes da 005 ainda nao existem (esperado: 0).
SELECT count(*)::int AS funcoes_005_existentes
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('_app_client_area_field_scope','app_client_area_sections',
                    'app_client_area_definition_save','app_client_area_definition_activate',
                    'app_client_area_definition_retire','app_client_area_definition_dependencies',
                    'app_client_area_definition_delete');

-- 2. Estruturas da fundacao existem e a RPC de valores esta intacta.
SELECT c.relname, c.relrowsecurity AS rls
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND c.relname IN ('client_area_visibility','client_area_profiles','client_area_field_definitions',
                    'client_area_field_groups','client_area_field_values','client_area_credentials',
                    'client_area_field_audit')
ORDER BY c.relname;

SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'app_replace_client_area_fields';

-- 3. Permissao de gestao de campos: nao deve existir ainda (criada pela 005).
SELECT slug FROM public.permissions WHERE slug = 'clients.fields.manage';

-- 4. Fundacao atual: catalogo (contagem viva, nao fixa) e 17 areas vinculadas.
SELECT (SELECT count(*)::int FROM public.legal_area_catalog) AS catalogo,
       (SELECT count(*)::int FROM public.law_areas) AS law_areas,
       (SELECT count(*)::int FROM public.law_areas WHERE catalog_area_id IS NOT NULL) AS vinculadas,
       (SELECT count(*)::int FROM public.clients) AS clients;

-- 5. Coluna legada preservada (metadado, sem conteudo).
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'inssPassword';

COMMIT;
