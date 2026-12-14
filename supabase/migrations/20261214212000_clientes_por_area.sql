-- ============================================================================
-- 005 / CLIENTES POR AREA / LEITURA DE SECOES + GESTAO DE DEFINICOES DE CAMPOS
-- ============================================================================
-- Nova migration, posterior a 004. Nao reaplica 002/003/004.
--
-- Funcoes:
--   * _app_client_area_field_scope  (interna: sessao + area + permissao)
--   * app_client_area_sections      (leitura das secoes autorizadas do cliente)
--   * app_client_area_definition_save / activate / retire / dependencies / delete
--
-- Autorizacao (central):
--   * admin da organizacao ativa e superadmin autorizado (id 1/2) gerenciam
--     definicoes da area no escopo da sessao;
--   * demais usuarios somente com acesso a area E a permissao
--     clients.fields.manage;
--   * editar VALORES de cliente continua exigindo acesso a area E
--     clients.update (app_replace_client_area_fields, ja existente).
--
-- ACL: EXECUTE apenas para service_role (revogado de PUBLIC/anon/authenticated).
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, extensions;

-- Permissao especifica de gestao de campos (nao concedida automaticamente).
INSERT INTO public.permissions (slug, description)
SELECT 'clients.fields.manage', 'Gerenciar definições de campos personalizados por área de cliente'
WHERE NOT EXISTS (SELECT 1 FROM public.permissions p WHERE p.slug = 'clients.fields.manage');

-- ----------------------------------------------------------------------------
-- Contexto interno: area no escopo da sessao + regra central de gestao.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._app_client_area_field_scope(
  p_session_id uuid,
  p_environment text,
  p_law_area_id bigint
)
RETURNS TABLE (
  ctx_user_id bigint,
  ctx_org_id uuid,
  ctx_environment text,
  ctx_is_authorized_superadmin boolean,
  ctx_is_org_admin boolean,
  pode_gerir boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_area public.law_areas%ROWTYPE;
  v_pode boolean;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);

  IF p_law_area_id IS NULL OR p_law_area_id <= 0 THEN
    RAISE EXCEPTION 'Área inválida.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_area FROM public.law_areas la
  WHERE la.id = p_law_area_id
    AND la.organization_id = v_ctx.ctx_org_id
    AND la.environment = v_ctx.ctx_environment;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Área não encontrada na organização e ambiente ativos.' USING ERRCODE = 'P0002';
  END IF;
  IF v_area.is_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Área desabilitada nesta organização/ambiente.' USING ERRCODE = '22023';
  END IF;

  v_pode := v_ctx.ctx_is_authorized_superadmin OR v_ctx.ctx_is_org_admin;
  IF NOT v_pode
     AND coalesce(public.user_can_for(v_ctx.ctx_user_id, v_ctx.ctx_org_id, 'clients.fields.manage'), false) THEN
    v_pode := EXISTS (
        SELECT 1 FROM public.organization_member_area_access omaa
        WHERE omaa.membership_id = v_ctx.ctx_membership_id
          AND omaa.organization_id = v_ctx.ctx_org_id
          AND omaa.access_mode = 'all_enabled')
      OR EXISTS (
        SELECT 1 FROM public.organization_member_area_grants g
        WHERE g.membership_id = v_ctx.ctx_membership_id
          AND g.organization_id = v_ctx.ctx_org_id
          AND g.environment = v_ctx.ctx_environment
          AND g.law_area_id = p_law_area_id);
  END IF;

  ctx_user_id := v_ctx.ctx_user_id;
  ctx_org_id := v_ctx.ctx_org_id;
  ctx_environment := v_ctx.ctx_environment;
  ctx_is_authorized_superadmin := v_ctx.ctx_is_authorized_superadmin;
  ctx_is_org_admin := v_ctx.ctx_is_org_admin;
  pode_gerir := v_pode;
  RETURN NEXT;
END;
$function$;

