-- ROLLBACK — Fase 3D Lote 2 Fix: D demo escrita aceita CRUD novo (FINANCEIRO) — 02/12/2026
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "D demo escrita parcelas insert" on public.installments;
create policy "D demo escrita parcelas insert"
  on public.installments as restrictive for insert to public
  with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita parcelas update" on public.installments;
create policy "D demo escrita parcelas update"
  on public.installments as restrictive for update to public
  using (public._rls_demo_allowed('p5'))
  with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita parcelas delete" on public.installments;
create policy "D demo escrita parcelas delete"
  on public.installments as restrictive for delete to public
  using (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita pagamentos insert" on public.payments;
create policy "D demo escrita pagamentos insert"
  on public.payments as restrictive for insert to public
  with check (public._rls_demo_allowed('p6'));

drop policy if exists "D demo escrita pagamentos update" on public.payments;
create policy "D demo escrita pagamentos update"
  on public.payments as restrictive for update to public
  using (public._rls_demo_allowed('p6'))
  with check (public._rls_demo_allowed('p6'));

drop policy if exists "D demo escrita pagamentos delete" on public.payments;
create policy "D demo escrita pagamentos delete"
  on public.payments as restrictive for delete to public
  using (public._rls_demo_allowed('p6'));

notify pgrst, 'reload schema';

commit;
