-- ============================================================================
-- 004 / FUNDACAO MULTIAREA / RPCs DE GESTAO
-- ============================================================================
-- Objetivo: permitir as escritas dos tres fluxos de gestao SEM conceder
-- INSERT/UPDATE/DELETE direto nas tabelas multiarea a anon/authenticated.
--
--   * catalogo central: criar, editar (nome/descricao/ordem) e desativar;
--   * areas da organizacao: habilitar/reativar e desabilitar;
--   * acesso por area de um membro: substituir modo + grants atomicamente.
--
-- Autorizacao derivada SEMPRE da sessao validada (app_validate_session):
--   * superadmin autorizado = is_superadmin E users.id IN (1, 2)
--     (IDs estaveis; nomes NAO sao comparados);
--   * admin da organizacao = vinculo ativo com role_key = 'admin' na
--     organizacao ativa da sessao;
--   * organizacao e ambiente NUNCA vem do navegador.
--
-- Todas as funcoes: SECURITY DEFINER, owner postgres, search_path fixo,
-- EXECUTE revogado de PUBLIC/anon/authenticated e concedido apenas onde
-- indicado. Nenhuma tabela existente e alterada; nenhum dado e migrado.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, extensions;

-- ----------------------------------------------------------------------------
-- Contexto comum (interno): valida sessao e deriva usuario/organizacao/ambiente.
-- Executavel apenas pelo owner (postgres); nao e API publica.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._app_multiarea_context(
  p_session_id uuid,
  p_environment text
)
RETURNS TABLE (
  ctx_user_id bigint,
  ctx_org_id uuid,
  ctx_environment text,
  ctx_is_superadmin boolean,
  ctx_is_authorized_superadmin boolean,
  ctx_membership_id uuid,
  ctx_is_org_admin boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_session jsonb;
  v_user jsonb;
  v_user_id bigint;
  v_is_superadmin boolean;
  v_org_id uuid;
  v_membership_id uuid;
  v_role_key text;
BEGIN
  IF p_session_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida.' USING ERRCODE = '28000';
  END IF;
  IF p_environment IS NULL OR p_environment NOT IN ('production', 'test') THEN
    RAISE EXCEPTION 'Ambiente inválido.' USING ERRCODE = '22023';
  END IF;

  v_session := public.app_validate_session(p_session_id, p_environment);
  IF coalesce((v_session ->> 'valid')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Sessão inválida.' USING ERRCODE = '28000';
  END IF;
  v_user := v_session -> 'user';
  IF v_user IS NULL OR jsonb_typeof(v_user) <> 'object' THEN
    RAISE EXCEPTION 'Sessão inválida.' USING ERRCODE = '28000';
  END IF;
  v_user_id := (v_user ->> 'id')::bigint;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sessão inválida.' USING ERRCODE = '28000';
  END IF;
  v_is_superadmin := coalesce((v_user ->> 'is_superadmin')::boolean, false);

  -- Organizacao ativa vem exclusivamente da sessao validada.
  SELECT s.organization_id INTO v_org_id
  FROM public.user_sessions s
  WHERE s.id = p_session_id
    AND s.logout_at IS NULL
    AND s.environment = p_environment;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Sessão sem organização ativa.' USING ERRCODE = '28000';
  END IF;

  SELECT uo.id, uo.role_key INTO v_membership_id, v_role_key
  FROM public.user_organizations uo
  WHERE uo.user_id = v_user_id
    AND uo.organization_id = v_org_id
    AND uo.is_active = true
  ORDER BY uo.is_default DESC, uo.created_at
  LIMIT 1;

  ctx_user_id := v_user_id;
  ctx_org_id := v_org_id;
  ctx_environment := p_environment;
  ctx_is_superadmin := v_is_superadmin;
  ctx_is_authorized_superadmin := v_is_superadmin AND v_user_id IN (1, 2);
  ctx_membership_id := v_membership_id;
  ctx_is_org_admin := v_membership_id IS NOT NULL AND coalesce(v_role_key = 'admin', false);
  RETURN NEXT;
END;
$function$;

-- ----------------------------------------------------------------------------
-- 1. Catalogo central: criar
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_multiarea_catalog_create(
  p_session_id uuid,
  p_environment text,
  p_code text,
  p_name text,
  p_description text,
  p_display_order integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_code text;
  v_name text;
  v_description text;
  v_order integer;
  v_id uuid;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF NOT v_ctx.ctx_is_authorized_superadmin THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;

  v_code := lower(btrim(coalesce(p_code, '')));
  v_name := btrim(coalesce(p_name, ''));
  v_description := nullif(btrim(coalesce(p_description, '')), '');
  v_order := coalesce(p_display_order, 0);

  IF v_code !~ '^[a-z][a-z0-9_]{2,62}$' THEN
    RAISE EXCEPTION 'Código inválido: use minúsculas, números e _ (3 a 63 caracteres).'
      USING ERRCODE = '22023';
  END IF;
  IF length(v_name) < 2 OR length(v_name) > 80 THEN
    RAISE EXCEPTION 'Nome deve ter entre 2 e 80 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF v_description IS NOT NULL AND length(v_description) > 500 THEN
    RAISE EXCEPTION 'Descrição deve ter no máximo 500 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF v_order < 0 OR v_order > 9999 THEN
    RAISE EXCEPTION 'Ordem deve estar entre 0 e 9999.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.legal_area_catalog
    (code, name, description, display_order, created_by, updated_by)
  VALUES (v_code, v_name, v_description, v_order, v_ctx.ctx_user_id, v_ctx.ctx_user_id)
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('legal_area_catalog', v_id::text, 'multiarea_catalog_created', NULL,
     jsonb_build_object('code', v_code, 'name', v_name, 'description', v_description,
                        'display_order', v_order, 'state', 'active'),
     jsonb_build_array('code', 'name', 'description', 'display_order', 'state'),
     v_ctx.ctx_user_id, p_environment, v_ctx.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'id', v_id, 'code', v_code,
                            'name', v_name, 'display_order', v_order, 'state', 'active');
END;
$function$;

-- ----------------------------------------------------------------------------
-- 2. Catalogo central: editar nome/descricao/ordem (codigo NAO e parametro)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_multiarea_catalog_update(
  p_session_id uuid,
  p_environment text,
  p_catalog_id uuid,
  p_name text,
  p_description text,
  p_display_order integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_item public.legal_area_catalog%ROWTYPE;
  v_name text;
  v_description text;
  v_order integer;
  v_antes jsonb;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF NOT v_ctx.ctx_is_authorized_superadmin THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF p_catalog_id IS NULL THEN
    RAISE EXCEPTION 'Item inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item FROM public.legal_area_catalog
  WHERE id = p_catalog_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item do catálogo não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  v_name := btrim(coalesce(p_name, ''));
  v_description := nullif(btrim(coalesce(p_description, '')), '');
  v_order := coalesce(p_display_order, v_item.display_order);

  IF length(v_name) < 2 OR length(v_name) > 80 THEN
    RAISE EXCEPTION 'Nome deve ter entre 2 e 80 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF v_description IS NOT NULL AND length(v_description) > 500 THEN
    RAISE EXCEPTION 'Descrição deve ter no máximo 500 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF v_order < 0 OR v_order > 9999 THEN
    RAISE EXCEPTION 'Ordem deve estar entre 0 e 9999.' USING ERRCODE = '22023';
  END IF;

  v_antes := jsonb_build_object('name', v_item.name, 'description', v_item.description,
                                'display_order', v_item.display_order);

  UPDATE public.legal_area_catalog
  SET name = v_name,
      description = v_description,
      display_order = v_order,
      updated_by = v_ctx.ctx_user_id
  WHERE id = p_catalog_id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('legal_area_catalog', p_catalog_id::text, 'multiarea_catalog_updated', v_antes,
     jsonb_build_object('name', v_name, 'description', v_description, 'display_order', v_order),
     jsonb_build_array('name', 'description', 'display_order'),
     v_ctx.ctx_user_id, p_environment, v_ctx.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'id', p_catalog_id, 'code', v_item.code,
                            'name', v_name, 'display_order', v_order, 'state', v_item.state);
END;
$function$;

-- ----------------------------------------------------------------------------
-- 3. Catalogo central: desativar (preserva historico; nunca DELETE fisico)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_multiarea_catalog_deactivate(
  p_session_id uuid,
  p_environment text,
  p_catalog_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_item public.legal_area_catalog%ROWTYPE;
  v_reason text;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF NOT v_ctx.ctx_is_authorized_superadmin THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF p_catalog_id IS NULL THEN
    RAISE EXCEPTION 'Item inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item FROM public.legal_area_catalog
  WHERE id = p_catalog_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item do catálogo não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_item.state <> 'active' THEN
    RAISE EXCEPTION 'Item do catálogo já está inativo.' USING ERRCODE = '22023';
  END IF;

  v_reason := btrim(coalesce(p_reason, ''));
  IF length(v_reason) < 5 OR length(v_reason) > 300 THEN
    RAISE EXCEPTION 'Motivo da desativação deve ter entre 5 e 300 caracteres.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.legal_area_catalog
  SET state = 'inactive',
      deactivated_by = v_ctx.ctx_user_id,
      deactivated_at = now(),
      deactivation_reason = v_reason,
      updated_by = v_ctx.ctx_user_id
  WHERE id = p_catalog_id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('legal_area_catalog', p_catalog_id::text, 'multiarea_catalog_deactivated',
     jsonb_build_object('code', v_item.code, 'name', v_item.name, 'state', 'active'),
     jsonb_build_object('state', 'inactive', 'deactivation_reason', v_reason),
     jsonb_build_array('state', 'deactivated_by', 'deactivated_at', 'deactivation_reason'),
     v_ctx.ctx_user_id, p_environment, v_ctx.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'id', p_catalog_id, 'code', v_item.code,
                            'state', 'inactive');
END;
$function$;

-- ----------------------------------------------------------------------------
-- 4. Organizacao: habilitar/reativar area do catalogo no escopo da sessao
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_multiarea_org_area_enable(
  p_session_id uuid,
  p_environment text,
  p_catalog_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_cat public.legal_area_catalog%ROWTYPE;
  v_area public.law_areas%ROWTYPE;
  v_id bigint;
  v_criada boolean := false;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF NOT (v_ctx.ctx_is_authorized_superadmin OR v_ctx.ctx_is_org_admin) THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF p_catalog_id IS NULL THEN
    RAISE EXCEPTION 'Item inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_cat FROM public.legal_area_catalog WHERE id = p_catalog_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item do catálogo não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_cat.state <> 'active' THEN
    RAISE EXCEPTION 'Área central inativa: não é possível habilitar.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_area FROM public.law_areas
  WHERE organization_id = v_ctx.ctx_org_id
    AND environment = v_ctx.ctx_environment
    AND catalog_area_id = p_catalog_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_area.is_enabled THEN
      RETURN jsonb_build_object('success', true, 'law_area_id', v_area.id,
                                'name', v_area.name, 'created', false, 'already_enabled', true);
    END IF;
    UPDATE public.law_areas
    SET is_enabled = true, updated_by = v_ctx.ctx_user_id
    WHERE id = v_area.id;
    v_id := v_area.id;
  ELSE
    BEGIN
      INSERT INTO public.law_areas
        (name, environment, organization_id, created_by, updated_by, is_enabled, catalog_area_id)
      VALUES
        (v_cat.name, v_ctx.ctx_environment, v_ctx.ctx_org_id,
         v_ctx.ctx_user_id, v_ctx.ctx_user_id, true, p_catalog_id)
      RETURNING id INTO v_id;
      v_criada := true;
    EXCEPTION WHEN unique_violation THEN
      -- Corrida: outro comando criou o vinculo entre o SELECT e o INSERT.
      SELECT * INTO v_area FROM public.law_areas
      WHERE organization_id = v_ctx.ctx_org_id
        AND environment = v_ctx.ctx_environment
        AND catalog_area_id = p_catalog_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE;
      END IF;
      UPDATE public.law_areas
      SET is_enabled = true, updated_by = v_ctx.ctx_user_id
      WHERE id = v_area.id;
      v_id := v_area.id;
    END;
  END IF;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('law_areas', v_id::text, 'multiarea_org_area_enabled', NULL,
     jsonb_build_object('catalog_id', p_catalog_id, 'law_area_id', v_id,
                        'created', v_criada, 'is_enabled', true),
     jsonb_build_array('is_enabled', 'catalog_area_id'),
     v_ctx.ctx_user_id, p_environment, v_ctx.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'law_area_id', v_id, 'created', v_criada,
                            'already_enabled', false);
END;
$function$;

-- ----------------------------------------------------------------------------
-- 5. Organizacao: desabilitar area (preserva dados, grants e historico)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_multiarea_org_area_disable(
  p_session_id uuid,
  p_environment text,
  p_law_area_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_area public.law_areas%ROWTYPE;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF NOT (v_ctx.ctx_is_authorized_superadmin OR v_ctx.ctx_is_org_admin) THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF p_law_area_id IS NULL OR p_law_area_id <= 0 THEN
    RAISE EXCEPTION 'Área inválida.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_area FROM public.law_areas WHERE id = p_law_area_id FOR UPDATE;
  IF NOT FOUND
     OR v_area.organization_id IS DISTINCT FROM v_ctx.ctx_org_id
     OR v_area.environment IS DISTINCT FROM v_ctx.ctx_environment THEN
    RAISE EXCEPTION 'Área não encontrada na organização e ambiente ativos.'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_area.is_enabled THEN
    RETURN jsonb_build_object('success', true, 'law_area_id', v_area.id,
                              'name', v_area.name, 'already_disabled', true);
  END IF;

  UPDATE public.law_areas
  SET is_enabled = false, updated_by = v_ctx.ctx_user_id
  WHERE id = v_area.id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('law_areas', v_area.id::text, 'multiarea_org_area_disabled',
     jsonb_build_object('is_enabled', true),
     jsonb_build_object('is_enabled', false),
     jsonb_build_array('is_enabled'),
     v_ctx.ctx_user_id, p_environment, v_ctx.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'law_area_id', v_area.id,
                            'name', v_area.name, 'already_disabled', false);
END;
$function$;

-- ----------------------------------------------------------------------------
-- 6. Acesso por area de um membro: substitui modo + grants em UMA chamada
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_multiarea_member_access_replace(
  p_session_id uuid,
  p_environment text,
  p_user_id bigint,
  p_access_mode text,
  p_law_area_ids bigint[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_membership_id uuid;
  v_mode text;
  v_ids bigint[];
  v_qtd integer;
  v_validas integer;
  v_alvo_super boolean := false;
  v_modo_antes text;
  v_ids_antes bigint[];
  v_qtd_antes integer;
  v_qtd_depois integer;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF NOT (v_ctx.ctx_is_authorized_superadmin OR v_ctx.ctx_is_org_admin) THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id <= 0 THEN
    RAISE EXCEPTION 'Membro inválido.' USING ERRCODE = '22023';
  END IF;

  v_mode := lower(btrim(coalesce(p_access_mode, '')));
  IF v_mode NOT IN ('all_enabled', 'selected') THEN
    RAISE EXCEPTION 'Modo de acesso inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT uo.id INTO v_membership_id
  FROM public.user_organizations uo
  WHERE uo.user_id = p_user_id
    AND uo.organization_id = v_ctx.ctx_org_id
    AND uo.is_active = true
  ORDER BY uo.is_default DESC, uo.created_at
  LIMIT 1;
  IF v_membership_id IS NULL THEN
    RAISE EXCEPTION 'Membro não encontrado na organização ativa.' USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(u.is_superadmin, false) INTO v_alvo_super
  FROM public.users u WHERE u.id = p_user_id;
  IF v_alvo_super AND NOT v_ctx.ctx_is_superadmin THEN
    RAISE EXCEPTION 'Somente superadministradores administram acesso de superadministradores.'
      USING ERRCODE = '42501';
  END IF;

  IF v_mode = 'selected' THEN
    SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}')
      INTO v_ids
    FROM unnest(coalesce(p_law_area_ids, '{}')) AS x
    WHERE x IS NOT NULL;
    v_qtd := coalesce(array_length(v_ids, 1), 0);
    IF v_qtd > 100 THEN
      RAISE EXCEPTION 'Quantidade de áreas excedida.' USING ERRCODE = '22023';
    END IF;
    SELECT count(*) INTO v_validas
    FROM public.law_areas la
    JOIN public.legal_area_catalog c ON c.id = la.catalog_area_id
    WHERE la.id = ANY(v_ids)
      AND la.organization_id = v_ctx.ctx_org_id
      AND la.environment = v_ctx.ctx_environment
      AND la.is_enabled = true
      AND c.state = 'active';
    IF v_validas <> v_qtd THEN
      RAISE EXCEPTION 'Uma ou mais áreas não estão disponíveis para concessão.'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    -- all_enabled e derivado das areas habilitadas; nao materializar grants.
    v_ids := '{}';
  END IF;

  SELECT omaa.access_mode INTO v_modo_antes
  FROM public.organization_member_area_access omaa
  WHERE omaa.membership_id = v_membership_id
  FOR UPDATE;

  SELECT count(*), coalesce(array_agg(g.law_area_id ORDER BY g.law_area_id), '{}')
    INTO v_qtd_antes, v_ids_antes
  FROM public.organization_member_area_grants g
  WHERE g.membership_id = v_membership_id;

  INSERT INTO public.organization_member_area_access
    (membership_id, organization_id, access_mode, created_by, updated_by)
  VALUES
    (v_membership_id, v_ctx.ctx_org_id, v_mode, v_ctx.ctx_user_id, v_ctx.ctx_user_id)
  ON CONFLICT (membership_id) DO UPDATE
  SET access_mode = EXCLUDED.access_mode,
      updated_by = EXCLUDED.updated_by,
      updated_at = now();

  DELETE FROM public.organization_member_area_grants g
  WHERE g.membership_id = v_membership_id
    AND NOT (g.law_area_id = ANY(v_ids));

  INSERT INTO public.organization_member_area_grants
    (membership_id, organization_id, law_area_id, environment, granted_by)
  SELECT v_membership_id, v_ctx.ctx_org_id, x, v_ctx.ctx_environment, v_ctx.ctx_user_id
  FROM unnest(v_ids) AS x
  WHERE NOT EXISTS (
    SELECT 1 FROM public.organization_member_area_grants g
    WHERE g.membership_id = v_membership_id AND g.law_area_id = x
  );

  SELECT count(*) INTO v_qtd_depois
  FROM public.organization_member_area_grants g
  WHERE g.membership_id = v_membership_id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('organization_member_area_access', v_membership_id::text,
     'multiarea_member_access_replaced',
     jsonb_build_object('access_mode', v_modo_antes, 'granted_area_ids', v_ids_antes),
     jsonb_build_object('access_mode', v_mode, 'granted_area_ids', v_ids,
                        'granted_count', v_qtd_depois),
     jsonb_build_array('access_mode', 'grants'),
     v_ctx.ctx_user_id, p_environment, v_ctx.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'user_id', p_user_id,
                            'access_mode', v_mode,
                            'granted_count', v_qtd_depois,
                            'previous_mode', v_modo_antes,
                            'previous_granted_count', v_qtd_antes);
END;
$function$;

-- ----------------------------------------------------------------------------
-- ACL: nenhuma funcao executavel por PUBLIC/anon/authenticated.
-- service_role executa somente as 6 APIs; o contexto interno e so do owner.
-- ----------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON FUNCTION public._app_multiarea_context(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_catalog_create(uuid, text, text, text, text, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_catalog_update(uuid, text, uuid, text, text, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_catalog_deactivate(uuid, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_org_area_enable(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_org_area_disable(uuid, text, bigint)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_multiarea_member_access_replace(uuid, text, bigint, text, bigint[])
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.app_multiarea_catalog_create(uuid, text, text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_multiarea_catalog_update(uuid, text, uuid, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_multiarea_catalog_deactivate(uuid, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_multiarea_org_area_enable(uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_multiarea_org_area_disable(uuid, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_multiarea_member_access_replace(uuid, text, bigint, text, bigint[]) TO service_role;

COMMIT;
