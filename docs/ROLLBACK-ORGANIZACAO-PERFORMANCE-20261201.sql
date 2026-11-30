-- ROLLBACK — DESEMPENHO DO MODULO "USUARIOS & EMPRESAS" — 01/12/2026
-- Remove apenas o que o FORWARD-ORGANIZACAO-PERFORMANCE criou.
-- Nao toca em RPCs da Fase 2, policies, flags nem dados.

begin;

drop function if exists public.app_unified_people_companies(uuid);

drop index if exists public.ix_uo_user_org_active_20261201;

notify pgrst, 'reload schema';

commit;
