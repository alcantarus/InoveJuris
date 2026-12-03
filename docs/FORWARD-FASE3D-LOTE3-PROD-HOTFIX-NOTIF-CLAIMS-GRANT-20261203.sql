-- FORWARD — Hotfix Onda 6G v2: grant execute em _rls_claims — 03/12/2026
-- Problema: policies de notifications usam public._rls_claims(), mas role anon/authenticated
-- não tem EXECUTE na função -> 403 "permission denied for function _rls_claims".
-- PREPARADO, NÃO EXECUTADO.

begin;

grant execute on function public._rls_claims() to anon, authenticated;
-- segurança: garantir também funções relacionadas usadas por policies RLS
grant execute on function public._rls_is_superadmin() to anon, authenticated;
grant execute on function public._rls_user_id() to anon, authenticated;
grant execute on function public._rls_session_id() to anon, authenticated;
grant execute on function public._rls_environment() to anon, authenticated;

notify pgrst, 'reload schema';

commit;
