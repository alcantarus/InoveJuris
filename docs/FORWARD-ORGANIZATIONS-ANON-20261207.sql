-- ============================================================================
-- FORWARD - organizations: anon passa a ler SOMENTE a coluna id (07/12/2026)
--
-- Contexto: o catálogo global public.organizations é legível pela chave
-- pública sem sessão, expondo id/name de todos os escritórios.
--
-- Por que coluna e não revogação total: em 07/12/2026 foi confirmado ao vivo
-- que Development usa SUPABASE_JWT_ROLE=authenticated, mas Production/Preview
-- guardam o valor como Secret (não legível pela API). Para não depender desse
-- papel, mantemos apenas a coluna `id` para anon - exatamente o que o
-- preflight de lib/jwt.ts consulta (`?select=id&limit=1`). Assim:
--   - nomes de escritórios deixam de ser expostos;
--   - o preflight funciona mesmo se o token sair como anon;
--   - usuários logados (authenticated) e o servidor (service_role) não mudam.
--
-- Executar no SQL Editor do Supabase.
-- Verificação: consulta no fim do arquivo + sonda HTTP.
-- Rollback:    grant select on public.organizations to anon;
-- ============================================================================

begin;

revoke select on public.organizations from anon;
grant select (id) on public.organizations to anon;

-- Usuários logados e servidor continuam com leitura completa.
grant select on public.organizations to authenticated, service_role;

commit;

-- Verificação 1 (esperado: anon apenas com SELECT em `id`):
-- select grantee, privilege_type,
--        coalesce(column_name, '(tabela)') as coluna
--   from information_schema.role_table_grants
--  where table_schema = 'public' and table_name = 'organizations'
--  order by grantee, coluna;

-- Verificação 2 (sonda HTTP com a chave pública):
--   GET /rest/v1/organizations?select=id&limit=1       -> 200 (ids)
--   GET /rest/v1/organizations?select=id,name&limit=1  -> 401 permission denied for name
--
-- Rollback imediato:
--   grant select on public.organizations to anon;
