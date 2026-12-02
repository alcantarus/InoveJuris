-- ROLLBACK — Fase 3D Lote 2 Fix: D demo escrita aceita CRUD novo (20261202)
-- Restaura as 6 policies para o estado legado (apenas p5), conforme endurecimento.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

-- CLIENTS
drop policy if exists "D demo escrita clientes insert" on public.clients;
create policy "D demo escrita clientes insert"
  on public.clients
  as restrictive
  for insert
  to public
  with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita clientes update" on public.clients;
create policy "D demo escrita clientes update"
  on public.clients
  as restrictive
  for update
  to public
  using (public._rls_demo_allowed('p5'))
  with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita clientes delete" on public.clients;
create policy "D demo escrita clientes delete"
  on public.clients
  as restrictive
  for delete
  to public
  using (public._rls_demo_allowed('p5'));

-- CONTRACTS
drop policy if exists "D demo escrita contratos insert" on public.contracts;
create policy "D demo escrita contratos insert"
  on public.contracts
  as restrictive
  for insert
  to public
  with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita contratos update" on public.contracts;
create policy "D demo escrita contratos update"
  on public.contracts
  as restrictive
  for update
  to public
  using (public._rls_demo_allowed('p5'))
  with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita contratos delete" on public.contracts;
create policy "D demo escrita contratos delete"
  on public.contracts
  as restrictive
  for delete
  to public
  using (public._rls_demo_allowed('p5'));

notify pgrst, 'reload schema';

commit;
