-- ============================================================================
-- CATALOGO DE AREAS - CODIGOS trabalho/nautico (migration 003)
-- APLICADO NO BANCO EM 14/12/2026 (20:04 UTC); NAO EXECUTAR NOVAMENTE NO BANCO ATUAL.
-- ============================================================================
-- Registro REPRODUZIVEL da operacao autorizada pelo responsavel. NAO e byte a
-- byte o comando executado: sob as mesmas pre-condicoes produz o mesmo estado.
-- Pre-condicao: catalogo no estado da fundacao 002 (codigos direito_trabalho e
-- direito_nautico, nomes Trabalho/Nautico, trigger de identidade habilitado).
-- Pos-condicao: codigos trabalho/nautico; IDs, nomes, estados e vinculos
-- preservados (um vinculo de law_areas para cada item).
-- Documentacao: docs/architecture/multiarea/003-catalogo-codigos-trabalho-nautico.md
-- Verificacao do estado ATUAL (read-only):
--   docs/architecture/multiarea/003-catalogo-codigos-verificacao-atual.sql
-- ============================================================================
-- Aplicado em 14/12/2026 após a fundação multiarea.
-- Registro reproduzível da alteração autorizada pelo responsável.
-- Não reaplicar no banco onde os códigos já são trabalho/nautico.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE public.legal_area_catalog IN ACCESS EXCLUSIVE MODE;

DO $precheck$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'A alteração exige postgres.';
  END IF;
  IF (SELECT count(*) FROM public.legal_area_catalog
      WHERE (code = 'direito_trabalho' AND name = 'Trabalho' AND state = 'active')
         OR (code = 'direito_nautico' AND name = 'Náutico' AND state = 'active')) <> 2
     OR EXISTS (SELECT 1 FROM public.legal_area_catalog WHERE code IN ('trabalho','nautico')) THEN
    RAISE EXCEPTION 'Catálogo divergente da fotografia aprovada.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.legal_area_catalog'::regclass
      AND tgname = 'lac_identity_immutable_trg'
      AND tgenabled = 'O' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Trigger de identidade ausente ou desabilitado.';
  END IF;
END;
$precheck$;

-- A exceção à imutabilidade é limitada a esta transação e a dois códigos.
ALTER TABLE public.legal_area_catalog DISABLE TRIGGER lac_identity_immutable_trg;
UPDATE public.legal_area_catalog
SET code = CASE code
    WHEN 'direito_trabalho' THEN 'trabalho'
    WHEN 'direito_nautico' THEN 'nautico'
  END,
  updated_at = now()
WHERE code IN ('direito_trabalho','direito_nautico');
ALTER TABLE public.legal_area_catalog ENABLE TRIGGER lac_identity_immutable_trg;

DO $postcheck$
BEGIN
  IF (SELECT count(*) FROM public.legal_area_catalog WHERE code IN ('trabalho','nautico')) <> 2
     OR EXISTS (SELECT 1 FROM public.legal_area_catalog WHERE code IN ('direito_trabalho','direito_nautico'))
     OR (SELECT count(*) FROM public.law_areas
         WHERE catalog_area_id IN (SELECT id FROM public.legal_area_catalog WHERE code IN ('trabalho','nautico'))) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_trigger
       WHERE tgrelid = 'public.legal_area_catalog'::regclass
         AND tgname = 'lac_identity_immutable_trg' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'Pós-checagem dos códigos ou vínculos falhou.';
  END IF;
END;
$postcheck$;
COMMIT;
