-- ============================================================================
-- FUNDACAO MULTIAREA - POSTCHECK ESTRUTURAL (HISTORICO; SOMENTE LEITURA)
-- ============================================================================
-- Executado em 14/12/2026 APOS a migration 002 e ANTES do seed. Algumas
-- checagens esperam catalogo vazio e 17 areas sem vinculo: NAO passam hoje.
-- Para o estado atual use 003-catalogo-codigos-verificacao-atual.sql ou
-- scripts/multiarea/checar-drift-multiarea.cjs.
-- ============================================================================
-- ============================================================================
-- 002 / FUNDACAO MULTIAREA / POSTCHECK — SOMENTE LEITURA
-- ============================================================================
-- Executar depois da migration e comparar com o esperado.
-- Nao le dados de clientes, tokens, credenciais ou valores financeiros.
-- ============================================================================

BEGIN READ ONLY;

-- 1. Colunas e constraints adicionadas ---------------------------------------
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('law_areas', 'clients')
  AND column_name IN ('is_enabled', 'catalog_area_id', 'area_visibility_mode')
ORDER BY table_name, column_name;

SELECT conname, convalidated
FROM pg_constraint
WHERE conrelid = 'public.clients'::regclass
  AND conname = 'clients_area_visibility_mode_ck';

SELECT conname, contype, convalidated,
       pg_get_constraintdef(oid) AS definicao_fk_law_areas
FROM pg_constraint
WHERE conrelid = 'public.law_areas'::regclass
  AND conname IN ('law_areas_catalog_area_fk')
ORDER BY conname;

-- 2. Tabelas novas, RLS e policies -------------------------------------------
SELECT c.relname,
       c.relrowsecurity AS rls,
       c.relforcerowsecurity AS force_rls,
       pg_get_userbyid(c.relowner) AS owner,
       (SELECT count(*)::int FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'organization_member_area_access',
    'organization_member_area_grants',
    'client_area_visibility',
    'client_area_profiles',
    'client_area_field_definitions',
    'client_area_field_groups',
    'client_area_field_values',
    'client_area_credentials',
    'client_area_field_audit'
  )
ORDER BY c.relname;

-- 2b. Catalogo central: RLS, policies, owner e ACL ---------------------------
SELECT c.relname,
       c.relrowsecurity AS rls,
       c.relforcerowsecurity AS force_rls,
       pg_get_userbyid(c.relowner) AS owner,
       (SELECT count(*)::int FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS catalog_policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'legal_area_catalog';

SELECT policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'legal_area_catalog'
ORDER BY policyname;

SELECT coalesce(r.rolname, 'PUBLIC') AS grantee,
       string_agg(a.privilege_type, ',' ORDER BY a.privilege_type) AS privilegios_catalogo
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
LEFT JOIN pg_roles r ON r.oid = a.grantee
WHERE n.nspname = 'public' AND c.relname = 'legal_area_catalog'
GROUP BY 1 ORDER BY 1;

-- 3. Indices novos e validade -------------------------------------------------
SELECT c.relname AS tabela, ic.relname AS indice,
       i.indisunique AS unico, i.indisvalid AS valido,
       pg_get_indexdef(i.indexrelid) AS definicao
FROM pg_index i
JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND ic.relname IN (
    'clients_id_org_env_uq', 'law_areas_id_org_env_uq', 'user_organizations_id_org_uq',
    'law_areas_catalog_scope_uq', 'lac_code_uq', 'lac_name_normalized_uq', 'lac_active_order_idx',
    'omag_area_idx', 'cav_area_idx', 'cap_scope_idx', 'cad_scope_state_idx',
    'cafg_profile_group_idx', 'cafv_single_or_multi_order_uq',
    'cafv_group_field_order_uq', 'cafv_field_number_idx', 'cafv_field_date_idx',
    'cafv_field_text_idx', 'cafv_text_trgm_idx', 'caf_audit_area_time_idx',
    'caf_audit_profile_time_idx', 'caf_audit_definition_time_idx'
  )
ORDER BY c.relname, ic.relname;

-- 4. Funcao RPC: atributos, corpo e ACL --------------------------------------
SELECT p.oid::text AS oid,
       pg_get_function_identity_arguments(p.oid) AS args,
       p.prosecdef AS security_definer,
       p.proconfig,
       pg_get_userbyid(p.proowner) AS owner,
       p.prosrc ILIKE '%inssPassword%' AS cita_inss_password,
       p.prosrc ILIKE '%jsonb_object_length%' AS cita_jsonb_object_length,
       p.prosrc ILIKE '%area_visibility_mode%' AS cita_area_visibility,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.oid = 'public.app_replace_client_area_fields(uuid,bigint,bigint,jsonb)'::regprocedure;

SELECT exists (
  SELECT 1
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
  WHERE n.nspname = 'public'
    AND p.proname = 'app_replace_client_area_fields'
    AND a.grantee = 0
    AND a.privilege_type = 'EXECUTE'
) AS funcao_com_grant_public;

-- 4b. Funcoes de trigger novas: owner postgres, sem EXECUTE direto -----------
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       p.prosecdef AS security_definer,
       p.proconfig,
       pg_get_userbyid(p.proowner) AS owner,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('legal_area_catalog_keep_identity', 'app_enforce_enabled_area_link')
ORDER BY p.proname;

-- 5. ACL das tabelas novas: anon/authenticated devem ser false em tudo -------
WITH novas(tabela) AS (
  VALUES
    ('organization_member_area_access'),
    ('organization_member_area_grants'),
    ('client_area_visibility'),
    ('client_area_profiles'),
    ('client_area_field_definitions'),
    ('client_area_field_groups'),
    ('client_area_field_values'),
    ('client_area_credentials'),
    ('client_area_field_audit')
),
papeis(papel) AS (
  VALUES ('anon'), ('authenticated')
)
SELECT n.tabela, p.papel,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'SELECT') AS sel,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'INSERT') AS ins,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'UPDATE') AS upd,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'DELETE') AS del,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'TRUNCATE') AS trunc,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'REFERENCES') AS refs,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'TRIGGER') AS trg,
       has_table_privilege(p.papel::name, 'public.' || n.tabela, 'MAINTAIN') AS maint
