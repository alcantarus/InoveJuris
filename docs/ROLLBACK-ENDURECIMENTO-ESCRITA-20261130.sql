-- ROLLBACK — Item 4 / endurecimento LOTE 2: escrita
-- Remove somente as 15 policies restritivas de escrita deste lote.
-- Leitura (lote 1), P0 e dados permanecem intactos.

begin;

drop policy if exists "D demo escrita contratos insert" on public.contracts;
drop policy if exists "D demo escrita contratos update" on public.contracts;
drop policy if exists "D demo escrita contratos delete" on public.contracts;
drop policy if exists "D demo escrita parcelas insert" on public.installments;
drop policy if exists "D demo escrita parcelas update" on public.installments;
drop policy if exists "D demo escrita parcelas delete" on public.installments;
drop policy if exists "D demo escrita clientes insert" on public.clients;
drop policy if exists "D demo escrita clientes update" on public.clients;
drop policy if exists "D demo escrita clientes delete" on public.clients;
drop policy if exists "D demo escrita pagamentos insert" on public.payments;
drop policy if exists "D demo escrita pagamentos update" on public.payments;
drop policy if exists "D demo escrita pagamentos delete" on public.payments;
drop policy if exists "D demo escrita financeiro insert" on public.financial_transactions;
drop policy if exists "D demo escrita financeiro update" on public.financial_transactions;
drop policy if exists "D demo escrita financeiro delete" on public.financial_transactions;

commit;
