-- ============================================================================
-- FUNDACAO MULTIAREA - SEED DO CATALOGO + VINCULO DAS 17 AREAS
-- APLICADO NO BANCO EM 14/12/2026 (19:48 UTC); NAO EXECUTAR NOVAMENTE NO BANCO ATUAL.
-- ============================================================================
-- Registro fiel do SQL executado, em UMA transacao unica, com guardas de
-- fotografia e pos-check antes do COMMIT. O corpo abaixo e byte a byte igual
-- ao arquivo 002-fundacao-multiarea-seed.sql. sha256 do corpo:
--   35e39797ba09beeece66a302d8e2d63df3f4673e2d6b7bca48e2dabd43af9502
-- O seed do catalogo e o vinculo das 17 areas foram aplicados juntos e
-- atomicamente; por isso permanecem no mesmo arquivo versionado.
-- O ator foi users.id=2 (superadmin). Nenhum law_areas.name foi renomeado.
-- Evidencias: docs/architecture/multiarea/manifesto-aplicacao-20261214.md
-- ============================================================================
-- ============================================================================
-- 002 / FUNDACAO MULTIAREA / SEED EXPLICITO DO CATALOGO + VINCULO DAS 17 AREAS
-- ============================================================================
-- Executar SOMENTE depois da migration estrutural (002-...-migration.sql).
-- Idempotente: reexecutar depois de concluido nao altera nada.
-- Falha (e desfaz tudo) se:
--   * o ator users.id = 2 nao for o superadmin ativo sem expiracao aprovado;
--   * qualquer uma das 17 law_areas tiver mudado nome/escopo desde o snapshot;
--   * houver item no catalogo fora da fotografia de 12 itens;
--   * houver colisao de codigo ou de nome normalizado;
--   * o catalogo estiver parcialmente semeado (1..11 itens);
--   * o vinculo estiver parcialmente aplicado ou apontando para outro item.
-- NAO renomeia law_areas, NAO toca clients/users/processes/contracts e NAO
-- le, copia ou apaga clients.inssPassword.
-- Nao usa ON CONFLICT DO NOTHING para esconder estado parcial.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, extensions;

-- Reexecucao segura: as tabelas temporarias abaixo sao apenas rascunho do
-- proprio script (nunca guardam estado de negocio). Se uma execucao anterior
-- na mesma sessao falhou no meio, elas podem existir.
DROP TABLE IF EXISTS _seed_catalogo;
DROP TABLE IF EXISTS _seed_vinculos;

-- Fotografia aprovada do catalogo: 12 itens distintos.
CREATE TEMP TABLE _seed_catalogo (
  code text PRIMARY KEY,
  name text NOT NULL,
  display_order integer NOT NULL
) ON COMMIT DROP;

INSERT INTO _seed_catalogo (code, name, display_order) VALUES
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
  ('transito',                 'Trânsito',                120);

-- Fotografia aprovada dos 17 vinculos (id, nome atual preservado e escopo).
CREATE TEMP TABLE _seed_vinculos (
  law_area_id bigint PRIMARY KEY,
  law_area_name text NOT NULL,
  organization_id uuid NOT NULL,
  environment text NOT NULL,
  catalog_code text NOT NULL
) ON COMMIT DROP;

