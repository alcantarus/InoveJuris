-- ============================================================================
-- CONTRATOS SYNAPSE + GPS PLUS — ROLLBACK (16/12/2026)
-- Remove só o que o FORWARD criou. NÃO apaga guias/movimentos/eventos se já
-- houver lançamento real: nesse caso aborta e nada muda (dado financeiro não
-- se apaga em rollback). Os backups *_bkp_contratos_gps_20261216 ficam.
-- Depois deste rollback, rode de novo os FORWARD da Fase 2 Lotes 2 e 4 para
-- restaurar app_receber_parcela_v2 / app_salvar_contrato_v2 /
-- app_cancelar_contrato_v2 nas versões anteriores.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.contract_gps_guides') is not null
     and exists (select 1 from public.contract_gps_guides) then
    raise exception 'Rollback abortado: já existem guias de GPS lançadas. Nada foi removido.';
  end if;
  if exists (select 1 from public.installments where kind = 'gps_reembolso') then
    raise exception 'Rollback abortado: já existem parcelas de reembolso GPS. Nada foi removido.';
  end if;
end $$;

drop trigger if exists trg_gps_sync_guide on public.installments;
drop function if exists public._gps_sync_guide_from_installment();
drop function if exists public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid);
drop function if exists public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid);
drop function if exists public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid);
drop function if exists public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid);
drop function if exists public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid);

alter table public.installments drop constraint if exists installments_gps_guide_fk;
alter table public.installments drop constraint if exists installments_kind_chk;
alter table public.contracts drop constraint if exists contracts_deferment_status_chk;

drop table if exists public.contract_gps_events;
drop table if exists public.contract_gps_movements;
drop table if exists public.contract_gps_guides;

alter table public.installments
  drop column if exists kind,
  drop column if exists gps_guide_id,
  drop column if exists gps_competence,
  drop column if exists awaiting_benefit;
-- original_due_date pode ter existido antes: não remover.

alter table public.contracts
  drop column if exists contract_signed_at,
  drop column if exists contract_signed_file,
  drop column if exists proxy_signed_at,
  drop column if exists proxy_signed_file,
  drop column if exists inss_deferment_status,
  drop column if exists inss_deferment_date,
  drop column if exists financed_by,
  drop column if exists commission_override_value,
  drop column if exists gps_entity;

commit;
-- Próximo passo manual: reexecutar docs/SQL-FASE2-LOTE2-FORWARD-20261216.sql
-- e docs/SQL-FASE2-LOTE4-FORWARD-20261216.sql para restaurar as RPCs
-- substituídas, e conferir com o VERIFY deste pacote.
