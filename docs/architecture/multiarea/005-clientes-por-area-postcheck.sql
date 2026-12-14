-- ============================================================================
-- 005 / CLIENTES POR AREA / POSTCHECK - SOMENTE LEITURA
-- ============================================================================
-- Execute depois de supabase/migrations/20261214212000_clientes_por_area.sql.
-- Nao le dados de clientes, credenciais ou clients.inssPassword.
-- ============================================================================

BEGIN READ ONLY;

-- 1. Funcoes: owner, SECURITY DEFINER, search_path e ACL de execucao.
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS configuracoes,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('_app_client_area_field_scope','app_client_area_sections',
                    'app_client_area_definition_save','app_client_area_definition_activate',
                    'app_client_area_definition_retire','app_client_area_definition_dependencies',
                    'app_client_area_definition_delete')
ORDER BY p.proname;

-- 2. Nenhum grant a PUBLIC nas funcoes novas.
SELECT count(*)::int AS grants_public
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
WHERE n.nspname = 'public'
  AND p.proname IN ('_app_client_area_field_scope','app_client_area_sections',
                    'app_client_area_definition_save','app_client_area_definition_activate',
                    'app_client_area_definition_retire','app_client_area_definition_dependencies',
                    'app_client_area_definition_delete')
  AND a.grantee = 0;

-- 3. Permissao criada (nao concedida automaticamente a papel algum).
SELECT slug, description FROM public.permissions WHERE slug = 'clients.fields.manage';
SELECT count(*)::int AS concessoes_da_permissao
FROM public.role_permissions rp
JOIN public.permissions p ON p.id = rp.permission_id
WHERE p.slug = 'clients.fields.manage';

-- 4. Fundacao e dados intactos.
SELECT (SELECT count(*)::int FROM public.legal_area_catalog) AS catalogo,
       (SELECT count(*)::int FROM public.law_areas) AS law_areas,
       (SELECT count(*)::int FROM public.law_areas WHERE catalog_area_id IS NOT NULL) AS vinculadas,
       (SELECT count(*)::int FROM public.clients) AS clients,
       (SELECT count(*)::int FROM public.client_area_field_definitions) AS definicoes,
       (SELECT count(*)::int FROM public.client_area_field_values) AS valores,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
               AND table_name='clients' AND column_name='inssPassword') AS inss_password_preservado;

-- 5. Nenhuma tabela nova criada pela 005.
SELECT count(*)::int AS tabelas_novas_005
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND c.relname LIKE '%clientes_por_area%';

COMMIT;
