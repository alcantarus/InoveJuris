-- ============================================================================
-- 004 / MULTIAREA GESTAO / POSTCHECK - SOMENTE LEITURA
-- ============================================================================
-- Executar depois da migration 20261214203000_multiarea_gestao_rpcs.sql.
-- Nao le dados de clientes, sessoes, credenciais ou clients.inssPassword.
-- ============================================================================

BEGIN READ ONLY;

-- 1. Funcoes instaladas: assinatura, owner, SECURITY DEFINER e search_path.
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS configuracoes
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('_app_multiarea_context','app_multiarea_catalog_create',
                    'app_multiarea_catalog_update','app_multiarea_catalog_deactivate',
                    'app_multiarea_org_area_enable','app_multiarea_org_area_disable',
                    'app_multiarea_member_access_replace')
ORDER BY p.proname;

-- 2. ACL de execucao (esperado: anon/auth false para todas; service_role true
--    somente nas 6 APIs; contexto interno sem service_role).
SELECT p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('_app_multiarea_context','app_multiarea_catalog_create',
                    'app_multiarea_catalog_update','app_multiarea_catalog_deactivate',
                    'app_multiarea_org_area_enable','app_multiarea_org_area_disable',
                    'app_multiarea_member_access_replace')
ORDER BY p.proname;

-- 3. Nenhum grant a PUBLIC nas funcoes novas.
SELECT count(*)::int AS grants_public
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
WHERE n.nspname = 'public'
  AND p.proname IN ('_app_multiarea_context','app_multiarea_catalog_create',
                    'app_multiarea_catalog_update','app_multiarea_catalog_deactivate',
                    'app_multiarea_org_area_enable','app_multiarea_org_area_disable',
                    'app_multiarea_member_access_replace')
  AND a.grantee = 0;

-- 4. Fundacao intacta apos a 004.
SELECT
  (SELECT count(*)::int FROM public.legal_area_catalog) AS catalogo_total,
  (SELECT count(*)::int FROM public.law_areas WHERE catalog_area_id IS NOT NULL) AS areas_vinculadas,
  (SELECT count(*)::int FROM public.law_areas) AS law_areas_total,
  (SELECT count(*)::int FROM public.clients) AS clients_total,
  (SELECT count(*)::int FROM pg_trigger
     WHERE tgrelid = 'public.legal_area_catalog'::regclass
       AND tgname = 'lac_identity_immutable_trg' AND tgenabled = 'O' AND NOT tgisinternal) AS trigger_identidade;

-- 5. Nenhuma tabela nova criada pela 004 (esperado: 0).
SELECT count(*)::int AS tabelas_004
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND c.relname LIKE '%multiarea%' AND c.relname NOT IN (
    'legal_area_catalog','organization_member_area_access','organization_member_area_grants');

COMMIT;
