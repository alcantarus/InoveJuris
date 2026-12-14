-- ============================================================================
-- FUNDACAO MULTIAREA - PRECHECK DA INSTALACAO INICIAL (SOMENTE LEITURA)
-- ============================================================================
-- Executado em 14/12/2026 antes da aplicacao. Espera o estado PRE-003
-- (codigos direito_trabalho/direito_nautico, catalogo ainda inexistente) e a
-- fotografia original das 17 law_areas. NAO e o pre-check do banco atual:
-- os itens 11c e a lista de 12 itens aprovados refletem as decisoes daquela
-- data. Para o estado atual use 003-catalogo-codigos-verificacao-atual.sql.
-- ============================================================================
-- ============================================================================
-- 002 / FUNDACAO MULTIAREA / PRECHECK — SOMENTE LEITURA
-- ============================================================================
-- NAO EXECUTAR A MIGRATION SE QUALQUER RESULTADO DIVERGIR DO ESPERADO.
-- Este script apenas consulta metadados/catalogo; nao le dados de clientes,
-- tokens, credenciais, valores financeiros ou dados pessoais.
-- ============================================================================

BEGIN READ ONLY;

SELECT current_database() AS banco,
       current_user AS papel,
       current_setting('server_version_num')::int AS server_version_num,
       version() AS versao;

-- 1. Papeis e atributos relevantes -------------------------------------------
SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
FROM pg_roles
WHERE rolname IN ('anon', 'authenticated', 'service_role', 'postgres', 'authenticator')
ORDER BY rolname;

-- 2. Extensoes necessarias ----------------------------------------------------
SELECT e.extname, e.extversion, n.nspname AS schema
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname IN ('uuid-ossp', 'pgcrypto', 'pg_trgm', 'unaccent', 'supabase_vault')
ORDER BY e.extname;

SELECT to_regprocedure('pg_catalog.gen_random_uuid()') IS NOT NULL AS gen_random_uuid_disponivel;
SELECT to_regprocedure('public.immutable_unaccent(text)') IS NOT NULL AS immutable_unaccent_disponivel;