-- ----------------------------------------------------------------------------
-- Leitura: secoes do cliente autorizadas (nunca credenciais/inssPassword).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_client_area_sections(
  p_session_id uuid,
  p_environment text,
  p_client_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_client public.clients%ROWTYPE;
  v_can_update boolean := false;
  v_areas jsonb := '[]'::jsonb;
  v_area record;
  v_acesso_area boolean;
  v_perfil uuid;
  v_campos jsonb;
  v_visiveis integer := 0;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF p_client_id IS NULL OR p_client_id <= 0 THEN
    RAISE EXCEPTION 'Cliente inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_client FROM public.clients c
  WHERE c.id = p_client_id
    AND c.organization_id = v_ctx.ctx_org_id
    AND c.environment = v_ctx.ctx_environment;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT coalesce(public.user_can_for(v_ctx.ctx_user_id, v_ctx.ctx_org_id, 'clients.read'), false) THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  v_can_update := coalesce(public.user_can_for(v_ctx.ctx_user_id, v_ctx.ctx_org_id, 'clients.update'), false);

  FOR v_area IN
    SELECT la.id, la.name, c.code AS catalog_code, c.state AS catalog_state, c.display_order
    FROM public.law_areas la
    JOIN public.legal_area_catalog c ON c.id = la.catalog_area_id
    WHERE la.organization_id = v_ctx.ctx_org_id
      AND la.environment = v_ctx.ctx_environment
      AND la.is_enabled = true
    ORDER BY c.display_order, la.name
  LOOP
    v_acesso_area := v_ctx.ctx_is_authorized_superadmin OR v_ctx.ctx_is_org_admin;
    IF NOT v_acesso_area THEN
      v_acesso_area := EXISTS (
          SELECT 1 FROM public.organization_member_area_access omaa
          WHERE omaa.membership_id = v_ctx.ctx_membership_id
            AND omaa.organization_id = v_ctx.ctx_org_id
            AND omaa.access_mode = 'all_enabled')
        OR EXISTS (
          SELECT 1 FROM public.organization_member_area_grants g
          WHERE g.membership_id = v_ctx.ctx_membership_id
            AND g.organization_id = v_ctx.ctx_org_id
            AND g.environment = v_ctx.ctx_environment
            AND g.law_area_id = v_area.id);
    END IF;
    IF NOT v_acesso_area THEN
      CONTINUE;
    END IF;

    IF v_client.area_visibility_mode = 'selected_areas' AND NOT EXISTS (
      SELECT 1 FROM public.client_area_visibility vis
      WHERE vis.client_id = v_client.id
        AND vis.organization_id = v_ctx.ctx_org_id
        AND vis.environment = v_ctx.ctx_environment
        AND vis.law_area_id = v_area.id
    ) THEN
      CONTINUE;
    END IF;
    v_visiveis := v_visiveis + 1;

    SELECT p.id INTO v_perfil
    FROM public.client_area_profiles p
    WHERE p.client_id = v_client.id
      AND p.organization_id = v_ctx.ctx_org_id
      AND p.environment = v_ctx.ctx_environment
      AND p.law_area_id = v_area.id;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'definition_id', d.id,
        'field_key', d.field_key,
        'label', d.label,
        'value_type', d.value_type,
        'cardinality', d.cardinality,
        'is_required', d.is_required,
        'options', d.options,
        'can_update', d.can_update,
        'values', coalesce((
          SELECT jsonb_agg(
            CASE
              WHEN vv.value_text IS NOT NULL THEN to_jsonb(vv.value_text)
              WHEN vv.value_number IS NOT NULL THEN to_jsonb(vv.value_number)
              WHEN vv.value_date IS NOT NULL THEN to_jsonb(vv.value_date)
              WHEN vv.value_boolean IS NOT NULL THEN to_jsonb(vv.value_boolean)
              ELSE vv.value_jsonb
            END ORDER BY vv.ordinal)
          FROM public.client_area_field_values vv
          WHERE vv.profile_id = v_perfil
            AND vv.field_definition_id = d.id
            AND vv.organization_id = v_ctx.ctx_org_id
            AND vv.environment = v_ctx.ctx_environment
            AND vv.law_area_id = v_area.id
            AND vv.group_instance_id IS NULL
        ), '[]'::jsonb)
      ) ORDER BY d.label), '[]'::jsonb)
    INTO v_campos
    FROM (
      SELECT d0.* FROM public.client_area_field_definitions d0
      WHERE d0.organization_id = v_ctx.ctx_org_id
        AND d0.environment = v_ctx.ctx_environment
        AND d0.law_area_id = v_area.id
        AND d0.state = 'active'
        AND d0.can_read = true
        AND d0.deleted_at IS NULL
        AND d0.value_type <> 'secret'
        AND d0.sensitivity <> 'credential'
      ORDER BY d0.label
      LIMIT 200
    ) d;

    v_areas := v_areas || jsonb_build_array(jsonb_build_object(
      'law_area_id', v_area.id,
      'law_area_name', v_area.name,
      'catalog_code', v_area.catalog_code,
      'catalog_state', v_area.catalog_state,
      'profile_id', v_perfil,
      'can_manage_fields', (v_ctx.ctx_is_authorized_superadmin OR v_ctx.ctx_is_org_admin
        OR (v_acesso_area AND coalesce(public.user_can_for(v_ctx.ctx_user_id, v_ctx.ctx_org_id, 'clients.fields.manage'), false))),
      'can_update_values', (v_acesso_area AND v_can_update),
      'fields', v_campos
    ));
  END LOOP;

  IF v_client.area_visibility_mode = 'selected_areas' AND v_visiveis = 0 THEN
    RAISE EXCEPTION 'Cliente fora do escopo autorizado.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'client', jsonb_build_object(
      'id', v_client.id,
      'name', v_client.name,
      'environment', v_client.environment,
      'area_visibility_mode', v_client.area_visibility_mode),
    'can_update', v_can_update,
    'sections', v_areas);
