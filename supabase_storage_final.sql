-- STORAGE FINAL (SEGURO) - bucket templates privado, sem policy publica.
INSERT INTO storage.buckets (id, name, public)
VALUES ('templates', 'templates', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Public Access Templates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Upload Templates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Delete Templates" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated Update Templates" ON storage.objects;
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Public Upload" ON storage.objects;
DROP POLICY IF EXISTS "Public Delete" ON storage.objects;
DROP POLICY IF EXISTS "Public Update" ON storage.objects;
