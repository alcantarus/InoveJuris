-- FASE 2 / M1 (DRAFT) - Minimização de dados em audit_logs
-- Redige campos sensíveis/credenciais antes de gravar old_data/new_data/changed_fields.
-- Aplicar no SQL Editor após revisão.

CREATE OR REPLACE FUNCTION public._audit_redact_jsonb(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  k text;
  v jsonb;
  out jsonb := '{}'::jsonb;
  kl text;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
    RETURN p;
  END IF;

  FOR k, v IN SELECT key, value FROM jsonb_each(p)
  LOOP
    kl := lower(k);

    IF kl ~ '(password|senha|secret|token|refresh_token|access_token|api_key|service_role|smtp_password|insspassword|authorization|cookie|session_id)' THEN
      out := out || jsonb_build_object(k, '[REDACTED]'::text);
    ELSIF kl IN ('cpf', 'cnpj', 'document', 'rg', 'pis', 'pasep', 'nit', 'phone', 'telefone', 'whatsapp', 'email') THEN
      CASE
        WHEN v IS NULL OR jsonb_typeof(v) = 'null' THEN out := out || jsonb_build_object(k, v);
        WHEN jsonb_typeof(v) <> 'string' THEN out := out || jsonb_build_object(k, '[REDACTED]'::text);
        ELSE
          -- mascara parcial (mantém últimos 4 chars quando possível)
          DECLARE s text := v #>> '{}';
          BEGIN
            IF length(s) <= 4 THEN
              out := out || jsonb_build_object(k, '***'::text);
            ELSE
              out := out || jsonb_build_object(k, (repeat('*', greatest(0, length(s)-4)) || right(s, 4)));
            END IF;
          END;
      END CASE;
    ELSIF jsonb_typeof(v) = 'object' THEN
      out := out || jsonb_build_object(k, public._audit_redact_jsonb(v));
    ELSIF jsonb_typeof(v) = 'array' THEN
      out := out || jsonb_build_object(k, (
        SELECT COALESCE(jsonb_agg(
          CASE WHEN jsonb_typeof(elem) = 'object' THEN public._audit_redact_jsonb(elem) ELSE elem END
        ), '[]'::jsonb)
        FROM jsonb_array_elements(v) elem
      ));
    ELSE
      out := out || jsonb_build_object(k, v);
    END IF;
  END LOOP;

  RETURN out;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_audit_event()
RETURNS TRIGGER AS $$
DECLARE
  old_data JSONB;
  new_data JSONB;
  changed_fields JSONB;
  performed_by BIGINT;
  record_id TEXT;
  v_env TEXT;
BEGIN
  IF (TG_OP = 'INSERT') THEN
    new_data = public._audit_redact_jsonb(to_jsonb(NEW));
    old_data = null;
    changed_fields = null;

    IF to_jsonb(NEW) ? 'created_by' THEN
      performed_by = ((to_jsonb(NEW))->>'created_by')::BIGINT;
    ELSE
      performed_by = NULL;
    END IF;

    IF to_jsonb(NEW) ? 'environment' AND (to_jsonb(NEW))->>'environment' IS NOT NULL THEN
      v_env = (to_jsonb(NEW))->>'environment';
    ELSE
      v_env = 'production';
    END IF;

    record_id = (to_jsonb(NEW))->>'id';
  ELSIF (TG_OP = 'UPDATE') THEN
    new_data = public._audit_redact_jsonb(to_jsonb(NEW));
    old_data = public._audit_redact_jsonb(to_jsonb(OLD));
    SELECT jsonb_object_agg(key, value) INTO changed_fields
    FROM jsonb_each(new_data)
    WHERE old_data->key IS DISTINCT FROM value;

    IF to_jsonb(NEW) ? 'updated_by' THEN
      performed_by = ((to_jsonb(NEW))->>'updated_by')::BIGINT;
    ELSIF to_jsonb(NEW) ? 'created_by' THEN
      performed_by = ((to_jsonb(NEW))->>'created_by')::BIGINT;
    ELSE
      performed_by = NULL;
    END IF;

    IF to_jsonb(NEW) ? 'environment' AND (to_jsonb(NEW))->>'environment' IS NOT NULL THEN
      v_env = (to_jsonb(NEW))->>'environment';
    ELSE
      v_env = 'production';
    END IF;

    record_id = (to_jsonb(NEW))->>'id';
  ELSIF (TG_OP = 'DELETE') THEN
    new_data = null;
    old_data = public._audit_redact_jsonb(to_jsonb(OLD));
    changed_fields = null;
    performed_by = NULL;

    IF to_jsonb(OLD) ? 'environment' AND (to_jsonb(OLD))->>'environment' IS NOT NULL THEN
      v_env = (to_jsonb(OLD))->>'environment';
    ELSE
      v_env = 'production';
    END IF;

    record_id = (to_jsonb(OLD))->>'id';
  END IF;

  INSERT INTO audit_logs (table_name, record_id, action, old_data, new_data, changed_fields, performed_by, environment)
  VALUES (TG_TABLE_NAME, record_id, TG_OP, old_data, new_data, changed_fields, performed_by, v_env);

  RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

