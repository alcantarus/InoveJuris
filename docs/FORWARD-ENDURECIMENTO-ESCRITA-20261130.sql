-- FORWARD — Item 4 / endurecimento LOTE 2: escrita
-- Data: 30/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: adiciona policies AS RESTRICTIVE de INSERT/UPDATE/DELETE em
--   contratos/parcelas/clientes (p5) e pagamentos/transacoes financeiras (p6).
--   Fora da homologacao o helper devolve true: producao inalterada.
-- O que NAO muda: policies P0, leitura (lote 1), dados.
-- Cada comando tem sua policy (INSERT usa WITH CHECK; UPDATE usa USING e
--   WITH CHECK; DELETE usa USING).
-- Para desfazer: ROLLBACK-ENDURECIMENTO-ESCRITA-20261130.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare
  v_helper integer;
  v_leitura integer;
begin
  select count(*) into v_helper
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = '_rls_demo_allowed';

  select count(*) into v_leitura
    from pg_policy p
    join pg_class c on c.oid = p.polrelid
   where p.polname like 'D demo leitura %';

  if v_helper <> 1 or v_leitura <> 6 then
    raise exception
      'Abortado: execute antes o helper e o lote 1 de leitura (helper=%, leitura=%).',
      v_helper, v_leitura;
  end if;
end
$guard$;

-- p5: criar/editar contratos (contratos, parcelas, clientes)
drop policy if exists "D demo escrita contratos insert" on public.contracts;
create policy "D demo escrita contratos insert"
on public.contracts as restrictive for insert to public
with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita contratos update" on public.contracts;
create policy "D demo escrita contratos update"
on public.contracts as restrictive for update to public
using (public._rls_demo_allowed('p5'))
with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita contratos delete" on public.contracts;
create policy "D demo escrita contratos delete"
on public.contracts as restrictive for delete to public
using (public._rls_demo_allowed('p5'));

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

drop policy if exists "D demo escrita clientes insert" on public.clients;
create policy "D demo escrita clientes insert"
on public.clients as restrictive for insert to public
with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita clientes update" on public.clients;
create policy "D demo escrita clientes update"
on public.clients as restrictive for update to public
using (public._rls_demo_allowed('p5'))
with check (public._rls_demo_allowed('p5'));

drop policy if exists "D demo escrita clientes delete" on public.clients;
create policy "D demo escrita clientes delete"
on public.clients as restrictive for delete to public
using (public._rls_demo_allowed('p5'));

-- p6: registrar pagamentos (pagamentos, transacoes financeiras)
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

drop policy if exists "D demo escrita financeiro insert" on public.financial_transactions;
create policy "D demo escrita financeiro insert"
on public.financial_transactions as restrictive for insert to public
with check (public._rls_demo_allowed('p6'));

drop policy if exists "D demo escrita financeiro update" on public.financial_transactions;
create policy "D demo escrita financeiro update"
on public.financial_transactions as restrictive for update to public
using (public._rls_demo_allowed('p6'))
with check (public._rls_demo_allowed('p6'));

drop policy if exists "D demo escrita financeiro delete" on public.financial_transactions;
create policy "D demo escrita financeiro delete"
on public.financial_transactions as restrictive for delete to public
using (public._rls_demo_allowed('p6'));

commit;
