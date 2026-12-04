-- M2 final: função com evidência (sem quebrar cleanup_old_logs void)
CREATE OR REPLACE FUNCTION public.cleanup_old_logs_with_evidence()
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_login_attempts int := 0;
  v_audit_logs int := 0;
  v_integration_logs int := 0;
BEGIN
  DELETE FROM public.login_attempts WHERE attempted_at < NOW() - INTERVAL '90 days';
  GET DIAGNOSTICS v_login_attempts = ROW_COUNT;

  DELETE FROM public.audit_logs WHERE performed_at < NOW() - INTERVAL '180 days';
  GET DIAGNOSTICS v_audit_logs = ROW_COUNT;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema='public' AND table_name='integration_logs'
  ) THEN
    EXECUTE 'DELETE FROM public.integration_logs WHERE created_at < NOW() - INTERVAL ''90 days''';
    GET DIAGNOSTICS v_integration_logs = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'login_attempts_deleted', v_login_attempts,
    'audit_logs_deleted', v_audit_logs,
    'integration_logs_deleted', v_integration_logs,
    'ran_at', NOW()
  );
END;
$$;
