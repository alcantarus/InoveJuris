-- HOTFIX Fase 1: restaura GRANTs para authenticated (RLS continua endurecido).
-- O A1 removeu anon+authenticated; mas o app lê algumas tabelas direto no client (role authenticated).
-- Mantemos anon SEM acesso.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tasks',
    'task_history',
    'publications',
    'publication_sync_log',
    'process_sync_log',
    'process_deadline_history'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=t AND c.relkind IN ('r','p')
    ) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated;', t);
    END IF;
  END LOOP;
END $$;
