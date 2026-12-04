-- STORAGE SETUP (SEGURO) - buckets privados
-- O app acessa Storage via API server-side (service role) + signed URL.
-- Nao criar policies publicas para templates/client_documents/marketing.

INSERT INTO storage.buckets (id, name, public)
VALUES
  ('templates', 'templates', false),
  ('client_documents', 'client_documents', false),
  ('marketing', 'marketing', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Remove policies legadas/publicas conhecidas (idempotente).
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

-- Sem policies permissivas: acesso direto pelo Storage API fica bloqueado para anon/authenticated.
-- O servidor usa SUPABASE_SERVICE_ROLE_KEY (bypassa RLS) apos validar sessao/permissao/tenant.
