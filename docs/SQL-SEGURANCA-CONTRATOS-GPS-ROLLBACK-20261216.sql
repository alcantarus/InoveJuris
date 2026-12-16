-- ============================================================================
-- SEGURANÇA CONTRATOS/GPS — ROLLBACK do FORWARD complementar (A4)
-- ----------------------------------------------------------------------------
-- Restaura as definições das 8 RPCs de Contratos/GPS e do trigger de
-- sincronização exatamente como estavam antes do FORWARD complementar,
-- a partir do backup public._seg_contratos_gps_backup_20261216, e remove o
-- helper _seg_contratos_gps_actor. Transação única: se o backup não
-- existir ou estiver incompleto, aborta e nada muda.
--
-- AVISO: rollback traz de volta a brecha A4 (mass assignment no salvamento,
-- FK sem conferência de escopo, p_user_id sem conferência). É saída de
-- emergência para destravar a operação, não estado desejado: reaplicar o
-- FORWARD complementar assim que o motivo do rollback for resolvido.
--
-- O que NÃO é desfeito de propósito (compatível com as funções antigas e
-- mais seguro): grants mínimos das tabelas de GPS/idempotência/backups
-- (revoke de public/anon/authenticated + SELECT escopado) e o EXECUTE das
-- RPCs só para authenticated. Nenhum dado de negócio é apagado ou alterado;
-- a tabela de backup das definições fica (expurgo é decisão separada).
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public._seg_contratos_gps_backup_20261216') is null then
    raise exception 'Rollback abortado: backup das definições ausente. Nada foi alterado.';
  end if;
  if (select count(*) from public._seg_contratos_gps_backup_20261216
       where objeto in (
         'app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)',
         'app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid)',
         'app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid)',
         'app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid)',
         'app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid)',
         'app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)',
         'app_cancelar_contrato_v2(bigint,text,bigint,text,uuid)',
         'app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid)',
         '_gps_sync_guide_from_installment()')) < 9 then
    raise exception 'Rollback abortado: backup das definições incompleto. Nada foi alterado.';
  end if;
end $$;

-- Restaura cada definição guardada (CREATE OR REPLACE original). O trigger
-- é recriado no formato anterior depois de restaurar a função dele.
do $$
declare r record;
begin
  for r in
    select objeto, definicao
      from public._seg_contratos_gps_backup_20261216
     order by objeto
  loop
    execute r.definicao;
  end loop;
end $$;

drop trigger if exists trg_gps_sync_guide on public.installments;
create trigger trg_gps_sync_guide
  after insert or update of "amountPaid", status on public.installments
  for each row execute function public._gps_sync_guide_from_installment();

-- Helper do ator só existe no FORWARD complementar.
drop function if exists public._seg_contratos_gps_actor(bigint, text, uuid);

-- Grants das RPCs restauradas: revoke all de public, anon e authenticated
-- antes do grant mínimo (authenticated), igual ao estado endurecido.
revoke all on function public._gps_sync_guide_from_installment() from public, anon, authenticated;
revoke all on function public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid) from public, anon, authenticated;
revoke all on function public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid) from public, anon, authenticated;
revoke all on function public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid) from public, anon, authenticated;
revoke all on function public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid) from public, anon, authenticated;
revoke all on function public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid) from public, anon, authenticated;

grant execute on function public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid) to authenticated;
grant execute on function public.app_pagar_guia_gps_v1(bigint,text,date,numeric,text,bigint,text,text,uuid) to authenticated;
grant execute on function public.app_registrar_deferimento_v1(bigint,text,date,text,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_registrar_assinatura_v1(bigint,text,boolean,date,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_prorrogar_parcela_v1(bigint,date,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid) to authenticated;
grant execute on function public.app_cancelar_contrato_v2(bigint,text,bigint,text,uuid) to authenticated;
grant execute on function public.app_receber_parcela_v2(bigint,numeric,date,text,bigint,bigint,text,bigint,numeric,numeric,text,text,uuid) to authenticated;

-- Verify embutido: definições restauradas e helper removido.
do $$
begin
  if to_regprocedure('public._seg_contratos_gps_actor(bigint,text,uuid)') is not null then
    raise exception 'Verify do rollback falhou: helper ainda existe.';
  end if;
  if to_regprocedure('public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)') is null
     or to_regprocedure('public.app_lancar_gps_v1(bigint,text,date,numeric,text,date,numeric,text,text,text,boolean,bigint,text,text,uuid)') is null
     or to_regprocedure('public._gps_sync_guide_from_installment()') is null then
    raise exception 'Verify do rollback falhou: função restaurada ausente.';
  end if;
  if has_function_privilege('anon',
       'public.app_salvar_contrato_v2(bigint,jsonb,jsonb,bigint[],text,text,uuid)', 'execute') then
    raise exception 'Verify do rollback falhou: anon executa RPC restaurada.';
  end if;
end $$;

commit;
-- Depois do rollback: rode o VERIFY (a seção de funções volta a mostrar
-- mass_assignment = true em app_salvar_contrato_v2 — é o sinal de que a
-- brecha A4 voltou) e reaplique o FORWARD complementar quando possível.