END;
$function$;

-- ----------------------------------------------------------------------------
-- Definicoes: criar/editar (draft) - codigo do campo imutavel.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_client_area_definition_save(
  p_session_id uuid,
  p_environment text,
  p_definition_id uuid,
  p_law_area_id bigint,
  p_field_key text,
  p_label text,
  p_value_type text,
  p_cardinality text,
  p_is_required boolean,
  p_options jsonb,
  p_validation jsonb,
  p_searchable boolean,
  p_search_mode text,
  p_sensitivity text,
  p_can_read boolean,
  p_can_update boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_scope record;
  v_def public.client_area_field_definitions%ROWTYPE;
  v_key text := lower(btrim(coalesce(p_field_key, '')));
  v_label text := btrim(coalesce(p_label, ''));
  v_type text := lower(btrim(coalesce(p_value_type, '')));
  v_card text := lower(btrim(coalesce(p_cardinality, 'single')));
  v_options jsonb := coalesce(p_options, '[]'::jsonb);
  v_validation jsonb := coalesce(p_validation, '{}'::jsonb);
  v_search boolean := coalesce(p_searchable, false);
  v_search_mode text := nullif(lower(btrim(coalesce(p_search_mode, ''))), '');
  v_sensitivity text := lower(btrim(coalesce(p_sensitivity, 'ordinary')));
  v_id uuid;
  v_version integer;
BEGIN
  SELECT * INTO v_scope FROM public._app_client_area_field_scope(p_session_id, p_environment, p_law_area_id);
  IF NOT v_scope.pode_gerir THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;

  IF v_key !~ '^[a-z][a-z0-9_]{1,62}$' THEN
    RAISE EXCEPTION 'Chave do campo inválida (minúsculas, números e _).' USING ERRCODE = '22023';
  END IF;
  IF length(v_label) < 1 OR length(v_label) > 120 THEN
    RAISE EXCEPTION 'Rótulo deve ter entre 1 e 120 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF v_type NOT IN ('text', 'number', 'date', 'boolean', 'option', 'multi_option') THEN
    RAISE EXCEPTION 'Tipo de campo indisponível nesta entrega.' USING ERRCODE = '22023';
  END IF;
  IF v_card NOT IN ('single', 'multiple') THEN
    RAISE EXCEPTION 'Cardinalidade indisponível nesta entrega (grupos repetíveis ficam para etapa própria).'
      USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_options) <> 'array' OR jsonb_array_length(v_options) > 100
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_options) o WHERE jsonb_typeof(o) <> 'string') THEN
    RAISE EXCEPTION 'Opções inválidas.' USING ERRCODE = '22023';
  END IF;
  IF v_type IN ('option', 'multi_option') AND jsonb_array_length(v_options) = 0 THEN
    RAISE EXCEPTION 'Campos de opção exigem ao menos uma opção.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_validation) <> 'object' THEN
    RAISE EXCEPTION 'Validação inválida.' USING ERRCODE = '22023';
  END IF;
  IF v_search AND v_search_mode IS NULL THEN
    v_search_mode := 'contains';
  END IF;
  IF v_search_mode IS NOT NULL AND v_search_mode NOT IN ('exact', 'prefix', 'contains') THEN
    RAISE EXCEPTION 'Modo de busca inválido.' USING ERRCODE = '22023';
  END IF;
  IF NOT v_search THEN
    v_search_mode := NULL;
  END IF;
  IF v_sensitivity NOT IN ('ordinary', 'personal', 'sensitive', 'financial') THEN
    RAISE EXCEPTION 'Sensibilidade indisponível nesta entrega.' USING ERRCODE = '22023';
  END IF;
  IF v_sensitivity NOT IN ('ordinary', 'personal') AND v_search THEN
    RAISE EXCEPTION 'Campos sensíveis não podem ser pesquisáveis.' USING ERRCODE = '22023';
  END IF;

  IF p_definition_id IS NULL THEN
    INSERT INTO public.client_area_field_definitions
      (organization_id, environment, law_area_id, field_key, label, value_type, cardinality,
       is_required, options, validation, searchable, search_mode, sensitivity,
       can_read, can_update, state, version, created_by, updated_by)
    VALUES
      (v_scope.ctx_org_id, v_scope.ctx_environment, p_law_area_id, v_key, v_label, v_type, v_card,
       coalesce(p_is_required, false), v_options, v_validation, v_search, v_search_mode, v_sensitivity,
       coalesce(p_can_read, false), coalesce(p_can_update, false), 'draft', 1,
       v_scope.ctx_user_id, v_scope.ctx_user_id)
    RETURNING id, version INTO v_id, v_version;

    INSERT INTO public.audit_logs
      (table_name, record_id, action, old_data, new_data, changed_fields,
       performed_by, environment, organization_id, session_id)
    VALUES
      ('client_area_field_definitions', v_id::text, 'multiarea_definition_created', NULL,
       jsonb_build_object('law_area_id', p_law_area_id, 'field_key', v_key, 'label', v_label,
                          'value_type', v_type, 'cardinality', v_card, 'state', 'draft'),
       jsonb_build_array('field_key', 'label', 'value_type', 'cardinality'),
       v_scope.ctx_user_id, p_environment, v_scope.ctx_org_id, p_session_id);
  ELSE
    SELECT * INTO v_def FROM public.client_area_field_definitions d
    WHERE d.id = p_definition_id
      AND d.organization_id = v_scope.ctx_org_id
      AND d.environment = v_scope.ctx_environment
      AND d.law_area_id = p_law_area_id
    FOR UPDATE;
    IF NOT FOUND OR v_def.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Definição não encontrada.' USING ERRCODE = 'P0002';
    END IF;
    IF v_def.state = 'retired' THEN
      RAISE EXCEPTION 'Definição retirada não pode ser editada.' USING ERRCODE = '22023';
    END IF;
    IF v_key <> v_def.field_key THEN
      RAISE EXCEPTION 'A chave do campo é imutável após a criação.' USING ERRCODE = '22023';
    END IF;
    IF v_def.state = 'active' AND (
       v_type <> v_def.value_type OR v_card <> v_def.cardinality OR
       v_options <> v_def.options OR coalesce(p_is_required, false) <> v_def.is_required OR
       v_sensitivity <> v_def.sensitivity) THEN
      RAISE EXCEPTION 'Campo ativo: tipo, cardinalidade, opções, obrigatoriedade e sensibilidade não podem mudar; versione em um novo campo.'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.client_area_field_definitions
    SET label = v_label, value_type = v_type, cardinality = v_card,
        is_required = coalesce(p_is_required, false), options = v_options, validation = v_validation,
        searchable = v_search, search_mode = v_search_mode, sensitivity = v_sensitivity,
        can_read = coalesce(p_can_read, false), can_update = coalesce(p_can_update, false),
        version = v_def.version + 1, updated_by = v_scope.ctx_user_id, updated_at = now()
    WHERE id = p_definition_id;
    v_id := p_definition_id;
    v_version := v_def.version + 1;

    INSERT INTO public.audit_logs
      (table_name, record_id, action, old_data, new_data, changed_fields,
       performed_by, environment, organization_id, session_id)
    VALUES
      ('client_area_field_definitions', v_id::text, 'multiarea_definition_updated',
       jsonb_build_object('label', v_def.label, 'value_type', v_def.value_type,
                          'cardinality', v_def.cardinality, 'state', v_def.state, 'version', v_def.version),
       jsonb_build_object('label', v_label, 'value_type', v_type, 'cardinality', v_card,
                          'state', v_def.state, 'version', v_version),
       jsonb_build_array('label', 'value_type', 'cardinality', 'options', 'searchable', 'flags'),
       v_scope.ctx_user_id, p_environment, v_scope.ctx_org_id, p_session_id);
  END IF;

  RETURN jsonb_build_object('success', true, 'id', v_id, 'field_key', v_key, 'version', v_version);
