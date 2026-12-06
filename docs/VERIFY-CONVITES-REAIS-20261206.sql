-- ============================================================================
-- VERIFY (somente leitura) - Convites de membros persistidos - 06/12/2026
-- ============================================================================

-- 1) Tabela criada e com RLS habilitada (rowsecurity = true)
select c.relname, c.relrowsecurity as rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'member_invites';

-- 2) Sem policies (acesso apenas por RPC/servidor)
select count(*) as policies
  from pg_policies
 where schemaname = 'public' and tablename = 'member_invites';

-- 3) Índices
select indexname from pg_indexes
 where schemaname = 'public' and tablename = 'member_invites'
 order by indexname;

-- 4) Funções instaladas
select p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'app%member_invite%'
 order by p.proname;

-- 5) Grants: anon só executa a prévia; authenticated executa as demais
select p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_executa
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'app%member_invite%'
 order by p.proname;

-- 6) Convites existentes (após uso)
-- select id, email, status, organization_id, created_at, expires_at
--   from public.member_invites order by created_at desc limit 20;
