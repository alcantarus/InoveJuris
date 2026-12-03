-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 3 Cashflow — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L3 prod crud fin_tx select" on public.financial_transactions;
drop policy if exists "L3 prod crud fin_tx insert" on public.financial_transactions;
drop policy if exists "L3 prod crud fin_tx update" on public.financial_transactions;
drop policy if exists "L3 prod crud fin_tx delete" on public.financial_transactions;

drop policy if exists "L3 prod crud bank_accounts select" on public.bank_accounts;
drop policy if exists "L3 prod crud bank_accounts insert" on public.bank_accounts;
drop policy if exists "L3 prod crud bank_accounts update" on public.bank_accounts;
drop policy if exists "L3 prod crud bank_accounts delete" on public.bank_accounts;

drop policy if exists "L3 prod crud fin_cat select" on public.financial_categories;
drop policy if exists "L3 prod crud fin_cat insert" on public.financial_categories;
drop policy if exists "L3 prod crud fin_cat update" on public.financial_categories;
drop policy if exists "L3 prod crud fin_cat delete" on public.financial_categories;

notify pgrst, 'reload schema';

commit;
