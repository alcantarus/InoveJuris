-- FASE 2 LOTE 3 — ROLLBACK (16/12/2026) — item 3.2
-- Remove as funções de relatório. Nenhum dado é alterado por elas (só
-- leitura agregada); depois do rollback as telas voltam à lista antiga
-- rotulada como parcial.
begin;
drop function if exists public.app_report_recebimentos(text, uuid, date, date, bigint, text, int, int);
drop function if exists public.app_report_a_receber(text, uuid, date, date, boolean, text, text, text, int, int);
drop function if exists public.app_report_comissoes(text, uuid, int, int);
drop function if exists public.app_report_gps(text, uuid, text, int, int);
commit;
