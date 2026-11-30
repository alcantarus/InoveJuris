-- FORWARD — Item 4 / endurecimento LOTE 1: leitura
-- Data: 30/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: adiciona policies AS RESTRICTIVE de SELECT em 6 tabelas.
--   RESTRITIVA e combinada com as policies P0 por AND: so REDUZ acesso.
--   Fora da homologacao o helper devolve true, entao producao e inalterada.
-- O que NAO muda: nenhuma policy P0, nenhuma escrita, nenhum dado.
-- Tabelas e permissoes:
--   p2 (consultar contratos): contracts, installments, clients
--   p3 (consultar financeiro): financial_transactions, bank_accounts, payments
-- Para desfazer: ROLLBACK-ENDURECIMENTO-LEITURA-20261130.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare
  v_helper integer;
begin
  select count(*) into v_helper
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = '_rls_demo_allowed';

  if v_helper <> 1 then
    raise exception 'Abortado: execute antes o FORWARD-ENDURECIMENTO-HELPER.';
  end if;
end
$guard$;

drop policy if exists "D demo leitura contratos" on public.contracts;
create policy "D demo leitura contratos"
on public.contracts as restrictive for select to public
using (public._rls_demo_allowed('p2'));

drop policy if exists "D demo leitura parcelas" on public.installments;
create policy "D demo leitura parcelas"
on public.installments as restrictive for select to public
using (public._rls_demo_allowed('p2'));

drop policy if exists "D demo leitura clientes" on public.clients;
create policy "D demo leitura clientes"
on public.clients as restrictive for select to public
using (public._rls_demo_allowed('p2'));

drop policy if exists "D demo leitura financeiro" on public.financial_transactions;
create policy "D demo leitura financeiro"
on public.financial_transactions as restrictive for select to public
using (public._rls_demo_allowed('p3'));

drop policy if exists "D demo leitura contas bancarias" on public.bank_accounts;
create policy "D demo leitura contas bancarias"
on public.bank_accounts as restrictive for select to public
using (public._rls_demo_allowed('p3'));

drop policy if exists "D demo leitura pagamentos" on public.payments;
create policy "D demo leitura pagamentos"
on public.payments as restrictive for select to public
using (public._rls_demo_allowed('p3'));

commit;
