-- ============================================================================
-- FASE 2 LOTE 2 — ROLLBACK (16/12/2026) — item 2.1
-- Remove a função nova e a tabela de chaves. ATENÇÃO: pagamentos, lançamentos,
-- parcelas filhas e parcelas de excedente já gravados pela função nova NÃO
-- são revertidos — são dinheiro real já registrado. As colunas de excedente
-- ficam (inofensivas) para não apagar o vínculo histórico.
-- A tela volta a avisar que o recebimento protegido não está aplicado.
-- ============================================================================
begin;

drop function if exists public.app_receber_parcela_v2(
  bigint, numeric, date, text, bigint, bigint, text, bigint, numeric, numeric, text, text, uuid);
drop table if exists public.app_idempotency_keys;

commit;
