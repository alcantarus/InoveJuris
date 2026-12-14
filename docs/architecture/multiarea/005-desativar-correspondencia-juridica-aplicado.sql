-- Registro reproduzível da desativação autorizada. Já aplicado no banco.
-- Não executar novamente no projeto atual.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $precheck$
BEGIN
  IF current_user <> 'postgres'
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id=2 AND is_superadmin=true AND expiration_date IS NULL)
     OR NOT EXISTS (SELECT 1 FROM public.legal_area_catalog WHERE code='correspondencia_juridica' AND name='Correspondência Jurídica' AND state='active')
     OR (SELECT count(*) FROM public.law_areas WHERE catalog_area_id=(SELECT id FROM public.legal_area_catalog WHERE code='correspondencia_juridica')) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.law_areas WHERE id=21 AND is_enabled=false AND environment='production' AND catalog_area_id=(SELECT id FROM public.legal_area_catalog WHERE code='correspondencia_juridica'))
     OR (SELECT count(*) FROM public.products WHERE law_area_id=21) <> 1 THEN
    RAISE EXCEPTION 'Fotografia anterior divergente; não desativar.';
  END IF;
END;
$precheck$;

UPDATE public.legal_area_catalog
SET state='inactive', deactivated_by=2, deactivated_at=now(),
    deactivation_reason='Desativada por decisão do responsável; produto e histórico preservados.',
    updated_by=2
WHERE code='correspondencia_juridica' AND state='active';

DO $postcheck$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.legal_area_catalog WHERE code='correspondencia_juridica' AND state='inactive')
     OR NOT EXISTS (SELECT 1 FROM public.law_areas WHERE id=21 AND is_enabled=false)
     OR (SELECT count(*) FROM public.products WHERE law_area_id=21) <> 1 THEN
    RAISE EXCEPTION 'Pós-checagem falhou; alteração revertida.';
  END IF;
END;
$postcheck$;
COMMIT;