END;
$function$;

-- ----------------------------------------------------------------------------
-- Definicoes: ativar (draft -> active) apos validacao.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_client_area_definition_activate(
  p_session_id uuid,
  p_environment text,
  p_definition_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_def public.client_area_field_definitions%ROWTYPE;
  v_scope record;
BEGIN
  IF p_definition_id IS NULL THEN
    RAISE EXCEPTION 'Definição inválida.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_def FROM public.client_area_field_definitions d
  WHERE d.id = p_definition_id FOR UPDATE;
  IF NOT FOUND OR v_def.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Definição não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_scope FROM public._app_client_area_field_scope(p_session_id, p_environment, v_def.law_area_id);
  IF NOT v_scope.pode_gerir THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF v_def.state <> 'draft' THEN
    RAISE EXCEPTION 'Somente definições em rascunho podem ser ativadas.' USING ERRCODE = '22023';
  END IF;
  IF v_def.value_type IN ('option', 'multi_option') AND jsonb_array_length(v_def.options) = 0 THEN
    RAISE EXCEPTION 'Campos de opção exigem ao menos uma opção.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.client_area_field_definitions
  SET state = 'active', version = v_def.version + 1,
      updated_by = v_scope.ctx_user_id, updated_at = now()
  WHERE id = p_definition_id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('client_area_field_definitions', p_definition_id::text, 'multiarea_definition_activated',
     jsonb_build_object('state', 'draft', 'version', v_def.version),
     jsonb_build_object('state', 'active', 'version', v_def.version + 1),
     jsonb_build_array('state'), v_scope.ctx_user_id, p_environment,
     v_scope.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'id', p_definition_id, 'state', 'active',
                            'version', v_def.version + 1);
END;
$function$;

-- ----------------------------------------------------------------------------
-- Definicoes: retirada logica com motivo (preserva valores e auditoria).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_client_area_definition_retire(
  p_session_id uuid,
  p_environment text,
  p_definition_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_def public.client_area_field_definitions%ROWTYPE;
  v_scope record;
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF p_definition_id IS NULL THEN
    RAISE EXCEPTION 'Definição inválida.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_def FROM public.client_area_field_definitions d
  WHERE d.id = p_definition_id FOR UPDATE;
  IF NOT FOUND OR v_def.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Definição não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_scope FROM public._app_client_area_field_scope(p_session_id, p_environment, v_def.law_area_id);
  IF NOT v_scope.pode_gerir THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF v_def.state = 'retired' THEN
    RAISE EXCEPTION 'Definição já está retirada.' USING ERRCODE = '22023';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 300 THEN
    RAISE EXCEPTION 'Motivo da retirada deve ter entre 5 e 300 caracteres.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.client_area_field_definitions
  SET state = 'retired', retired_by = v_scope.ctx_user_id, retired_at = now(),
      retirement_reason = v_reason, version = v_def.version + 1,
      updated_by = v_scope.ctx_user_id, updated_at = now()
  WHERE id = p_definition_id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('client_area_field_definitions', p_definition_id::text, 'multiarea_definition_retired',
     jsonb_build_object('state', v_def.state, 'version', v_def.version),
     jsonb_build_object('state', 'retired', 'version', v_def.version + 1, 'retirement_reason', v_reason),
     jsonb_build_array('state', 'retired_by', 'retired_at', 'retirement_reason'),
     v_scope.ctx_user_id, p_environment, v_scope.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'id', p_definition_id, 'state', 'retired');
END;
$function$;

-- ----------------------------------------------------------------------------
-- Definicoes: dependencias antes de exclusao definitiva (contagens apenas).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_client_area_definition_dependencies(
  p_session_id uuid,
  p_environment text,
  p_definition_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_def public.client_area_field_definitions%ROWTYPE;
  v_scope record;
  v_valores integer;
  v_auditoria integer;
  v_grupos integer;
BEGIN
  IF p_definition_id IS NULL THEN
    RAISE EXCEPTION 'Definição inválida.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_def FROM public.client_area_field_definitions d WHERE d.id = p_definition_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Definição não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_scope FROM public._app_client_area_field_scope(p_session_id, p_environment, v_def.law_area_id);
  IF NOT v_scope.pode_gerir THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::int INTO v_valores FROM public.client_area_field_values v
  WHERE v.field_definition_id = p_definition_id;
  SELECT count(*)::int INTO v_auditoria FROM public.client_area_field_audit a
  WHERE a.field_definition_id = p_definition_id;
  SELECT count(*)::int INTO v_grupos FROM public.client_area_field_groups g
  WHERE g.law_area_id = v_def.law_area_id
    AND v_def.group_key IS NOT NULL AND g.group_key = v_def.group_key;

  RETURN jsonb_build_object('success', true, 'definition_id', p_definition_id,
    'state', v_def.state,
    'values', v_valores, 'audit', v_auditoria, 'groups', v_grupos,
    'can_delete', (v_valores + v_auditoria + v_grupos) = 0);
END;
$function$;

-- ----------------------------------------------------------------------------
-- Definicoes: exclusao definitiva (SOMENTE superadmin autorizado, sem deps).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_client_area_definition_delete(
  p_session_id uuid,
  p_environment text,
  p_definition_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_ctx record;
  v_def public.client_area_field_definitions%ROWTYPE;
  v_valores integer;
  v_auditoria integer;
  v_grupos integer;
BEGIN
  SELECT * INTO v_ctx FROM public._app_multiarea_context(p_session_id, p_environment);
  IF NOT v_ctx.ctx_is_authorized_superadmin THEN
    RAISE EXCEPTION 'Acesso negado.' USING ERRCODE = '42501';
  END IF;
  IF p_definition_id IS NULL THEN
    RAISE EXCEPTION 'Definição inválida.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_def FROM public.client_area_field_definitions d
  WHERE d.id = p_definition_id
    AND d.organization_id = v_ctx.ctx_org_id
    AND d.environment = v_ctx.ctx_environment
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Definição não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(*)::int INTO v_valores FROM public.client_area_field_values v WHERE v.field_definition_id = p_definition_id;
  SELECT count(*)::int INTO v_auditoria FROM public.client_area_field_audit a WHERE a.field_definition_id = p_definition_id;
  SELECT count(*)::int INTO v_grupos FROM public.client_area_field_groups g
  WHERE g.law_area_id = v_def.law_area_id AND v_def.group_key IS NOT NULL AND g.group_key = v_def.group_key;

  IF (v_valores + v_auditoria + v_grupos) > 0 THEN
    RAISE EXCEPTION 'Definição possui dependências (valores=%, auditoria=%, grupos=%); use a retirada lógica.',
      v_valores, v_auditoria, v_grupos USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.client_area_field_definitions WHERE id = p_definition_id;

  INSERT INTO public.audit_logs
    (table_name, record_id, action, old_data, new_data, changed_fields,
     performed_by, environment, organization_id, session_id)
  VALUES
    ('client_area_field_definitions', p_definition_id::text, 'multiarea_definition_deleted',
     jsonb_build_object('field_key', v_def.field_key, 'label', v_def.label, 'state', v_def.state),
     NULL, jsonb_build_array('excluida'),
     v_ctx.ctx_user_id, p_environment, v_ctx.ctx_org_id, p_session_id);

  RETURN jsonb_build_object('success', true, 'id', p_definition_id, 'deleted', true);
END;
$function$;

-- ----------------------------------------------------------------------------
-- ACL: nenhuma funcao executavel por PUBLIC/anon/authenticated.
-- service_role executa as 6 APIs; o contexto interno e somente do owner.
-- ----------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON FUNCTION public._app_client_area_field_scope(uuid, text, bigint)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_sections(uuid, text, bigint)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_save(uuid, text, uuid, bigint, text, text, text, text, boolean, jsonb, jsonb, boolean, text, text, boolean, boolean)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_activate(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_retire(uuid, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_dependencies(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON FUNCTION public.app_client_area_definition_delete(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.app_client_area_sections(uuid, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_client_area_definition_save(uuid, text, uuid, bigint, text, text, text, text, boolean, jsonb, jsonb, boolean, text, text, boolean, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_client_area_definition_activate(uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_client_area_definition_retire(uuid, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_client_area_definition_dependencies(uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_client_area_definition_delete(uuid, text, uuid) TO service_role;

COMMIT;