-- 3. Colisoes de nomes: todos devem retornar existe = false ------------------
WITH esperados(nome) AS (
  VALUES
    ('legal_area_catalog'),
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
SELECT nome, to_regclass('public.' || nome) IS NOT NULL AS existe
FROM esperados
ORDER BY nome;

WITH esperados(nome) AS (
  VALUES
    ('clients_id_org_env_uq'),
    ('law_areas_id_org_env_uq'),
    ('user_organizations_id_org_uq'),
    ('law_areas_catalog_scope_uq'),
    ('lac_code_uq'),
    ('lac_name_normalized_uq'),
    ('lac_active_order_idx'),
    ('omag_area_idx'),
    ('cav_area_idx'),
    ('cap_scope_idx'),
    ('cad_scope_state_idx'),
    ('cafg_profile_group_idx'),
    ('cafv_single_or_multi_order_uq'),
    ('cafv_group_field_order_uq'),
    ('cafv_field_number_idx'),
    ('cafv_field_date_idx'),
    ('cafv_field_text_idx'),
    ('cafv_text_trgm_idx'),
    ('caf_audit_area_time_idx'),
    ('caf_audit_profile_time_idx'),
    ('caf_audit_definition_time_idx'),
    ('cap_client_area_uq'),
    ('cap_id_scope_uq'),
    ('cad_scope_field_key_uq'),
    ('cad_id_scope_uq'),
    ('cafg_profile_group_order_uq'),
    ('cafg_id_profile_uq')
)
SELECT nome, to_regclass('public.' || nome) IS NOT NULL AS existe
FROM esperados
ORDER BY nome;

WITH esperadas(nome) AS (
  VALUES
    ('lac_code_format_ck'), ('lac_code_uq'), ('lac_name_len_ck'),
    ('lac_description_len_ck'), ('lac_state_ck'), ('lac_display_order_ck'),
    ('lac_deactivation_ck'), ('lac_created_by_fk'), ('lac_updated_by_fk'),
    ('lac_deactivated_by_fk'), ('law_areas_catalog_area_fk'),
    ('clients_area_visibility_mode_ck'),
    ('omaa_access_mode_ck'), ('omaa_membership_org_fk'),
    ('omaa_created_by_fk'), ('omaa_updated_by_fk'),
    ('omag_environment_ck'), ('omag_membership_fk'), ('omag_area_fk'), ('omag_granted_by_fk'),
    ('cav_environment_ck'), ('cav_client_fk'), ('cav_area_fk'), ('cav_configured_by_fk'),
    ('cap_environment_ck'), ('cap_client_fk'), ('cap_area_fk'),
    ('cap_created_by_fk'), ('cap_updated_by_fk'),
    ('cad_environment_ck'), ('cad_area_fk'), ('cad_credential_not_searchable_ck'),
    ('cad_nonordinary_not_searchable_ck'), ('cad_secret_special_storage_ck'),
    ('cad_search_mode_consistency_ck'), ('cad_retirement_ck'), ('cad_superadmin_delete_ck'),
    ('cad_created_by_fk'), ('cad_updated_by_fk'), ('cad_retired_by_fk'), ('cad_deleted_by_fk'),
    ('cafg_environment_ck'), ('cafg_profile_fk'), ('cafg_created_by_fk'),
    ('cafv_environment_ck'), ('cafv_one_typed_value_ck'), ('cafv_profile_scope_fk'),
    ('cafv_definition_scope_fk'), ('cafv_group_profile_fk'),
    ('cafv_created_by_fk'), ('cafv_updated_by_fk'),
    ('cac_profile_fk'), ('cac_created_by_fk'), ('cac_updated_by_fk'),
    ('caf_audit_environment_ck'), ('caf_audit_area_fk'), ('caf_audit_profile_fk'),
    ('caf_audit_definition_fk'), ('caf_audit_actor_fk')
)
SELECT nome, EXISTS (SELECT 1 FROM pg_constraint WHERE conname = nome) AS existe
FROM esperadas
ORDER BY nome;

SELECT to_regprocedure(
  'public.app_replace_client_area_fields(uuid,bigint,bigint,jsonb)'
) IS NOT NULL AS funcao_rpc_existe;

SELECT to_regprocedure('public.legal_area_catalog_keep_identity()') IS NOT NULL AS funcao_catalogo_identidade_existe;
SELECT to_regprocedure('public.app_enforce_enabled_area_link()') IS NOT NULL AS funcao_guarda_vinculo_existe;

SELECT tgname, EXISTS (
  SELECT 1 FROM pg_trigger t WHERE t.tgname = e.tgname AND NOT t.tgisinternal
) AS existe
FROM (VALUES ('lac_identity_immutable_trg'), ('omag_enabled_area_trg'), ('cav_enabled_area_trg')) AS e(tgname)
ORDER BY tgname;

-- 4. Colunas existentes que serao alteradas ----------------------------------
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('law_areas', 'clients')
  AND column_name IN ('is_enabled', 'catalog_area_id', 'area_visibility_mode',
                      'organization_id', 'environment')
ORDER BY table_name, column_name;

-- 5. Escopo nulo (deve ser 0 em todas as linhas) -----------------------------
SELECT 'clients' AS tabela,
       count(*)::int AS total,
       count(*) FILTER (WHERE organization_id IS NULL)::int AS sem_org,
       count(*) FILTER (WHERE environment IS NULL)::int AS sem_env,
       count(*) FILTER (WHERE organization_id IS NULL OR environment IS NULL)::int AS sem_escopo
FROM public.clients
UNION ALL
SELECT 'law_areas',
       count(*)::int,
       count(*) FILTER (WHERE organization_id IS NULL)::int,
       count(*) FILTER (WHERE environment IS NULL)::int,
       count(*) FILTER (WHERE organization_id IS NULL OR environment IS NULL)::int
FROM public.law_areas
UNION ALL
SELECT 'user_organizations',
       count(*)::int,
       count(*) FILTER (WHERE organization_id IS NULL)::int,
       0,
       count(*) FILTER (WHERE organization_id IS NULL OR id IS NULL)::int
FROM public.user_organizations;

-- 6. Duplicatas nas chaves compostas (devem ser 0) ---------------------------
SELECT 'clients(id, org, env)' AS chave, count(*)::int AS grupos_duplicados
FROM (
  SELECT id, organization_id, environment
  FROM public.clients
  GROUP BY 1,2,3 HAVING count(*) > 1
) d
UNION ALL
SELECT 'law_areas(id, org, env)', count(*)::int
FROM (
  SELECT id, organization_id, environment
  FROM public.law_areas
  GROUP BY 1,2,3 HAVING count(*) > 1
) d
UNION ALL
SELECT 'user_organizations(id, org)', count(*)::int
FROM (
  SELECT id, organization_id
  FROM public.user_organizations
  GROUP BY 1,2 HAVING count(*) > 1
) d;

-- 7. Default privileges que afetam objetos novos em public -------------------
SELECT pg_get_userbyid(d.defaclrole) AS owner_role,
       d.defaclobjtype AS tipo_objeto,
       coalesce(r.rolname, 'PUBLIC') AS grantee,
       string_agg(x.privilege_type, ',' ORDER BY x.privilege_type) AS privilegios
FROM pg_default_acl d
LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
CROSS JOIN LATERAL aclexplode(d.defaclacl) x
LEFT JOIN pg_roles r ON r.oid = x.grantee
WHERE n.nspname = 'public' OR n.nspname IS NULL
GROUP BY 1,2,3
ORDER BY 1,2,3;

-- 8. RLS e policies atuais das tabelas que serao alteradas ------------------
SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('law_areas', 'clients', 'user_organizations')
ORDER BY c.relname;

SELECT tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('law_areas', 'clients', 'user_organizations')
ORDER BY tablename, policyname;

-- 9. Funcoes de apoio e ACL ---------------------------------------------------
SELECT n.nspname AS schema,
       p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       p.prosecdef AS security_definer,
       p.proconfig,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private')
  AND p.proname IN ('app_validate_session', 'user_can_for', 'user_can',
                    'immutable_unaccent', 'fn_fill_organization_id_on_insert',
                    '_tenant_guard_dml_fn')
ORDER BY n.nspname, p.proname, args;

-- 10. Permissoes relevantes no catalogo --------------------------------------
SELECT slug
FROM public.permissions
WHERE slug IN ('clients.read', 'clients.create', 'clients.update', 'clients.delete',
               'products.read', 'products.create', 'products.update', 'products.delete')
ORDER BY slug;

-- 11. Organizacoes e vinculos (contagens, sem dados pessoais) ---------------
SELECT count(*)::int AS organizacoes_total,
       count(*) FILTER (WHERE is_demo)::int AS demo,
       count(*) FILTER (WHERE NOT is_demo)::int AS producao
FROM public.organizations;

SELECT coalesce(role_key, '(null)') AS role_key, is_active, count(*)::int AS qtd
FROM public.user_organizations
GROUP BY 1,2
ORDER BY 1,2;

-- 11b. Areas existentes: duplicidade por escopo (deve ser 0) ------------------
SELECT 'law_areas_nome_duplicado_mesmo_escopo' AS verificacao,
       count(*)::int AS grupos
FROM (
  SELECT organization_id, environment, lower(btrim(name)) AS nome
  FROM public.law_areas
  GROUP BY 1,2,3 HAVING count(*) > 1
) d;

-- Inventario da matriz de mapeamento: apenas id, nome e escopo (sem dado pessoal).
SELECT id, name, environment, organization_id
FROM public.law_areas
ORDER BY environment, name, id;

-- 11c. Matriz aprovada das 17 areas (snapshot 2026-12-14): qualquer mudanca
--      de id, nome ou escopo desde a fotografia deve aparecer como divergencia.
WITH esperado(law_area_id, law_area_name, environment, organization_id, catalog_code) AS (
  VALUES
    ( 1::bigint, 'Previdenciário',          'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'previdenciario'),
    ( 2::bigint, 'Civil',                   'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'civel'),
    ( 3::bigint, 'Trabalho',                'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'direito_trabalho'),
    ( 4::bigint, 'Família',                 'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'familia'),
    ( 5::bigint, 'Imobiliário',             'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'imobiliario'),
    ( 6::bigint, 'Trânsito',                'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'transito'),
    (14::bigint, 'Ambiental',               'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'ambiental'),
    (15::bigint, 'Bancário',                'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'bancario'),
    (20::bigint, 'Registral e Notarial',    'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'registral_notarial'),
    (21::bigint, 'Correspondência Jurídica','production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'correspondencia_juridica'),
    (24::bigint, 'Penal',                   'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid, 'penal'),
    (16::bigint, 'Previdenciário',          'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid, 'previdenciario'),
    (17::bigint, 'Trânsito',                'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid, 'transito'),
    (18::bigint, 'Bancário',                'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid, 'bancario'),
    (19::bigint, 'Família',                 'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid, 'familia'),
    (22::bigint, 'Náutico',                 'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid, 'direito_nautico'),
    (23::bigint, 'Penal',                   'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid, 'penal')
)
SELECT 'law_areas_esperadas' AS verificacao,
       (SELECT count(*)::int FROM esperado) AS esperadas,
       (SELECT count(*)::int FROM public.law_areas) AS existentes,
       (SELECT count(*)::int
          FROM esperado e JOIN public.law_areas la ON la.id = e.law_area_id
         WHERE la.name = e.law_area_name
           AND la.environment = e.environment
           AND la.organization_id = e.organization_id) AS conferem,
       (SELECT count(*)::int FROM public.law_areas la
         WHERE NOT EXISTS (SELECT 1 FROM esperado e WHERE e.law_area_id = la.id)) AS fora_da_fotografia;

WITH esperado(law_area_id) AS (
  VALUES (1::bigint),(2),(3),(4),(5),(6),(14),(15),(16),(17),(18),(19),(20),(21),(22),(23),(24)
)
SELECT count(*)::int AS law_areas_esperadas_ausentes
FROM esperado e
WHERE NOT EXISTS (SELECT 1 FROM public.law_areas la WHERE la.id = e.law_area_id);

-- Impressao digital estavel (md5) da fotografia de law_areas, por ambiente.
SELECT md5(string_agg(
         id::text || '|' || name || '|' || environment || '|' || organization_id::text,
         ';' ORDER BY id)) AS law_areas_fingerprint
FROM public.law_areas;

-- Itens aprovados do catalogo que ainda nao existem (seed): nenhum item do
-- catalogo pode existir antes da migration (colisao checada na secao 3).
SELECT code, name, display_order
FROM (VALUES
  ('ambiental',                'Ambiental',                10),
  ('bancario',                 'Bancário',                 20),
  ('civel',                    'Cível',                    30),
  ('correspondencia_juridica', 'Correspondência Jurídica', 40),
  ('direito_nautico',          'Direito Náutico',          50),
  ('direito_trabalho',         'Direito do Trabalho',      60),
  ('familia',                  'Família',                  70),
  ('imobiliario',              'Imobiliário',              80),
  ('penal',                    'Penal',                    90),
  ('previdenciario',           'Previdenciário',          100),
  ('registral_notarial',       'Registral e Notarial',    110),
  ('transito',                 'Trânsito',                120)
) AS aprovados(code, name, display_order)
ORDER BY display_order;

-- 12. Estrutura de caso/contrato/documento (informativo) ---------------------
SELECT c.relname AS tabela,
       bool_or(a.attname = 'law_area_id') AS tem_law_area_id,
       bool_or(a.attname = 'organization_id') AS tem_organization_id,
       bool_or(a.attname = 'environment') AS tem_environment
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = 'public'
  AND c.relname IN ('processes', 'contracts', 'legal_contracts', 'legal_contract_workflow',
                    'client_documents', 'client_interactions', 'client_relationships')
GROUP BY c.relname
ORDER BY c.relname;

COMMIT;
