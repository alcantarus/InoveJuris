-- ============================================================================
-- FUNDACAO MULTIAREA - ESTRUTURA (blocos PASSO 1..4)
-- APLICADO NO BANCO EM 14/12/2026 (19:47 UTC); NAO EXECUTAR NOVAMENTE NO BANCO ATUAL.
-- ============================================================================
-- Registro fiel do SQL executado no projeto Supabase inovejuris
-- (jlhxzqsgmudkbjkynqdl). O corpo abaixo e byte a byte igual ao draft
-- 002-fundacao-multiarea-migration.sql.draft executado. sha256 do corpo:
--   22430747282a80622f9b637d17168c68e09c0667417044a09c45eea7388761a4
-- Cada bloco BEGIN/COMMIT foi executado como uma transacao independente,
-- com pos-check por bloco (lock_timeout=5s, statement_timeout=60s).
-- Evidencias: docs/architecture/multiarea/manifesto-aplicacao-20261214.md
-- Conferencia read-only do banco vivo: scripts/multiarea/checar-drift-multiarea.cjs
-- ============================================================================
-- ============================================================================
-- 002 / FUNDACAO MULTIAREA / MIGRATION DRAFT — NAO EXECUTAR
-- ============================================================================
-- Base: dc36566 / snapshot 2026-12-14 / PostgreSQL 17.6.
-- DDL ADITIVO. NAO move nem apaga clients.inssPassword.
-- NAO aplicar sem:
--   1) rodar 002-fundacao-multiarea-precheck.sql e confirmar o esperado
--      (inclui a fotografia das 17 areas e a matriz de 12 itens);
--   2) revisao do responsavel (decisoes da secao 5 do plano encerradas);
--   3) ensaio integral com fixtures sinteticas e ROLLBACK (migration + seed);
--   4) backup comprovado e recuperavel (decrypt + restore conferidos) e janela;
--   5) seed/vínculo aprovados, executados por 002-fundacao-multiarea-seed.sql
--      em transacao unica, separados desta migration estrutural.
--
-- Cada bloco "PASSO" pode ser executado em transacao propria.
-- Default privileges do banco concedem ALL a anon/authenticated/service_role
-- em tabelas novas; os REVOKEs abaixo sao obrigatorios, nao opcionais.
-- ============================================================================

-- ============================================================================
-- PASSO 1 — alvos de FK composta e colunas de escopo
-- ============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, extensions;

