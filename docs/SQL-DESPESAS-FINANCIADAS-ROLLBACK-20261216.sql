-- ============================================================================
-- DESPESAS FINANCIADAS — ROLLBACK do FORWARD (16/12/2026)
-- ----------------------------------------------------------------------------
-- Remove a operação de despesas financiadas: RPC
-- app_lancar_despesa_financiada, triggers de trava/sincronização, policy,
-- tabela contract_expenses e a coluna installments.expense_id.
-- Transação única.
--
-- TRAVA DE DADOS: se já houver despesa lançada (contract_expenses com
-- linhas ou parcela com expense_id), o rollback ABORTA e nada muda —
-- apagar despesa/parcela de reembolso com dinheiro envolvido não é
-- rollback, é perda de dado. Nesse caso, trate as despesas primeiro
-- (receber/estornar) e decida o destino dos registros com calma; os
-- backups *_bkp_despesas_20261216 continuam guardando contracts e
-- installments de antes do FORWARD.
--
-- O que NÃO é desfeito de propósito: backups (expurgo é decisão separada),
-- chaves de idempotência já gravadas e eventos de histórico já registrados
-- em contract_gps_events. Contratos marcados Financiado pelo lançamento
-- de despesa não são desmarcados aqui (sem despesa lançada, esse caso não
-- existe — a trava acima garante).
-- Depois do rollback, a tela degrada honesto: avisa que as despesas
-- financiadas não estão aplicadas e não grava nada dessa operação.
-- ============================================================================
begin;

do $$
declare v_despesas int := 0; v_parcelas int := 0;
begin
  if to_regclass('public.contract_expenses') is not null then
    select count(*) into v_despesas from public.contract_expenses;
  end if;
  if exists (select 1 from information_schema.columns c
              where c.table_schema = 'public' and c.table_name = 'installments'
                and c.column_name = 'expense_id') then
    select count(*) into v_parcelas
      from public.installments where expense_id is not null;
  end if;
  if v_despesas > 0 or v_parcelas > 0 then
    raise exception 'Rollback abortado: já existem % despesa(s) e % parcela(s) de despesa. Nada foi alterado — trate os lançamentos antes de remover a operação.',
      v_despesas, v_parcelas;
  end if;
end $$;

drop trigger if exists trg_despesa_sync_from_installment on public.installments;
drop trigger if exists trg_despesa_guard_installment on public.installments;
drop function if exists public._despesa_sync_from_installment();
drop function if exists public._despesa_guard_installment();
drop function if exists public.app_lancar_despesa_financiada(bigint,text,text,numeric,date,date,text,text,text,text,text,bigint,text,text,uuid);

drop policy if exists "contratos despesas contract_expenses select"
  on public.contract_expenses;
drop table if exists public.contract_expenses;

alter table public.installments drop column if exists expense_id;

commit;
-- Depois: rode o VERIFY e confira o estado ANTES (objetos ausentes,
-- pré-requisitos intactos). Para voltar, reaplique o FORWARD — ele é
-- idempotente e os backups originais continuam preservados.
