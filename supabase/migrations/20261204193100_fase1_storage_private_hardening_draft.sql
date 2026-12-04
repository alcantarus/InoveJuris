-- FASE 1 / A2 (DRAFT PARA REVISÃO/APLICAÇÃO NO SUPABASE SQL EDITOR)
-- Objetivo: garantir buckets privados e remover policies públicas/legadas no Storage.
-- IMPORTANTE: revisar no ambiente real antes de aplicar.

BEGIN;

-- Buckets privados
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('templates', 'templates', false),
  ('client_documents', 'client_documents', false),
  ('marketing', 'marketing', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Remove policies legadas/públicas (nomes observados em scripts)
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Public Upload" ON storage.objects;
DROP POLICY IF EXISTS "Public Delete" ON storage.objects;
DROP POLICY IF EXISTS "Public Update" ON storage.objects;
DROP POLICY IF EXISTS "Public Access Templates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Upload Templates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Delete Templates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Update Templates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete" ON storage.objects;
DROP POLICY IF EXISTS "client_documents_public_select" ON storage.objects;
DROP POLICY IF EXISTS "client_documents_auth_insert" ON storage.objects;
DROP POLICY IF EXISTS "client_documents_auth_update" ON storage.objects;
DROP POLICY IF EXISTS "client_documents_auth_delete" ON storage.objects;

COMMIT;

-- Validação manual:
-- SELECT id, name, public FROM storage.buckets WHERE id IN ('templates','client_documents','marketing');
-- SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname='storage' AND tablename='objects';
