-- FASE 1 / A1 (DRAFT PARA REVISÃO/APLICAÇÃO NO SUPABASE SQL EDITOR)
-- Objetivo: remover grants/policies permissivas identificadas na auditoria estática.
-- IMPORTANTE:
-- - Revisar no banco real antes de aplicar (pode haver drift / hardening parcial já aplicado).
-- - Este script é idempotente e conservador: remove acesso anon direto e policies permissivas.
-- - O app usa service_role no servidor; depois de aplicar, validar fluxos (publicações, sync, prazos, responsáveis).

BEGIN;

-- Helpers (temporários, só nesta sessão)
CREATE OR REPLACE FUNCTION pg_temp._fase1_has_table(p_name text) RETURNS boolean
LANGUAGE sql AS $$
  SELECT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = p_name AND c.relkind IN ('r','p')
  );
$$;

CREATE OR REPLACE FUNCTION pg_temp._fase1_has_relation(p_name text) RETURNS boolean
LANGUAGE sql AS $$
  SELECT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = p_name AND c.relkind IN ('r','v','m','p')
  );
$$;

CREATE OR REPLACE FUNCTION pg_temp._fase1_drop_policy(p_table text, p_policy text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp._fase1_has_table(p_table) THEN
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', p_policy, p_table);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pg_temp._fase1_enable_rls(p_table text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp._fase1_has_table(p_table) THEN
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', p_table);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pg_temp._fase1_revoke_table(p_name text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp._fase1_has_relation(p_name) THEN
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', p_name);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1) Tabelas com policies/grants permissivos (evidência na auditoria)
-- ---------------------------------------------------------------------------

-- process_sync_log
SELECT pg_temp._fase1_enable_rls('process_sync_log');
SELECT pg_temp._fase1_drop_policy('process_sync_log', 'Allow all access for process_sync_log');
SELECT pg_temp._fase1_revoke_table('process_sync_log');

-- publications / publication_sync_log
SELECT pg_temp._fase1_enable_rls('publications');
SELECT pg_temp._fase1_drop_policy('publications', 'Allow all access for publications');
SELECT pg_temp._fase1_revoke_table('publications');

SELECT pg_temp._fase1_enable_rls('publication_sync_log');
SELECT pg_temp._fase1_drop_policy('publication_sync_log', 'Allow all access for publication_sync_log');
SELECT pg_temp._fase1_revoke_table('publication_sync_log');

-- process_deadline_history
SELECT pg_temp._fase1_enable_rls('process_deadline_history');
SELECT pg_temp._fase1_drop_policy('process_deadline_history', 'Enable read access for all users');
SELECT pg_temp._fase1_revoke_table('process_deadline_history');

-- client_legal_guardians (policy ALL true)
SELECT pg_temp._fase1_enable_rls('client_legal_guardians');
SELECT pg_temp._fase1_drop_policy('client_legal_guardians', 'Enable all access for client_legal_guardians');
SELECT pg_temp._fase1_revoke_table('client_legal_guardians');
SELECT pg_temp._fase1_revoke_table('v_client_guardians');

-- ---------------------------------------------------------------------------
-- 2) tasks/task_history: policy baseada em auth.uid() (modelo desalinhado)
--    Remove policies legadas/permissivas. Mantém authenticated (RLS aplica).
-- ---------------------------------------------------------------------------
SELECT pg_temp._fase1_enable_rls('tasks');
SELECT pg_temp._fase1_drop_policy('tasks', 'Users can see their own tasks');
SELECT pg_temp._fase1_drop_policy('tasks', 'Users can insert their own tasks');
SELECT pg_temp._fase1_drop_policy('tasks', 'Users can update their own tasks');
SELECT pg_temp._fase1_drop_policy('tasks', 'Users can delete their own tasks');
SELECT pg_temp._fase1_revoke_table('tasks');

SELECT pg_temp._fase1_enable_rls('task_history');
SELECT pg_temp._fase1_drop_policy('task_history', 'Users can see history of their tasks');
SELECT pg_temp._fase1_drop_policy('task_history', 'Users can insert history for their tasks');
SELECT pg_temp._fase1_revoke_table('task_history');

-- ---------------------------------------------------------------------------
-- 3) Funções sensíveis mencionadas pela auditoria (revogar EXECUTE de anon/authenticated)
--    Ajuste a lista conforme o inventário real do banco.
-- ---------------------------------------------------------------------------
DO $$
DECLARE fn RECORD;
BEGIN
  FOR fn IN
    SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY(ARRAY[
        'get_client_guardians',
        'list_accessible_legal_guardians',
        'save_task_order',
        'create_notifications_for_publication',
        'upsert_publication_draft'
      ])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM anon;', fn.nspname, fn.proname, fn.args);
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS pg_temp._fase1_drop_policy(text, text);
DROP FUNCTION IF EXISTS pg_temp._fase1_enable_rls(text);
DROP FUNCTION IF EXISTS pg_temp._fase1_revoke_table(text);
DROP FUNCTION IF EXISTS pg_temp._fase1_has_table(text);
DROP FUNCTION IF EXISTS pg_temp._fase1_has_relation(text);

COMMIT;

-- Pós-validação recomendada (rodar manualmente):
-- SELECT schemaname, tablename, policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname='public' AND tablename IN ('process_sync_log','publications','publication_sync_log','process_deadline_history','client_legal_guardians','tasks','task_history');
-- SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee IN ('anon','authenticated') AND table_name IN ('process_sync_log','publications','publication_sync_log','process_deadline_history','client_legal_guardians','tasks','task_history') ORDER BY table_name, grantee;

