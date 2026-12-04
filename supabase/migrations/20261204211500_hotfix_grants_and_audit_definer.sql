DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='v_client_guardians' AND c.relkind in ('v','m')) THEN
    EXECUTE 'GRANT SELECT ON TABLE public.v_client_guardians TO authenticated';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='client_legal_guardians' AND c.relkind in ('r','p')) THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.client_legal_guardians TO authenticated';
  END IF;
END $$;

ALTER FUNCTION public.log_audit_event() SECURITY DEFINER;
ALTER FUNCTION public.log_audit_event() SET search_path = public;
