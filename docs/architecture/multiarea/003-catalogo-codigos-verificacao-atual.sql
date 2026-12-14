-- ============================================================================
-- CATALOGO DE AREAS - VERIFICACAO DO ESTADO ATUAL (SOMENTE LEITURA)
-- ============================================================================
-- Reflete o estado pos-003 (codigos trabalho/nautico) e pode ser reexecutado.
-- Nao le dados de clientes, sessoes, credenciais ou clients.inssPassword.
-- Para a fotografia PRE-003 (historica) use 002-fundacao-multiarea-precheck.sql
-- e 002-fundacao-multiarea-seed-verificacao.sql.
-- ============================================================================

BEGIN READ ONLY;

-- 1. Catalogo completo (esperado: 12 linhas, todas active).
SELECT code, name, display_order, state
FROM public.legal_area_catalog
ORDER BY display_order, code;

-- 2. Codigos da 003 (esperado: 1 trabalho, 1 nautico, 0 antigos).
SELECT 'trabalho' AS code, count(*)::int AS itens FROM public.legal_area_catalog WHERE code = 'trabalho'
UNION ALL
SELECT 'nautico', count(*)::int FROM public.legal_area_catalog WHERE code = 'nautico'
UNION ALL
SELECT 'direito_trabalho (antigo)', count(*)::int FROM public.legal_area_catalog WHERE code = 'direito_trabalho'
UNION ALL
SELECT 'direito_nautico (antigo)', count(*)::int FROM public.legal_area_catalog WHERE code = 'direito_nautico';

-- 3. Vinculos das 17 areas (id, nome preservado, ambiente, organizacao, codigo atual).
SELECT la.id AS law_area_id, la.name AS law_area_name, la.environment,
       la.organization_id, c.code AS catalog_code, c.name AS catalog_name
FROM public.law_areas la
LEFT JOIN public.legal_area_catalog c ON c.id = la.catalog_area_id
ORDER BY la.id;

-- 4. Resumo (esperado: 12 itens, 17 vinculadas, 0 orfaos, 0 duplicados,
--    trigger de identidade habilitado, nomes Trabalho/Nautico preservados).
SELECT 'catalogo_total' AS metrica, count(*)::int AS valor FROM public.legal_area_catalog
UNION ALL
SELECT 'catalogo_ativos', count(*)::int FROM public.legal_area_catalog WHERE state = 'active'
UNION ALL
SELECT 'areas_vinculadas', count(*)::int FROM public.law_areas WHERE catalog_area_id IS NOT NULL
UNION ALL
SELECT 'areas_sem_vinculo', count(*)::int FROM public.law_areas WHERE catalog_area_id IS NULL
UNION ALL
SELECT 'vinculos_orfaos', count(*)::int FROM public.law_areas la
  WHERE la.catalog_area_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.legal_area_catalog c WHERE c.id = la.catalog_area_id)
UNION ALL
SELECT 'destino_duplicado_mesmo_escopo', count(*)::int FROM (
  SELECT organization_id, environment, catalog_area_id
  FROM public.law_areas WHERE catalog_area_id IS NOT NULL
  GROUP BY 1,2,3 HAVING count(*) > 1) d
UNION ALL
SELECT 'trigger_identidade_habilitado', count(*)::int FROM pg_trigger
  WHERE tgrelid = 'public.legal_area_catalog'::regclass
    AND tgname = 'lac_identity_immutable_trg' AND tgenabled = 'O' AND NOT tgisinternal
UNION ALL
SELECT 'nomes_trabalho_nautico_preservados', count(*)::int FROM public.legal_area_catalog
  WHERE (code = 'trabalho' AND name = 'Trabalho') OR (code = 'nautico' AND name = 'Náutico');

COMMIT;