-- 1.1 Catalogo central de areas de atuacao.
-- Identidade do produto, sem organizacao/ambiente. law_areas continua sendo
-- a area habilitada por organizacao + ambiente e aponta para este catalogo.
CREATE TABLE public.legal_area_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  description text,
  state text NOT NULL DEFAULT 'active',
  display_order integer NOT NULL DEFAULT 0,
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deactivated_by bigint,
  deactivated_at timestamptz,
  deactivation_reason text,
  CONSTRAINT lac_code_format_ck
    CHECK (code = lower(btrim(code)) AND code ~ '^[a-z][a-z0-9_]{2,62}$'),
  CONSTRAINT lac_code_uq UNIQUE (code),
  CONSTRAINT lac_name_len_ck
    CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  CONSTRAINT lac_description_len_ck
    CHECK (description IS NULL OR length(btrim(description)) BETWEEN 1 AND 1000),
  CONSTRAINT lac_state_ck
    CHECK (state IN ('active', 'inactive')),
  CONSTRAINT lac_display_order_ck
    CHECK (display_order >= 0),
  CONSTRAINT lac_deactivation_ck
    CHECK ((state = 'active'
            AND deactivated_at IS NULL
            AND deactivated_by IS NULL
            AND deactivation_reason IS NULL)
        OR (state = 'inactive'
            AND deactivated_at IS NOT NULL
            AND deactivated_by IS NOT NULL
            AND deactivation_reason IS NOT NULL
            AND length(btrim(deactivation_reason)) BETWEEN 1 AND 500)),
  CONSTRAINT lac_created_by_fk FOREIGN KEY (created_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT lac_updated_by_fk FOREIGN KEY (updated_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT lac_deactivated_by_fk FOREIGN KEY (deactivated_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

COMMENT ON TABLE public.legal_area_catalog IS
  'Catalogo central de areas de atuacao do produto (Configuracoes > Areas de Atuacao). Nao pertence a organizacao nem a ambiente.';

COMMENT ON COLUMN public.legal_area_catalog.code IS
  'Codigo interno estavel. Nao e derivado automaticamente do nome e nao pode ser alterado depois da criacao.';

COMMENT ON COLUMN public.legal_area_catalog.name IS
  'Nome exibido. Pode ser alterado sem mudar a identidade central (id/code).';

CREATE UNIQUE INDEX lac_name_normalized_uq
  ON public.legal_area_catalog (lower(btrim(name)));

CREATE INDEX lac_active_order_idx
  ON public.legal_area_catalog (display_order, name)
  WHERE state = 'active';

-- A identidade central nao pode ser reescrita por UPDATE acidental.
CREATE FUNCTION public.legal_area_catalog_keep_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.code IS DISTINCT FROM OLD.code
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Identidade do catalogo de areas e imutavel.'
      USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.legal_area_catalog_keep_identity()
  OWNER TO postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.legal_area_catalog_keep_identity()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER lac_identity_immutable_trg
  BEFORE UPDATE ON public.legal_area_catalog
  FOR EACH ROW EXECUTE FUNCTION public.legal_area_catalog_keep_identity();

ALTER TABLE public.legal_area_catalog ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.legal_area_catalog
  FROM PUBLIC, anon, authenticated, service_role;

-- O catalogo e dado de referencia global (sem organizacao/ambiente e sem dado
-- pessoal). Leitura liberada para `authenticated`; escrita continua apenas via
-- API de servidor com `service_role` e checagem de superadmin na rota.
GRANT SELECT ON TABLE public.legal_area_catalog TO authenticated, service_role;

CREATE POLICY lac_authenticated_read
  ON public.legal_area_catalog
  FOR SELECT
  TO authenticated
  USING (true);

-- 1.2 Vinculo da area habilitada ao catalogo central.
-- A coluna nasce anulavel: nenhum backfill automatico nesta migration.
-- NOT NULL fica para etapa posterior, depois do mapeamento aprovado.
ALTER TABLE public.law_areas
  ADD COLUMN catalog_area_id uuid;

ALTER TABLE public.law_areas
  ADD CONSTRAINT law_areas_catalog_area_fk
  FOREIGN KEY (catalog_area_id)
  REFERENCES public.legal_area_catalog (id)
  ON DELETE RESTRICT;

-- Uma area habilitada por organizacao + ambiente para cada item do catalogo.
CREATE UNIQUE INDEX law_areas_catalog_scope_uq
  ON public.law_areas (organization_id, environment, catalog_area_id)
  WHERE catalog_area_id IS NOT NULL;

COMMENT ON COLUMN public.law_areas.catalog_area_id IS
  'Item do catalogo central que esta area habilitada representa. Nulo durante a transicao; sem backfill automatico.';

-- 1.3 Indices unicos tecnicos para as FKs compostas.
-- id ja e PK; o indice composto existe para permitir tenant + ambiente na FK.
-- Tabelas pequenas no snapshot (115 / 17 / 6 linhas estimadas).
CREATE UNIQUE INDEX clients_id_org_env_uq
  ON public.clients (id, organization_id, environment);

CREATE UNIQUE INDEX law_areas_id_org_env_uq
  ON public.law_areas (id, organization_id, environment);

CREATE UNIQUE INDEX user_organizations_id_org_uq
  ON public.user_organizations (id, organization_id);

-- 1.4 Desabilitar area sem apagar historico.
ALTER TABLE public.law_areas
  ADD COLUMN is_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.law_areas.is_enabled IS
  'Area habilitada para novos vinculos/casos. Desabilitar preserva historico e consulta.';

-- 1.5 Visibilidade do cliente por area: todas por padrao.
ALTER TABLE public.clients
  ADD COLUMN area_visibility_mode text NOT NULL DEFAULT 'all_areas';

ALTER TABLE public.clients
  ADD CONSTRAINT clients_area_visibility_mode_ck
  CHECK (area_visibility_mode IN ('all_areas', 'selected_areas')) NOT VALID;

ALTER TABLE public.clients
  VALIDATE CONSTRAINT clients_area_visibility_mode_ck;

COMMENT ON COLUMN public.clients.area_visibility_mode IS
  'all_areas = ficha visivel em todas as areas; selected_areas = somente areas em client_area_visibility.';

COMMIT;

-- ============================================================================
-- PASSO 2 — acesso de membros e visibilidade do cliente
-- ============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, extensions;

-- 2.1 Modo de acesso do vinculo: todas as areas habilitadas ou selecao explicita.
CREATE TABLE public.organization_member_area_access (
  membership_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  access_mode text NOT NULL DEFAULT 'selected',
  created_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT omaa_access_mode_ck
    CHECK (access_mode IN ('all_enabled', 'selected')),
  CONSTRAINT omaa_membership_org_fk
    FOREIGN KEY (membership_id, organization_id)
    REFERENCES public.user_organizations (id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT omaa_created_by_fk FOREIGN KEY (created_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT omaa_updated_by_fk FOREIGN KEY (updated_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

COMMENT ON TABLE public.organization_member_area_access IS
  '1:1 com user_organizations. all_enabled acompanha areas habilitadas futuras; selected depende de grants.';

-- 2.2 Areas explicitamente concedidas quando access_mode = selected.
CREATE TABLE public.organization_member_area_grants (
  membership_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  law_area_id bigint NOT NULL,
  environment text NOT NULL,
  granted_by bigint NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, law_area_id),
  CONSTRAINT omag_environment_ck
    CHECK (environment IN ('production', 'test')),
  CONSTRAINT omag_membership_fk
    FOREIGN KEY (membership_id, organization_id)
    REFERENCES public.user_organizations (id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT omag_area_fk
    FOREIGN KEY (law_area_id, organization_id, environment)
    REFERENCES public.law_areas (id, organization_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT omag_granted_by_fk FOREIGN KEY (granted_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

CREATE INDEX omag_area_idx
  ON public.organization_member_area_grants (organization_id, law_area_id, environment);

-- 2.3 Visibilidade restrita do cliente por area.
CREATE TABLE public.client_area_visibility (
  client_id bigint NOT NULL,
  organization_id uuid NOT NULL,
  environment text NOT NULL,
  law_area_id bigint NOT NULL,
  configured_by bigint NOT NULL,
  configured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, law_area_id),
  CONSTRAINT cav_environment_ck
    CHECK (environment IN ('production', 'test')),
  CONSTRAINT cav_client_fk
    FOREIGN KEY (client_id, organization_id, environment)
    REFERENCES public.clients (id, organization_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT cav_area_fk
    FOREIGN KEY (law_area_id, organization_id, environment)
    REFERENCES public.law_areas (id, organization_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT cav_configured_by_fk FOREIGN KEY (configured_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

CREATE INDEX cav_area_idx
  ON public.client_area_visibility (organization_id, law_area_id, environment);

-- 2.4 Novos vinculos (grant ou visibilidade) exigem area habilitada no escopo.
-- A FK composta ja garante organizacao/ambiente; esta guarda cobre is_enabled
-- e item de catalogo inativo. Desabilitar preserva linhas e leitura historica.
CREATE FUNCTION public.app_enforce_enabled_area_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_enabled boolean;
  v_catalog_id uuid;
  v_catalog_state text;
BEGIN
  SELECT la.is_enabled, la.catalog_area_id
    INTO v_enabled, v_catalog_id
  FROM public.law_areas la
  WHERE la.id = NEW.law_area_id
    AND la.organization_id = NEW.organization_id
    AND la.environment = NEW.environment
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Área inexistente no escopo informado.'
      USING ERRCODE = '23503';
  END IF;

  IF v_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Área desabilitada não aceita novos vínculos.'
      USING ERRCODE = '23514';
  END IF;

  IF v_catalog_id IS NOT NULL THEN
    SELECT c.state INTO v_catalog_state
    FROM public.legal_area_catalog c
    WHERE c.id = v_catalog_id;

    IF v_catalog_state IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'Item de catálogo inativo não aceita novos vínculos.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.app_enforce_enabled_area_link() OWNER TO postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.app_enforce_enabled_area_link()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER omag_enabled_area_trg
  BEFORE INSERT OR UPDATE ON public.organization_member_area_grants
  FOR EACH ROW EXECUTE FUNCTION public.app_enforce_enabled_area_link();

CREATE TRIGGER cav_enabled_area_trg
  BEFORE INSERT OR UPDATE ON public.client_area_visibility
  FOR EACH ROW EXECUTE FUNCTION public.app_enforce_enabled_area_link();

-- 2.5 RLS deny-by-default e ACL.
ALTER TABLE public.organization_member_area_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_member_area_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_area_visibility ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.organization_member_area_access FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.organization_member_area_grants FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.client_area_visibility FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.organization_member_area_access TO service_role;
GRANT SELECT ON TABLE public.organization_member_area_grants TO service_role;
GRANT SELECT ON TABLE public.client_area_visibility TO service_role;

COMMIT;

-- ============================================================================
-- PASSO 3 — perfis, campos, grupos, valores, credencial e auditoria
-- ============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, extensions;

-- 3.1 Perfil independente por cliente + area.
CREATE TABLE public.client_area_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id bigint NOT NULL,
  organization_id uuid NOT NULL,
  environment text NOT NULL,
  law_area_id bigint NOT NULL,
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cap_environment_ck
    CHECK (environment IN ('production', 'test')),
  CONSTRAINT cap_client_fk
    FOREIGN KEY (client_id, organization_id, environment)
    REFERENCES public.clients (id, organization_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT cap_area_fk
    FOREIGN KEY (law_area_id, organization_id, environment)
    REFERENCES public.law_areas (id, organization_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT cap_client_area_uq UNIQUE (client_id, law_area_id),
  CONSTRAINT cap_id_scope_uq UNIQUE (id, organization_id, environment, law_area_id),
  CONSTRAINT cap_created_by_fk FOREIGN KEY (created_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT cap_updated_by_fk FOREIGN KEY (updated_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

CREATE INDEX cap_scope_idx
  ON public.client_area_profiles (organization_id, environment, law_area_id);

-- 3.2 Catalogo de campos por organizacao/ambiente/area.
CREATE TABLE public.client_area_field_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  environment text NOT NULL,
  law_area_id bigint NOT NULL,
  field_key text NOT NULL
    CHECK (field_key ~ '^[a-z][a-z0-9_]{1,62}$'),
  label text NOT NULL
    CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  value_type text NOT NULL
    CHECK (value_type IN ('text', 'number', 'date', 'boolean', 'option', 'multi_option', 'secret')),
  cardinality text NOT NULL DEFAULT 'single'
    CHECK (cardinality IN ('single', 'multiple', 'grouped')),
  is_required boolean NOT NULL DEFAULT false,
  group_key text,
  options jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(options) = 'array'),
  validation jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(validation) = 'object'),
  searchable boolean NOT NULL DEFAULT false,
  search_mode text
    CHECK (search_mode IN ('exact', 'prefix', 'contains')),
  sensitivity text NOT NULL DEFAULT 'ordinary'
    CHECK (sensitivity IN ('ordinary', 'personal', 'sensitive', 'financial', 'credential')),
  can_read boolean NOT NULL DEFAULT false,
  can_update boolean NOT NULL DEFAULT false,
  system_managed boolean NOT NULL DEFAULT false,
  state text NOT NULL DEFAULT 'draft'
    CHECK (state IN ('draft', 'active', 'retired')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  retired_by bigint,
  retired_at timestamptz,
  retirement_reason text,
  deleted_by_superadmin bigint,
  deleted_at timestamptz,
  deletion_reason text,
  CONSTRAINT cad_environment_ck
    CHECK (environment IN ('production', 'test')),
  CONSTRAINT cad_area_fk
    FOREIGN KEY (law_area_id, organization_id, environment)
    REFERENCES public.law_areas (id, organization_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT cad_scope_field_key_uq
    UNIQUE (organization_id, environment, law_area_id, field_key),
  CONSTRAINT cad_id_scope_uq
    UNIQUE (id, organization_id, environment, law_area_id),
  CONSTRAINT cad_credential_not_searchable_ck
    CHECK (sensitivity <> 'credential'
           OR (searchable = false AND can_read = false AND can_update = false)),
  CONSTRAINT cad_nonordinary_not_searchable_ck
    CHECK (sensitivity IN ('ordinary', 'personal') OR searchable = false),
  CONSTRAINT cad_secret_special_storage_ck
    CHECK ((value_type = 'secret' AND sensitivity = 'credential' AND cardinality = 'single')
        OR (value_type <> 'secret' AND sensitivity <> 'credential')),
  CONSTRAINT cad_search_mode_consistency_ck
    CHECK ((searchable AND search_mode IS NOT NULL)
        OR (NOT searchable AND search_mode IS NULL)),
  CONSTRAINT cad_retirement_ck
    CHECK ((state <> 'retired')
        OR (retired_at IS NOT NULL AND retirement_reason IS NOT NULL)),
  CONSTRAINT cad_superadmin_delete_ck
    CHECK ((deleted_at IS NULL AND deleted_by_superadmin IS NULL)
        OR (deleted_at IS NOT NULL AND deleted_by_superadmin IS NOT NULL
            AND deletion_reason IS NOT NULL)),
  CONSTRAINT cad_created_by_fk FOREIGN KEY (created_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT cad_updated_by_fk FOREIGN KEY (updated_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT cad_retired_by_fk FOREIGN KEY (retired_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT cad_deleted_by_fk FOREIGN KEY (deleted_by_superadmin)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

CREATE INDEX cad_scope_state_idx
  ON public.client_area_field_definitions (organization_id, environment, law_area_id, state);

-- 3.3 Instancias de grupos repetiveis.
CREATE TABLE public.client_area_field_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  environment text NOT NULL,
  law_area_id bigint NOT NULL,
  group_key text NOT NULL
    CHECK (group_key ~ '^[a-z][a-z0-9_]{1,62}$'),
  ordinal integer NOT NULL CHECK (ordinal > 0),
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cafg_environment_ck
    CHECK (environment IN ('production', 'test')),
  CONSTRAINT cafg_profile_fk
    FOREIGN KEY (profile_id, organization_id, environment, law_area_id)
    REFERENCES public.client_area_profiles (id, organization_id, environment, law_area_id)
    ON DELETE RESTRICT,
  CONSTRAINT cafg_profile_group_order_uq UNIQUE (profile_id, group_key, ordinal),
  CONSTRAINT cafg_id_profile_uq UNIQUE (id, profile_id),
  CONSTRAINT cafg_created_by_fk FOREIGN KEY (created_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

CREATE INDEX cafg_profile_group_idx
  ON public.client_area_field_groups (profile_id, group_key);

-- 3.4 Valores tipados. Uma linha por valor; grupo repetivel usa group_instance_id.
-- Secret/credential e proibido aqui; usa client_area_credentials.
CREATE TABLE public.client_area_field_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  field_definition_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  environment text NOT NULL,
  law_area_id bigint NOT NULL,
  group_instance_id uuid,
  ordinal integer NOT NULL DEFAULT 1 CHECK (ordinal > 0),
  value_text text,
  value_number numeric,
  value_date date,
  value_boolean boolean,
  value_jsonb jsonb,
  normalized_text text,
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cafv_environment_ck
    CHECK (environment IN ('production', 'test')),
  CONSTRAINT cafv_one_typed_value_ck
    CHECK (num_nonnulls(value_text, value_number, value_date, value_boolean, value_jsonb) = 1),
  CONSTRAINT cafv_profile_scope_fk
    FOREIGN KEY (profile_id, organization_id, environment, law_area_id)
    REFERENCES public.client_area_profiles (id, organization_id, environment, law_area_id)
    ON DELETE RESTRICT,
  CONSTRAINT cafv_definition_scope_fk
    FOREIGN KEY (field_definition_id, organization_id, environment, law_area_id)
    REFERENCES public.client_area_field_definitions (id, organization_id, environment, law_area_id)
    ON DELETE RESTRICT,
  CONSTRAINT cafv_group_profile_fk
    FOREIGN KEY (group_instance_id, profile_id)
    REFERENCES public.client_area_field_groups (id, profile_id)
    ON DELETE RESTRICT,
  CONSTRAINT cafv_created_by_fk FOREIGN KEY (created_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT cafv_updated_by_fk FOREIGN KEY (updated_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX cafv_single_or_multi_order_uq
  ON public.client_area_field_values (profile_id, field_definition_id, ordinal)
  WHERE group_instance_id IS NULL;

CREATE UNIQUE INDEX cafv_group_field_order_uq
  ON public.client_area_field_values (group_instance_id, field_definition_id, ordinal)
  WHERE group_instance_id IS NOT NULL;

CREATE INDEX cafv_field_number_idx
  ON public.client_area_field_values (field_definition_id, value_number)
  WHERE value_number IS NOT NULL;

CREATE INDEX cafv_field_date_idx
  ON public.client_area_field_values (field_definition_id, value_date)
  WHERE value_date IS NOT NULL;

CREATE INDEX cafv_field_text_idx
  ON public.client_area_field_values (field_definition_id, normalized_text)
  WHERE normalized_text IS NOT NULL;

CREATE INDEX cafv_text_trgm_idx
  ON public.client_area_field_values USING gin (normalized_text gin_trgm_ops)
  WHERE normalized_text IS NOT NULL;

-- 3.5 Cofre de credencial especial da area (inss_password).
-- ciphertext apenas; chave fora do banco; sem grant de SELECT/INSERT/UPDATE/DELETE
-- para anon/authenticated/service_role. Escrita/leitura somente por RPC dedicada futura.
CREATE TABLE public.client_area_credentials (
  profile_id uuid NOT NULL,
  credential_key text NOT NULL CHECK (credential_key = 'inss_password'),
  secret_ciphertext bytea NOT NULL CHECK (octet_length(secret_ciphertext) > 0),
  encryption_key_version text NOT NULL CHECK (length(btrim(encryption_key_version)) > 0),
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, credential_key),
  CONSTRAINT cac_profile_fk FOREIGN KEY (profile_id)
    REFERENCES public.client_area_profiles (id) ON DELETE RESTRICT,
  CONSTRAINT cac_created_by_fk FOREIGN KEY (created_by)
    REFERENCES public.users (id) ON DELETE RESTRICT,
  CONSTRAINT cac_updated_by_fk FOREIGN KEY (updated_by)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

-- 3.6 Auditoria de definicao/valor/credencial sem guardar segredo.
CREATE TABLE public.client_area_field_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  environment text NOT NULL,
  law_area_id bigint NOT NULL,
  profile_id uuid,
  field_definition_id uuid,
  actor_user_id bigint NOT NULL,
  action text NOT NULL
    CHECK (action IN ('definition_created', 'definition_updated', 'definition_retired',
                      'definition_deleted', 'value_created', 'value_updated',
                      'value_deleted', 'credential_revealed', 'credential_updated')),
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  safe_metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(safe_metadata) = 'object'),
  CONSTRAINT caf_audit_environment_ck
    CHECK (environment IN ('production', 'test')),
  CONSTRAINT caf_audit_area_fk
    FOREIGN KEY (law_area_id, organization_id, environment)
    REFERENCES public.law_areas (id, organization_id, environment)
    ON DELETE RESTRICT,
  CONSTRAINT caf_audit_profile_fk
    FOREIGN KEY (profile_id, organization_id, environment, law_area_id)
    REFERENCES public.client_area_profiles (id, organization_id, environment, law_area_id)
    ON DELETE RESTRICT,
  CONSTRAINT caf_audit_definition_fk
    FOREIGN KEY (field_definition_id, organization_id, environment, law_area_id)
    REFERENCES public.client_area_field_definitions (id, organization_id, environment, law_area_id)
    ON DELETE RESTRICT,
  CONSTRAINT caf_audit_actor_fk
    FOREIGN KEY (actor_user_id)
    REFERENCES public.users (id) ON DELETE RESTRICT
);

CREATE INDEX caf_audit_area_time_idx
  ON public.client_area_field_audit (organization_id, environment, law_area_id, occurred_at);

CREATE INDEX caf_audit_profile_time_idx
  ON public.client_area_field_audit (profile_id, occurred_at)
  WHERE profile_id IS NOT NULL;

CREATE INDEX caf_audit_definition_time_idx
  ON public.client_area_field_audit (field_definition_id, occurred_at)
  WHERE field_definition_id IS NOT NULL;

-- 3.7 RLS deny-by-default e ACL das tabelas novas.
ALTER TABLE public.client_area_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_area_field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_area_field_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_area_field_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_area_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_area_field_audit ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.client_area_profiles FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.client_area_field_definitions FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.client_area_field_groups FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.client_area_field_values FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.client_area_credentials FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.client_area_field_audit FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.client_area_profiles TO service_role;
GRANT SELECT ON TABLE public.client_area_field_definitions TO service_role;
GRANT SELECT ON TABLE public.client_area_field_groups TO service_role;
GRANT SELECT ON TABLE public.client_area_field_values TO service_role;
GRANT SELECT ON TABLE public.client_area_field_audit TO service_role;
-- client_area_credentials: NENHUM grant direto, nem para service_role.

COMMIT;

-- ============================================================================
-- PASSO 4 — RPC atomica de gravacao de campos (corrigida em relacao ao draft)
-- ============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = public, extensions;

CREATE OR REPLACE FUNCTION public.app_replace_client_area_fields(
  p_session_id uuid,
  p_client_id bigint,
  p_law_area_id bigint,
  p_field_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $function$
DECLARE
  v_session jsonb;
  v_user_payload jsonb;
  v_user_id bigint;
  v_org_id uuid;
  v_environment text;
  v_is_superadmin boolean := false;
  v_is_org_admin boolean := false;
  v_membership_id uuid;
  v_role_key text;
  v_access_mode text;
  v_area public.law_areas%ROWTYPE;
  v_client_id bigint;
  v_client_org uuid;
  v_client_env text;
  v_client_visibility text;
  v_profile_id uuid;
  v_item jsonb;
  v_value jsonb;
  v_field_id uuid;
  v_definition public.client_area_field_definitions%ROWTYPE;
  v_values jsonb;
  v_count integer;
  v_ordinal integer;
  v_had_values boolean;
  v_audit_action text;
  v_saved integer := 0;
BEGIN
  IF p_session_id IS NULL OR p_client_id IS NULL OR p_client_id <= 0
     OR p_law_area_id IS NULL OR p_law_area_id <= 0
     OR jsonb_typeof(p_field_payload) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_field_payload) > 100 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Solicitação inválida.');
  END IF;

  SELECT * INTO v_area
  FROM public.law_areas
  WHERE id = p_law_area_id;
  IF NOT FOUND
     OR v_area.is_enabled IS DISTINCT FROM true
     OR v_area.organization_id IS NULL
     OR v_area.environment IS NULL
     OR v_area.environment NOT IN ('production', 'test') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Área indisponível.');
  END IF;
  v_environment := v_area.environment;

  v_session := public.app_validate_session(p_session_id, v_environment);
  IF coalesce((v_session->>'valid')::boolean, false) IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  END IF;
  v_user_payload := v_session->'user';
  IF v_user_payload IS NULL OR jsonb_typeof(v_user_payload) <> 'object' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  END IF;
  v_user_id := (v_user_payload->>'id')::bigint;
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  END IF;
  v_is_superadmin := coalesce((v_user_payload->>'is_superadmin')::boolean, false);

  -- A organizacao vem exclusivamente da sessao validada. Nao usar a
  -- organizacao legada do usuario nem trocar para a organizacao demo:
  -- superadmin tambem respeita organizacao e ambiente da sessao.
  SELECT s.organization_id INTO v_org_id
  FROM public.user_sessions s
  WHERE s.id = p_session_id AND s.logout_at IS NULL;

  IF v_org_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Sessão sem organização ativa.');
  END IF;

  IF v_org_id <> v_area.organization_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'Área fora da organização ativa.');
  END IF;

  IF NOT v_is_superadmin THEN
    SELECT uo.id, uo.role_key INTO v_membership_id, v_role_key
    FROM public.user_organizations uo
    WHERE uo.user_id = v_user_id
      AND uo.organization_id = v_org_id
      AND uo.is_active = true;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'error', 'Vínculo ativo não encontrado.');
    END IF;
    v_is_org_admin := coalesce(v_role_key = 'admin', false);

    IF NOT v_is_org_admin THEN
      SELECT omaa.access_mode INTO v_access_mode
      FROM public.organization_member_area_access omaa
      WHERE omaa.membership_id = v_membership_id
        AND omaa.organization_id = v_org_id;
      IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Acesso à área não concedido.');
      END IF;
      IF v_access_mode NOT IN ('selected', 'all_enabled') THEN
        RETURN jsonb_build_object('success', false, 'error', 'Configuração de área inválida.');
      END IF;
      IF v_access_mode = 'selected' AND NOT EXISTS (
        SELECT 1
        FROM public.organization_member_area_grants omag
        WHERE omag.membership_id = v_membership_id
          AND omag.organization_id = v_org_id
          AND omag.law_area_id = p_law_area_id
          AND omag.environment = v_environment
      ) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Acesso à área não concedido.');
      END IF;
    END IF;
  END IF;

  -- A permissao e exigida para todos. user_can_for retorna true para
  -- superadmin, mas a checagem permanece explicita e auditavel.
  IF NOT coalesce(public.user_can_for(v_user_id, v_org_id, 'clients.update'), false) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Permissão para editar Clientes não concedida.');
  END IF;

  -- Selecionar apenas colunas de escopo (sem a coluna legada de credencial).
  SELECT c.id, c.organization_id, c.environment, c.area_visibility_mode
    INTO v_client_id, v_client_org, v_client_env, v_client_visibility
  FROM public.clients c
  WHERE c.id = p_client_id
    AND c.organization_id = v_org_id
    AND c.environment = v_environment;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Cliente fora do escopo autorizado.');
  END IF;

  IF NOT (
    v_is_superadmin
    OR v_is_org_admin
    OR v_client_visibility = 'all_areas'
    OR EXISTS (
      SELECT 1
      FROM public.client_area_visibility vis
      WHERE vis.client_id = v_client_id
        AND vis.organization_id = v_org_id
        AND vis.environment = v_environment
        AND vis.law_area_id = p_law_area_id
    )
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Cliente fora do escopo autorizado.');
  END IF;

  -- Payload vazio somente depois de validar sessao/area/organizacao/cliente/permissao.
  IF jsonb_array_length(p_field_payload) = 0 THEN
    RETURN jsonb_build_object('success', true, 'saved_value_count', 0);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_field_payload) AS payload(item)
    GROUP BY item->>'field_definition_id'
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Campo duplicado na solicitação.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_field_payload)
  LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
       OR (v_item - 'field_definition_id' - 'values') <> '{}'::jsonb
       OR jsonb_typeof(v_item->'field_definition_id') IS DISTINCT FROM 'string'
       OR jsonb_typeof(v_item->'values') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Estrutura de campo inválida.' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(v_item->'values') > 100 THEN
      RAISE EXCEPTION 'Quantidade de valores excedida.' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  INSERT INTO public.client_area_profiles
    (client_id, organization_id, environment, law_area_id, created_by)
  VALUES (p_client_id, v_org_id, v_environment, p_law_area_id, v_user_id)
  ON CONFLICT (client_id, law_area_id) DO NOTHING;

  SELECT p.id INTO v_profile_id
  FROM public.client_area_profiles p
  WHERE p.client_id = p_client_id
    AND p.organization_id = v_org_id
    AND p.environment = v_environment
    AND p.law_area_id = p_law_area_id
  FOR UPDATE;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Perfil da área indisponível.' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_field_payload)
  LOOP
    v_field_id := (v_item->>'field_definition_id')::uuid;
    v_values := v_item->'values';
    IF jsonb_typeof(v_values) <> 'array' OR jsonb_array_length(v_values) > 100 THEN
      RAISE EXCEPTION 'Valores inválidos para campo.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_definition
    FROM public.client_area_field_definitions d
    WHERE d.id = v_field_id
      AND d.organization_id = v_org_id
      AND d.environment = v_environment
      AND d.law_area_id = p_law_area_id
      AND d.state = 'active'
      AND d.can_update = true
      AND d.deleted_at IS NULL
    FOR SHARE;

    IF NOT FOUND
       OR v_definition.sensitivity = 'credential'
       OR v_definition.value_type = 'secret' THEN
      RAISE EXCEPTION 'Campo não autorizado para edição.' USING ERRCODE = '42501';
    END IF;

    v_count := jsonb_array_length(v_values);
    IF v_definition.cardinality = 'grouped' THEN
      RAISE EXCEPTION 'Campos agrupados exigem fluxo próprio.' USING ERRCODE = '22023';
    END IF;
    IF v_definition.cardinality = 'single' AND v_count > 1 THEN
      RAISE EXCEPTION 'Campo aceita somente um valor.' USING ERRCODE = '22023';
    END IF;
    IF v_definition.is_required AND v_count = 0 THEN
      RAISE EXCEPTION 'Campo obrigatório sem valor.' USING ERRCODE = '22023';
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.client_area_field_values v
      WHERE v.profile_id = v_profile_id
        AND v.field_definition_id = v_field_id
        AND v.group_instance_id IS NULL
    ) INTO v_had_values;

    -- Remocao de campo opcional que nunca teve valor: nao gerar auditoria falsa.
    IF v_count = 0 AND NOT v_had_values THEN
      CONTINUE;
    END IF;

    DELETE FROM public.client_area_field_values v
    WHERE v.profile_id = v_profile_id
      AND v.field_definition_id = v_field_id
      AND v.group_instance_id IS NULL;

    v_ordinal := 0;
    FOR v_value IN SELECT value FROM jsonb_array_elements(v_values)
    LOOP
      v_ordinal := v_ordinal + 1;

      CASE v_definition.value_type
        WHEN 'text' THEN
          IF jsonb_typeof(v_value) <> 'string' OR length(v_value #>> '{}') > 10000 THEN
            RAISE EXCEPTION 'Tipo de valor inválido.' USING ERRCODE = '22023';
          END IF;
          INSERT INTO public.client_area_field_values
            (profile_id, field_definition_id, organization_id, environment, law_area_id,
             ordinal, value_text, normalized_text, created_by, updated_by)
          VALUES
            (v_profile_id, v_field_id, v_org_id, v_environment, p_law_area_id,
             v_ordinal, v_value #>> '{}', lower(btrim(v_value #>> '{}')), v_user_id, v_user_id);

        WHEN 'number' THEN
          IF jsonb_typeof(v_value) <> 'number' THEN
            RAISE EXCEPTION 'Tipo de valor inválido.' USING ERRCODE = '22023';
          END IF;
          INSERT INTO public.client_area_field_values
            (profile_id, field_definition_id, organization_id, environment, law_area_id,
             ordinal, value_number, created_by, updated_by)
          VALUES
            (v_profile_id, v_field_id, v_org_id, v_environment, p_law_area_id,
             v_ordinal, (v_value #>> '{}')::numeric, v_user_id, v_user_id);

        WHEN 'date' THEN
          IF jsonb_typeof(v_value) <> 'string'
             OR (v_value #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
            RAISE EXCEPTION 'Data inválida.' USING ERRCODE = '22023';
          END IF;
          INSERT INTO public.client_area_field_values
            (profile_id, field_definition_id, organization_id, environment, law_area_id,
             ordinal, value_date, created_by, updated_by)
          VALUES
            (v_profile_id, v_field_id, v_org_id, v_environment, p_law_area_id,
             v_ordinal, (v_value #>> '{}')::date, v_user_id, v_user_id);

        WHEN 'boolean' THEN
          IF jsonb_typeof(v_value) <> 'boolean' THEN
            RAISE EXCEPTION 'Tipo de valor inválido.' USING ERRCODE = '22023';
          END IF;
          INSERT INTO public.client_area_field_values
            (profile_id, field_definition_id, organization_id, environment, law_area_id,
             ordinal, value_boolean, created_by, updated_by)
          VALUES
            (v_profile_id, v_field_id, v_org_id, v_environment, p_law_area_id,
             v_ordinal, (v_value #>> '{}')::boolean, v_user_id, v_user_id);

        WHEN 'option' THEN
          IF jsonb_typeof(v_value) <> 'string'
             OR NOT (v_definition.options @> jsonb_build_array(v_value #>> '{}')) THEN
            RAISE EXCEPTION 'Opção inválida.' USING ERRCODE = '22023';
          END IF;
          INSERT INTO public.client_area_field_values
            (profile_id, field_definition_id, organization_id, environment, law_area_id,
             ordinal, value_text, normalized_text, created_by, updated_by)
          VALUES
            (v_profile_id, v_field_id, v_org_id, v_environment, p_law_area_id,
             v_ordinal, v_value #>> '{}', lower(btrim(v_value #>> '{}')), v_user_id, v_user_id);

        WHEN 'multi_option' THEN
          IF jsonb_typeof(v_value) <> 'array'
             OR jsonb_array_length(v_value) > 100
             OR EXISTS (
               SELECT 1
               FROM jsonb_array_elements(v_value) AS opt(option_item)
               WHERE jsonb_typeof(opt.option_item) IS DISTINCT FROM 'string'
                  OR length(opt.option_item #>> '{}') > 500
                  OR NOT (v_definition.options @> jsonb_build_array(opt.option_item #>> '{}'))
             ) THEN
            RAISE EXCEPTION 'Opções inválidas.' USING ERRCODE = '22023';
          END IF;
          INSERT INTO public.client_area_field_values
            (profile_id, field_definition_id, organization_id, environment, law_area_id,
             ordinal, value_jsonb, created_by, updated_by)
          VALUES
            (v_profile_id, v_field_id, v_org_id, v_environment, p_law_area_id,
             v_ordinal, v_value, v_user_id, v_user_id);

        ELSE
          RAISE EXCEPTION 'Tipo de campo não suportado para valores gerais.' USING ERRCODE = '22023';
      END CASE;

      v_saved := v_saved + 1;
    END LOOP;

    v_audit_action := CASE
      WHEN v_count = 0 THEN 'value_deleted'
      WHEN v_had_values THEN 'value_updated'
      ELSE 'value_created'
    END;

    INSERT INTO public.client_area_field_audit
      (organization_id, environment, law_area_id, profile_id, field_definition_id,
       actor_user_id, action, safe_metadata)
    VALUES
      (v_org_id, v_environment, p_law_area_id, v_profile_id, v_field_id,
       v_user_id, v_audit_action, jsonb_build_object('value_count', v_count));
  END LOOP;

  RETURN jsonb_build_object('success', true, 'saved_value_count', v_saved);
EXCEPTION WHEN OTHERS THEN
  -- A excecao desfaz a chamada toda; nao devolver conteudo recebido.
  RETURN jsonb_build_object('success', false, 'error', 'Não foi possível salvar os campos da seção.');
END;
$function$;

-- Owner deterministico: a funcao SECURITY DEFINER precisa pertencer a postgres,
-- que chamara app_validate_session/user_can_for e escrevera nas tabelas.
ALTER FUNCTION public.app_replace_client_area_fields(uuid, bigint, bigint, jsonb)
  OWNER TO postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.app_replace_client_area_fields(uuid, bigint, bigint, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_replace_client_area_fields(uuid, bigint, bigint, jsonb)
  TO service_role;

COMMIT;

-- ============================================================================
-- FIM DO DRAFT ADITIVO
-- NAO ha backfill nesta migration.
-- Proximo: 002-fundacao-multiarea-postcheck.sql.
-- Backfill de acesso/credencial: 002-fundacao-multiarea-backfill-opcoes.sql.draft
-- (bloqueado por decisao; nao executar).
-- ============================================================================