FROM novas n
CROSS JOIN papeis p
ORDER BY n.tabela, p.papel;

-- 6. service_role: SELECT nas tabelas comuns; nada em credenciais ------------
WITH novas(tabela, permite_select) AS (
  VALUES
    ('legal_area_catalog', true),
    ('organization_member_area_access', true),
    ('organization_member_area_grants', true),
    ('client_area_visibility', true),
    ('client_area_profiles', true),
    ('client_area_field_definitions', true),
    ('client_area_field_groups', true),
    ('client_area_field_values', true),
    ('client_area_credentials', false),
    ('client_area_field_audit', true)
)
SELECT tabela,
       permite_select,
       has_table_privilege('service_role', 'public.' || tabela, 'SELECT') AS sel,
       has_table_privilege('service_role', 'public.' || tabela, 'INSERT') AS ins,
       has_table_privilege('service_role', 'public.' || tabela, 'UPDATE') AS upd,
       has_table_privilege('service_role', 'public.' || tabela, 'DELETE') AS del,
       has_table_privilege('service_role', 'public.' || tabela, 'TRUNCATE') AS trunc
FROM novas
ORDER BY tabela;

-- 7. Grants PUBLIC e ACL de coluna ------------------------------------------
WITH novas(tabela) AS (
  VALUES
    ('organization_member_area_access'),
    ('organization_member_area_grants'),
    ('client_area_visibility'),
    ('client_area_profiles'),
    ('client_area_field_definitions'),
    ('client_area_field_groups'),
    ('client_area_field_values'),
    ('client_area_credentials'),
    ('client_area_field_audit')
)
SELECT count(*)::int AS grants_public_em_tabelas_novas
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
WHERE n.nspname = 'public'
  AND c.relname IN (SELECT tabela FROM novas)
  AND a.grantee = 0;

WITH novas(tabela) AS (
  VALUES
    ('organization_member_area_access'),
    ('organization_member_area_grants'),
    ('client_area_visibility'),
    ('client_area_profiles'),
    ('client_area_field_definitions'),
    ('client_area_field_groups'),
    ('client_area_field_values'),
    ('client_area_credentials'),
    ('client_area_field_audit')
)
SELECT count(*)::int AS grants_coluna_anon_public
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(a.attacl) x
WHERE n.nspname = 'public'
  AND c.relname IN (SELECT tabela FROM novas)
  AND a.attnum > 0 AND NOT a.attisdropped
  AND (x.grantee = 0 OR x.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'anon'));

-- 8. Legado preservado --------------------------------------------------------
SELECT exists (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'inssPassword'
) AS clients_inss_password_preservado;

SELECT count(*)::int AS law_areas_total,
       count(*) FILTER (WHERE is_enabled)::int AS areas_habilitadas,
       count(*) FILTER (WHERE NOT is_enabled)::int AS areas_desabilitadas,
       count(*) FILTER (WHERE catalog_area_id IS NOT NULL)::int AS areas_vinculadas_catalogo,
       count(*) FILTER (WHERE catalog_area_id IS NULL)::int AS areas_sem_vinculo_catalogo
FROM public.law_areas;

