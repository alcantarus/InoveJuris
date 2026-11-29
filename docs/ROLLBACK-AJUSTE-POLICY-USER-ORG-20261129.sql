-- ROLLBACK — Ajuste pontual: restaurar policy P0 generica
-- Data: 29/11/2026
-- Desfaz somente o FORWARD-AJUSTE-POLICY-USER-ORG-20261129.sql.
-- Nao altera dados nem as 4 policies de membership.

begin;

create policy "P0 somente leitura"
on public.user_organizations for select to anon, authenticated
using (public._rls_can_access(NULL::text));

commit;
