-- Registro reproduzível da alteração autorizada. Já aplicado no banco.
-- Não executar novamente no projeto atual.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE public.legal_area_catalog IN ACCESS EXCLUSIVE MODE;

DO $precheck$
BEGIN
  IF current_user <> 'postgres'
     OR (SELECT count(*) FROM public.legal_area_catalog WHERE code='penal' AND name='Penal' AND state='active') <> 1
     OR EXISTS (SELECT 1 FROM public.legal_area_catalog WHERE code='criminal')
     OR (SELECT count(*) FROM public.law_areas WHERE catalog_area_id=(SELECT id FROM public.legal_area_catalog WHERE code='penal') AND name='Penal') <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.legal_area_catalog'::regclass AND tgname='lac_identity_immutable_trg' AND tgenabled='O') THEN
    RAISE EXCEPTION 'Fotografia anterior divergente; não renomear.';
  END IF;
END;
$precheck$;

ALTER TABLE public.legal_area_catalog DISABLE TRIGGER lac_identity_immutable_trg;
UPDATE public.legal_area_catalog
SET code='criminal', name='Criminal', updated_at=now()
WHERE code='penal' AND name='Penal';
ALTER TABLE public.legal_area_catalog ENABLE TRIGGER lac_identity_immutable_trg;
UPDATE public.law_areas
SET name='Criminal'
WHERE catalog_area_id=(SELECT id FROM public.legal_area_catalog WHERE code='criminal') AND name='Penal';

DO $postcheck$
BEGIN
  IF (SELECT count(*) FROM public.legal_area_catalog WHERE code='criminal' AND name='Criminal' AND state='active') <> 1
     OR EXISTS (SELECT 1 FROM public.legal_area_catalog WHERE code='penal')
     OR (SELECT count(*) FROM public.law_areas WHERE catalog_area_id=(SELECT id FROM public.legal_area_catalog WHERE code='criminal') AND name='Criminal') <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.legal_area_catalog'::regclass AND tgname='lac_identity_immutable_trg' AND tgenabled='O') THEN
    RAISE EXCEPTION 'Pós-checagem falhou; alteração revertida.';
  END IF;
END;
$postcheck$;
COMMIT;
