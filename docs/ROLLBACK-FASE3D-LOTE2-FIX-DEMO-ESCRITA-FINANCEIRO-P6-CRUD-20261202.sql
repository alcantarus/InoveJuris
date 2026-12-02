-- ROLLBACK — Fix D demo escrita financeiro p6 aceita CRUD novo — 02/12/2026
begin;
drop policy if exists "D demo escrita financeiro insert" on public.financial_transactions;
create policy "D demo escrita financeiro insert" on public.financial_transactions as restrictive for insert to public
  with check (public._rls_demo_allowed('p6'));

drop policy if exists "D demo escrita financeiro update" on public.financial_transactions;
create policy "D demo escrita financeiro update" on public.financial_transactions as restrictive for update to public
  using (public._rls_demo_allowed('p6')) with check (public._rls_demo_allowed('p6'));

drop policy if exists "D demo escrita financeiro delete" on public.financial_transactions;
create policy "D demo escrita financeiro delete" on public.financial_transactions as restrictive for delete to public
  using (public._rls_demo_allowed('p6'));

notify pgrst, 'reload schema';
commit;
