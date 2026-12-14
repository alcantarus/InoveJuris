-- ============================================================================
-- 005 / CLIENTES POR AREA / REVERSAO - NAO DESTRUTIVA
-- ============================================================================
-- Remove apenas as funcoes e a permissao criadas pela 005. Nao toca dados,
-- tabelas, valores, definicoes ou historico.
-- NAO EXECUTAR como teste no banco atual.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_sections(uuid, text, bigint) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_save(uuid, text, uuid, bigint, text, text, text, text, boolean, jsonb, jsonb, boolean, text, text, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_activate(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_retire(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_dependencies(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_delete(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public._app_client_area_field_scope(uuid, text, bigint) FROM PUBLIC, anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.app_client_area_sections(uuid, text, bigint);
DROP FUNCTION IF EXISTS public.app_client_area_definition_save(uuid, text, uuid, bigint, text, text, text, text, boolean, jsonb, jsonb, boolean, text, text, boolean, boolean);
DROP FUNCTION IF EXISTS public.app_client_area_definition_activate(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.app_client_area_definition_retire(uuid, text, uuid, text);
DROP FUNCTION IF EXISTS public.app_client_area_definition_dependencies(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.app_client_area_definition_delete(uuid, text, uuid);
DROP FUNCTION IF EXISTS public._app_client_area_field_scope(uuid, text, bigint);

-- A permissao so e removida se nenhum papel a utiliza.
DELETE FROM public.permissions p
WHERE p.slug = 'clients.fields.manage'
  AND NOT EXISTS (SELECT 1 FROM public.role_permissions rp WHERE rp.permission_id = p.id);

COMMIT;