INSERT INTO _seed_vinculos (law_area_id, law_area_name, organization_id, environment, catalog_code) VALUES
  ( 1, 'Previdenciário',          'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'previdenciario'),
  ( 2, 'Civil',                   'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'civel'),
  ( 3, 'Trabalho',                'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'direito_trabalho'),
  ( 4, 'Família',                 'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'familia'),
  ( 5, 'Imobiliário',             'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'imobiliario'),
  ( 6, 'Trânsito',                'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'transito'),
  (14, 'Ambiental',               'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'ambiental'),
  (15, 'Bancário',                'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'bancario'),
  (20, 'Registral e Notarial',    'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'registral_notarial'),
  (21, 'Correspondência Jurídica','eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'correspondencia_juridica'),
  (24, 'Penal',                   'eaf29983-1998-40a4-bd07-03ea09b4adfa', 'production', 'penal'),
  (16, 'Previdenciário',          'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd', 'test',       'previdenciario'),
  (17, 'Trânsito',                'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd', 'test',       'transito'),
  (18, 'Bancário',                'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd', 'test',       'bancario'),
  (19, 'Família',                 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd', 'test',       'familia'),
  (22, 'Náutico',                 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd', 'test',       'direito_nautico'),
  (23, 'Penal',                   'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd', 'test',       'penal');

-- ---------------------------------------------------------------------------
-- Guardas antes de escrever qualquer linha.
-- ---------------------------------------------------------------------------
DO $seed_guard$
DECLARE
  v_qtd_esperada constant integer := 17;
  v_cat_esperado constant integer := 12;
  v_ator integer;
  v_total integer;
  v_ok integer;
  v_links integer;
  v_links_ok integer;
BEGIN
  -- Ator aprovado: users.id = 2, superadmin, ativo (sem expiracao/nao vencido).
  SELECT count(*) INTO v_ator
  FROM public.users
  WHERE id = 2
    AND is_superadmin IS TRUE
    AND (expiration_date IS NULL OR expiration_date > current_date);
  IF v_ator <> 1 THEN
    RAISE EXCEPTION 'Ator do seed invalido: users.id=2 nao e superadmin ativo sem expiracao.'
      USING ERRCODE = 'P0001';
  END IF;

  -- law_areas: exatamente as 17 linhas da fotografia, com nome e escopo iguais.
  SELECT count(*) INTO v_total FROM public.law_areas;
  SELECT count(*) INTO v_ok
  FROM public.law_areas la
  JOIN _seed_vinculos v ON v.law_area_id = la.id
  WHERE la.name = v.law_area_name
    AND la.organization_id = v.organization_id
    AND la.environment = v.environment;
  IF v_total <> v_qtd_esperada OR v_ok <> v_qtd_esperada THEN
    RAISE EXCEPTION 'Fotografia de law_areas mudou desde o snapshot (total=%, conferem=%).',
      v_total, v_ok USING ERRCODE = 'P0001';
  END IF;

  -- Catalogo: nenhum item fora da fotografia de 12 codigos.
  SELECT count(*) INTO v_total FROM public.legal_area_catalog;
  SELECT count(*) INTO v_ok
  FROM public.legal_area_catalog c
  JOIN _seed_catalogo s ON s.code = c.code;
  IF v_total <> v_ok THEN
    RAISE EXCEPTION 'Catalogo contem item fora da fotografia do seed (% itens, % reconhecidos).',
      v_total, v_ok USING ERRCODE = 'P0001';
  END IF;

  -- Itens existentes precisam ter o mesmo nome normalizado aprovado.
  SELECT count(*) INTO v_ok
  FROM public.legal_area_catalog c
  JOIN _seed_catalogo s ON s.code = c.code
  WHERE lower(btrim(c.name)) = lower(btrim(s.name));
  IF v_ok <> v_total THEN
    RAISE EXCEPTION 'Item de catalogo existente com nome divergente do aprovado.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Colisao de nome normalizado entre codigos diferentes.
  SELECT count(*) INTO v_ok
  FROM public.legal_area_catalog c
  JOIN _seed_catalogo s ON lower(btrim(c.name)) = lower(btrim(s.name))
  WHERE c.code <> s.code;
  IF v_ok <> 0 THEN
    RAISE EXCEPTION 'Colisao de nome normalizado entre codigos distintos.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Estado parcial do catalogo exige analise (nao completar silenciosamente).
  IF v_total NOT IN (0, v_cat_esperado) THEN
    RAISE EXCEPTION 'Seed parcial do catalogo (% de % itens): exige analise antes de reexecutar.',
      v_total, v_cat_esperado USING ERRCODE = 'P0001';
  END IF;

  -- Vinculos: 0 aplicados (todos nulos) ou 17 corretos; parcial/divergente falha.
  SELECT count(*) INTO v_links
  FROM public.law_areas la
  JOIN _seed_vinculos v ON v.law_area_id = la.id
  WHERE la.catalog_area_id IS NOT NULL;
  SELECT count(*) INTO v_links_ok
  FROM public.law_areas la
  JOIN _seed_vinculos v ON v.law_area_id = la.id
  JOIN public.legal_area_catalog c ON c.code = v.catalog_code
  WHERE la.catalog_area_id = c.id;
  IF v_links NOT IN (0, v_qtd_esperada)
     OR (v_links = v_qtd_esperada AND v_links_ok <> v_qtd_esperada) THEN
    RAISE EXCEPTION 'Vinculos parciais/divergentes (% vinculados, % corretos): exige analise.',
      v_links, v_links_ok USING ERRCODE = 'P0001';
  END IF;

  -- Nenhuma area fora da fotografia pode ja ter vinculo.
  SELECT count(*) INTO v_ok
  FROM public.law_areas la
  WHERE la.catalog_area_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM _seed_vinculos v WHERE v.law_area_id = la.id);
  IF v_ok <> 0 THEN
    RAISE EXCEPTION 'Area fora da fotografia ja possui catalog_area_id.'
      USING ERRCODE = 'P0001';
  END IF;
END
$seed_guard$;

-- ---------------------------------------------------------------------------
-- Seed e vinculo (idempotentes).
-- ---------------------------------------------------------------------------
INSERT INTO public.legal_area_catalog
  (code, name, description, display_order, created_by, updated_by)
SELECT s.code, s.name, NULL, s.display_order, 2, 2
FROM _seed_catalogo s
WHERE NOT EXISTS (
  SELECT 1 FROM public.legal_area_catalog c WHERE c.code = s.code
);

UPDATE public.law_areas la
SET catalog_area_id = c.id,
    updated_by = 2
FROM _seed_vinculos v
JOIN public.legal_area_catalog c ON c.code = v.catalog_code
WHERE la.id = v.law_area_id
  AND la.organization_id = v.organization_id
  AND la.environment = v.environment
  AND la.name = v.law_area_name
  AND (la.catalog_area_id IS NULL OR la.catalog_area_id = c.id);

-- ---------------------------------------------------------------------------
-- Pos-check obrigatorio ANTES do COMMIT.
-- ---------------------------------------------------------------------------
DO $seed_check$
DECLARE
  v_cat integer;
  v_cat_ok integer;
  v_links integer;
  v_orfaos integer;
  v_fora integer;
  v_duplicados integer;
BEGIN
  SELECT count(*) INTO v_cat FROM public.legal_area_catalog;
  SELECT count(*) INTO v_cat_ok
  FROM public.legal_area_catalog c
  JOIN _seed_catalogo s ON s.code = c.code
  WHERE lower(btrim(c.name)) = lower(btrim(s.name))
    AND c.state = 'active'
    AND c.created_by = 2;
  IF v_cat <> 12 OR v_cat_ok <> 12 THEN
    RAISE EXCEPTION 'Pos-check do catalogo falhou (total=%, ok=%).', v_cat, v_cat_ok
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_links
  FROM public.law_areas la
  JOIN _seed_vinculos v ON v.law_area_id = la.id
  JOIN public.legal_area_catalog c ON c.code = v.catalog_code
  WHERE la.catalog_area_id = c.id
    AND la.name = v.law_area_name
    AND la.organization_id = v.organization_id
    AND la.environment = v.environment;
  IF v_links <> 17 THEN
    RAISE EXCEPTION 'Pos-check de vinculos falhou (% de 17).', v_links
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_orfaos
  FROM public.law_areas la
  WHERE la.catalog_area_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.legal_area_catalog c WHERE c.id = la.catalog_area_id);
  IF v_orfaos <> 0 THEN
    RAISE EXCEPTION 'Pos-check encontrou vinculo orfao (%).', v_orfaos
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_fora
  FROM public.law_areas la
  WHERE la.catalog_area_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM _seed_vinculos v WHERE v.law_area_id = la.id);
  IF v_fora <> 0 THEN
    RAISE EXCEPTION 'Pos-check encontrou area fora da fotografia vinculada (%).', v_fora
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_duplicados
  FROM (
    SELECT organization_id, environment, catalog_area_id
    FROM public.law_areas
    WHERE catalog_area_id IS NOT NULL
    GROUP BY 1,2,3 HAVING count(*) > 1
  ) d;
  IF v_duplicados <> 0 THEN
    RAISE EXCEPTION 'Pos-check encontrou destino duplicado no escopo (%).', v_duplicados
      USING ERRCODE = 'P0001';
  END IF;
END
$seed_check$;

COMMIT;
