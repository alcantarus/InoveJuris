-- FASE 2 LOTE 4 — ROLLBACK (16/12/2026)
-- Remove as funções novas. Contrato/prazo já gravado por elas NÃO é
-- revertido. Depois do rollback as telas avisam que o lote não está
-- aplicado e nada é gravado por elas (sem caminho reserva local).
begin;
drop function if exists public.app_salvar_contrato_v2(bigint, jsonb, jsonb, bigint[], text, text, uuid);
drop function if exists public.app_cancelar_contrato_v2(bigint, text, bigint, text, uuid);
drop function if exists public.app_criar_prazo_publicacao_v2(bigint, bigint, text, text, bigint, int, text, date, text, text, bigint, text, uuid);
commit;
