-- ROLLBACK — Item 4 / endurecimento: helper de permissao demo
-- Remove somente public._rls_demo_allowed(text).
-- Antes de desfazer, remova as policies restritivas que o utilizam.

begin;

drop function if exists public._rls_demo_allowed(text);

commit;