SELECT 'catalogo_total' AS metrica, count(*)::int AS valor FROM public.legal_area_catalog
UNION ALL
SELECT 'catalogo_ativos', count(*)::int FROM public.legal_area_catalog WHERE state = 'active'
UNION ALL
SELECT 'catalogo_inativos', count(*)::int FROM public.legal_area_catalog WHERE state = 'inactive'
UNION ALL
SELECT 'vinculo_duplicado_mesmo_escopo', count(*)::int FROM (
  SELECT organization_id, environment, catalog_area_id
  FROM public.law_areas
  WHERE catalog_area_id IS NOT NULL
  GROUP BY 1,2,3 HAVING count(*) > 1
) d;

SELECT area_visibility_mode, count(*)::int AS qtd
FROM public.clients
GROUP BY area_visibility_mode
ORDER BY area_visibility_mode;

-- 9. Contagens iniciais das tabelas novas (esperado: 0 sem backfill) ---------
SELECT 'legal_area_catalog' AS tabela, count(*)::int AS linhas FROM public.legal_area_catalog
UNION ALL SELECT 'organization_member_area_access', count(*)::int FROM public.organization_member_area_access
UNION ALL SELECT 'organization_member_area_grants', count(*)::int FROM public.organization_member_area_grants
UNION ALL SELECT 'client_area_visibility', count(*)::int FROM public.client_area_visibility
UNION ALL SELECT 'client_area_profiles', count(*)::int FROM public.client_area_profiles
UNION ALL SELECT 'client_area_field_definitions', count(*)::int FROM public.client_area_field_definitions
UNION ALL SELECT 'client_area_field_groups', count(*)::int FROM public.client_area_field_groups
UNION ALL SELECT 'client_area_field_values', count(*)::int FROM public.client_area_field_values
UNION ALL SELECT 'client_area_credentials', count(*)::int FROM public.client_area_credentials
UNION ALL SELECT 'client_area_field_audit', count(*)::int FROM public.client_area_field_audit;

-- 10. ACL das tabelas existentes que receberam colunas (comparar com antes) --
SELECT c.relname, r.rolname AS grantee,
       string_agg(a.privilege_type, ',' ORDER BY a.privilege_type) AS privilegios
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
LEFT JOIN pg_roles r ON r.oid = a.grantee
WHERE n.nspname = 'public'
  AND c.relname IN ('clients', 'law_areas', 'user_organizations')
  AND (r.rolname IN ('anon', 'authenticated', 'service_role') OR a.grantee = 0)
GROUP BY c.relname, r.rolname
ORDER BY c.relname, r.rolname;

-- 11. Constraints completas das tabelas novas --------------------------------
SELECT c.relname AS tabela, con.conname, con.contype AS tipo,
       con.convalidated AS validada,
       pg_get_constraintdef(con.oid) AS definicao
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'legal_area_catalog',
    'organization_member_area_access',
    'organization_member_area_grants',
    'client_area_visibility',
    'client_area_profiles',
    'client_area_field_definitions',
    'client_area_field_groups',
    'client_area_field_values',
    'client_area_credentials',
    'client_area_field_audit'
  )
ORDER BY c.relname, con.contype, con.conname;

-- 11b. Triggers novos ---------------------------------------------------------
SELECT c.relname AS tabela, t.tgname, p.proname AS funcao,
       pg_get_triggerdef(t.oid) AS definicao
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public'
  AND NOT t.tgisinternal
  AND t.tgname IN ('lac_identity_immutable_trg', 'omag_enabled_area_trg', 'cav_enabled_area_trg')
ORDER BY c.relname, t.tgname;

-- 12. Cofre: apenas ciphertext, sem coluna de texto claro --------------------
SELECT a.attname AS coluna, format_type(a.atttypid, a.atttypmod) AS tipo,
       a.attnotnull AS not_null
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'client_area_credentials'
  AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY a.attnum;

-- 13. Portao 1: funcoes e ACL nao devem ter sido alteradas -------------------
SELECT p.proname, p.oid::text AS oid, md5(p.prosrc) AS corpo_md5,
       p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) AS owner,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('app_submit_client_onboarding','get_clients_with_process_summary',
                    'app_mark_onboarding_used','app_touch_indicator_token')
ORDER BY p.proname;

SELECT c.relname, coalesce(r.rolname, 'PUBLIC') AS grantee,
       string_agg(a.privilege_type, ',' ORDER BY a.privilege_type) AS privilegios
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
LEFT JOIN pg_roles r ON r.oid = a.grantee
WHERE n.nspname = 'public'
  AND c.relname IN ('clients','contracts','commission_payments','indicator_tokens',
                    'client_onboarding_tokens','indicators','vw_portal_commission_details')
GROUP BY 1,2 ORDER BY 1,2;

COMMIT;
