-- ============================================================================
-- FASE 2 LOTE 2B — ROLLBACK (16/12/2026) — item 2.2
-- Remove a função nova de estorno. ATENÇÃO: estorno já gravado pela função
-- nova NÃO é revertido por este script — dinheiro estornado continua
-- estornado, com reversão e lançamento vinculados. As colunas de vínculo
-- ficam (histórico legível). Depois do rollback, as telas avisam que o
-- estorno protegido não está aplicado e nada é gravado por elas.
-- ============================================================================
begin;

drop function if exists public.app_estornar_pagamento_v2(
  bigint, text, boolean, bigint, text, text, uuid);

commit;
