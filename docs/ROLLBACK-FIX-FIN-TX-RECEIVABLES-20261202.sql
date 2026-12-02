-- ROLLBACK — Ajuste L2/D demo fin_tx insert para recebimentos via receivables (20261202)
begin;
drop policy if exists "L2 test crud fin_tx insert" on public.financial_transactions;
create policy "L2 test crud fin_tx insert" on public.financial_transactions as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.create'));

drop policy if exists "D demo escrita financeiro insert" on public.financial_transactions;
create policy "D demo escrita financeiro insert" on public.financial_transactions as restrictive for insert to public
with check (public._rls_demo_allowed('p6') or public.user_can('cashflow.create'));

notify pgrst,'reload schema';
commit;
