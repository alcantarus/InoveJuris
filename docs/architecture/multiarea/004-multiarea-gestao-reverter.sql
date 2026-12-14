-- ============================================================================
-- 004 / MULTIAREA GESTAO / REVERSAO - NAO DESTRUTIVA
-- ============================================================================
-- Remove APENAS as funcoes criadas pela 004. Nao toca dados, tabelas, grants ou
-- historico. Executar somente com autorizacao e apos confirmar que as APIs que
-- chamam estas funcoes foram revertidas.
-- NAO EXECUTAR como teste no banco atual.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_catalog_create(uuid, text, text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_catalog_update(uuid, text, uuid, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_catalog_deactivate(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_org_area_enable(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_org_area_disable(uuid, text, bigint) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_member_access_replace(uuid, text, bigint, text, bigint[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public._app_multiarea_context(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.app_multiarea_catalog_create(uuid, text, text, text, text, integer);
DROP FUNCTION IF EXISTS public.app_multiarea_catalog_update(uuid, text, uuid, text, text, integer);
DROP FUNCTION IF EXISTS public.app_multiarea_catalog_deactivate(uuid, text, uuid, text);
DROP FUNCTION IF EXISTS public.app_multiarea_org_area_enable(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.app_multiarea_org_area_disable(uuid, text, bigint);
DROP FUNCTION IF EXISTS public.app_multiarea_member_access_replace(uuid, text, bigint, text, bigint[]);
DROP FUNCTION IF EXISTS public._app_multiarea_context(uuid, text);

COMMIT;
