-- FASE 2 LOTE 5 — ROLLBACK: remove só os índices criados pelo lote.
begin;
drop index if exists public.idx_fase2_tx_escopo_data;
drop index if exists public.idx_fase2_parcelas_escopo_status_venc;
drop index if exists public.idx_fase2_pagamentos_escopo_data;
drop index if exists public.idx_fase2_publicacoes_escopo_data_status;
drop index if exists public.idx_fase2_clientes_escopo_nome;
drop index if exists public.idx_fase2_clientes_escopo_documento;
drop index if exists public.idx_fase2_processos_cliente;
drop index if exists public.idx_fase2_contratos_cliente;
commit;
