-- ROLLBACK — Fase 3D Lote 2 Piloto RLS restritiva CASHFLOW (TEST) — 02/12/2026
begin;
drop policy if exists "L2 test crud fin_tx select" on public.financial_transactions;
drop policy if exists "L2 test crud fin_tx insert" on public.financial_transactions;
drop policy if exists "L2 test crud fin_tx update" on public.financial_transactions;
drop policy if exists "L2 test crud fin_tx delete" on public.financial_transactions;
drop policy if exists "L2 test crud bank_accounts select" on public.bank_accounts;
drop policy if exists "L2 test crud bank_accounts insert" on public.bank_accounts;
drop policy if exists "L2 test crud bank_accounts update" on public.bank_accounts;
drop policy if exists "L2 test crud bank_accounts delete" on public.bank_accounts;
drop policy if exists "L2 test crud fin_cat select" on public.financial_categories;
drop policy if exists "L2 test crud fin_cat insert" on public.financial_categories;
drop policy if exists "L2 test crud fin_cat update" on public.financial_categories;
drop policy if exists "L2 test crud fin_cat delete" on public.financial_categories;
notify pgrst, 'reload schema';
commit;
