-- ============================================================================
-- FASE 2 LOTE 1 — ROLLBACK (16/12/2026)
-- Remove app_cashflow_home. A tela volta à degradação honesta (aviso de
-- indicadores parciais), sem número errado silencioso. Nenhum dado é
-- alterado: a função só lia.
-- ============================================================================
begin;

drop function if exists public.app_cashflow_home(text, uuid, date);
drop function if exists public.app_cashflow_account_balances(text, uuid, date, date);
drop function if exists public.app_cashflow_category_totals(text, uuid, date, date);

commit;
