-- ============================================================================
-- FUNDACAO MULTIAREA - VERIFICACAO DO SEED 002 (HISTORICA; SOMENTE LEITURA)
-- ============================================================================
-- Reflete o estado de 14/12/2026 imediatamente apos o seed 002, ANTES da
-- migration 003 (codigos direito_trabalho/direito_nautico). Hoje ela acusa 2
-- itens fora da fotografia porque os codigos passaram a trabalho/nautico.
-- Para o estado ATUAL use 003-catalogo-codigos-verificacao-atual.sql.
-- Corpo identico ao executado na aplicacao (sha256 0109db21...).
-- ============================================================================
-- ============================================================================
-- 002 / FUNDACAO MULTIAREA / VERIFICACAO DO SEED - SOMENTE LEITURA
-- ============================================================================
-- Executar depois do 002-fundacao-multiarea-seed.sql.
-- Confere catalogo de 12 itens, 17 vinculos por escopo, zero orfaos/duplicados,
-- nomes de law_areas preservados e clients intactos. Nao le valores sensiveis.
-- ============================================================================

BEGIN READ ONLY;

-- 1. Catalogo completo (esperado: 12 linhas, todas active, created_by = 2) ----
SELECT code, name, display_order, state, created_by, updated_by,
       (description IS NULL) AS sem_descricao
FROM public.legal_area_catalog
ORDER BY code;

-- 2. Vinculos das 17 areas (esperado: 17 linhas, todas resolvendo o codigo) --
SELECT la.id AS law_area_id, la.name AS law_area_name, la.environment,
       la.organization_id, la.is_enabled,
       c.code AS catalog_code, c.name AS catalog_name, c.state AS catalog_state
FROM public.law_areas la
LEFT JOIN public.legal_area_catalog c ON c.id = la.catalog_area_id
ORDER BY la.id;

-- 3. Contagens e integridade --------------------------------------------------
SELECT 'catalogo_total' AS metrica, count(*)::int AS valor FROM public.legal_area_catalog
UNION ALL
SELECT 'catalogo_ativos', count(*)::int FROM public.legal_area_catalog WHERE state = 'active'
UNION ALL
SELECT 'catalogo_inativos', count(*)::int FROM public.legal_area_catalog WHERE state = 'inactive'
UNION ALL
SELECT 'areas_vinculadas', count(*)::int FROM public.law_areas WHERE catalog_area_id IS NOT NULL
UNION ALL
SELECT 'areas_sem_vinculo', count(*)::int FROM public.law_areas WHERE catalog_area_id IS NULL
UNION ALL
SELECT 'areas_fora_da_fotografia_vinculadas', count(*)::int
FROM public.law_areas la
WHERE la.catalog_area_id IS NOT NULL
  AND la.id NOT IN (1,2,3,4,5,6,14,15,16,17,18,19,20,21,22,23,24)
UNION ALL
SELECT 'vinculos_orfaos', count(*)::int
FROM public.law_areas la
WHERE la.catalog_area_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.legal_area_catalog c WHERE c.id = la.catalog_area_id)
UNION ALL
SELECT 'destino_duplicado_mesmo_escopo', count(*)::int
FROM (
  SELECT organization_id, environment, catalog_area_id
  FROM public.law_areas
  WHERE catalog_area_id IS NOT NULL
  GROUP BY 1,2,3 HAVING count(*) > 1
) d
UNION ALL
SELECT 'catalogo_fora_da_fotografia', count(*)::int
FROM public.legal_area_catalog
WHERE code NOT IN ('ambiental','bancario','civel','correspondencia_juridica',
                   'direito_nautico','direito_trabalho','familia','imobiliario',
                   'penal','previdenciario','registral_notarial','transito');

-- 4. Nomes atuais de law_areas preservados (comparacao com a fotografia) ------
WITH esperado(law_area_id, law_area_name, environment, organization_id) AS (
  VALUES
    ( 1::bigint, 'Previdenciário',          'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    ( 2::bigint, 'Civil',                   'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    ( 3::bigint, 'Trabalho',                'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    ( 4::bigint, 'Família',                 'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    ( 5::bigint, 'Imobiliário',             'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    ( 6::bigint, 'Trânsito',                'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    (14::bigint, 'Ambiental',               'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    (15::bigint, 'Bancário',                'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    (20::bigint, 'Registral e Notarial',    'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    (21::bigint, 'Correspondência Jurídica','production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    (24::bigint, 'Penal',                   'production', 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid),
    (16::bigint, 'Previdenciário',          'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid),
    (17::bigint, 'Trânsito',                'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid),
    (18::bigint, 'Bancário',                'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid),
    (19::bigint, 'Família',                 'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid),
    (22::bigint, 'Náutico',                 'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid),
    (23::bigint, 'Penal',                   'test',       'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid)
)
SELECT count(*)::int AS linhas_esperadas, count(la.id)::int AS linhas_encontradas,
       count(*) FILTER (WHERE la.id IS NOT NULL
                          AND la.name = e.law_area_name
                          AND la.environment = e.environment
                          AND la.organization_id = e.organization_id)::int AS linhas_conferem
FROM esperado e
LEFT JOIN public.law_areas la ON la.id = e.law_area_id;

-- 5. Clients intactos (sem ler valores; somente metadados/contagens) ----------
SELECT count(*)::int AS clients_total,
       count(*) FILTER (WHERE environment = 'production')::int AS production,
       count(*) FILTER (WHERE environment = 'test')::int AS test,
       count(*) FILTER (WHERE area_visibility_mode = 'all_areas')::int AS all_areas,
       count(*) FILTER (WHERE area_visibility_mode = 'selected_areas')::int AS selected_areas,
       EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'inssPassword'
       ) AS inss_password_preservado
FROM public.clients;

COMMIT;
