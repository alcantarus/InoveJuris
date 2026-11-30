-- ROLLBACK — Item 4 / endurecimento LOTE 1: leitura
-- Remove somente as 6 policies restritivas deste lote.
-- As policies P0 permanecem intactas; nenhum dado e alterado.

begin;

drop policy if exists "D demo leitura contratos" on public.contracts;
drop policy if exists "D demo leitura parcelas" on public.installments;
drop policy if exists "D demo leitura clientes" on public.clients;
drop policy if exists "D demo leitura financeiro" on public.financial_transactions;
drop policy if exists "D demo leitura contas bancarias" on public.bank_accounts;
drop policy if exists "D demo leitura pagamentos" on public.payments;

commit;
