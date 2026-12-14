-- ============================================================================
-- 004 / MULTIAREA GESTAO / PRECHECK - SOMENTE LEITURA
-- ============================================================================
-- Executar antes da migration 20261214203000_multiarea_gestao_rpcs.sql.
-- Nao le dados de clientes, sessoes, credenciais ou clients.inssPassword.
-- ============================================================================

BEGIN READ ONLY;

SELECT current_database() AS banco, current_user AS papel,
       current_setting('server_version_num')::int AS server_version_num;

-- 1. Funcoes da 004 ainda nao existem (esperado: 0).
SELECT count(*)::int AS funcoes_004_existentes
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('_app_multiarea_context','app_multiarea_catalog_create',
                    'app_multiarea_catalog_update','app_multiarea_catalog_deactivate',
                    'app_multiarea_org_area_enable','app_multiarea_org_area_disable',
                    'app_multiarea_member_access_replace');

-- 2. Papeis necessarios existem.
SELECT rolname, rolbypassrls FROM pg_roles
WHERE rolname IN ('anon','authenticated','service_role','postgres')
ORDER BY rolname;

-- 3. Fundacao 002/003 intacta: 12 itens, 17 vinculos, trigger habilitado.
SELECT
  (SELECT count(*)::int FROM public.legal_area_catalog) AS catalogo_total,
  (SELECT count(*)::int FROM public.legal_area_catalog WHERE state = 'active') AS catalogo_ativos,
  (SELECT count(*)::int FROM public.law_areas WHERE catalog_area_id IS NOT NULL) AS areas_vinculadas,
  (SELECT count(*)::int FROM public.law_areas) AS law_areas_total,
  (SELECT count(*)::int FROM pg_trigger
     WHERE tgrelid = 'public.legal_area_catalog'::regclass
       AND tgname = 'lac_identity_immutable_trg' AND tgenabled = 'O' AND NOT tgisinternal) AS trigger_identidade;

-- 4. Codigos atuais (pos-003): trabalho e nautico existem; antigos nao.
SELECT code, name, state FROM public.legal_area_catalog
WHERE code IN ('trabalho','nautico','direito_trabalho','direito_nautico')
ORDER BY code;

-- 5. Sessao valida e exigida pelas RPCs: app_validate_session existe.
SELECT to_regprocedure('public.app_validate_session(uuid,text)') IS NOT NULL AS app_validate_session_existe,
       to_regprocedure('public.user_can_for(bigint,uuid,text)') IS NOT NULL AS user_can_for_existe;

COMMIT;
