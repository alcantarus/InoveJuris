-- ROLLBACK — Fase 3D Lote 3: Lock-down de backups/artifacts PRODUÇÃO — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod lockdown _backfill_lote01 select" on public._backfill_lote01;
drop policy if exists "L3 prod lockdown _backfill_lote01 insert" on public._backfill_lote01;
drop policy if exists "L3 prod lockdown _backfill_lote01 update" on public._backfill_lote01;
drop policy if exists "L3 prod lockdown _backfill_lote01 delete" on public._backfill_lote01;
drop policy if exists "L3 prod lockdown _backfill_lote02 select" on public._backfill_lote02;
drop policy if exists "L3 prod lockdown _backfill_lote02 insert" on public._backfill_lote02;
drop policy if exists "L3 prod lockdown _backfill_lote02 update" on public._backfill_lote02;
drop policy if exists "L3 prod lockdown _backfill_lote02 delete" on public._backfill_lote02;
drop policy if exists "L3 prod lockdown _backfill_lote03 select" on public._backfill_lote03;
drop policy if exists "L3 prod lockdown _backfill_lote03 insert" on public._backfill_lote03;
drop policy if exists "L3 prod lockdown _backfill_lote03 update" on public._backfill_lote03;
drop policy if exists "L3 prod lockdown _backfill_lote03 delete" on public._backfill_lote03;
drop policy if exists "L3 prod lockdown _backfill_lote04 select" on public._backfill_lote04;
drop policy if exists "L3 prod lockdown _backfill_lote04 insert" on public._backfill_lote04;
drop policy if exists "L3 prod lockdown _backfill_lote04 update" on public._backfill_lote04;
drop policy if exists "L3 prod lockdown _backfill_lote04 delete" on public._backfill_lote04;
drop policy if exists "L3 prod lockdown _backfill_lote05 select" on public._backfill_lote05;
drop policy if exists "L3 prod lockdown _backfill_lote05 insert" on public._backfill_lote05;
drop policy if exists "L3 prod lockdown _backfill_lote05 update" on public._backfill_lote05;
drop policy if exists "L3 prod lockdown _backfill_lote05 delete" on public._backfill_lote05;
drop policy if exists "L3 prod lockdown _backfill_lote06 select" on public._backfill_lote06;
drop policy if exists "L3 prod lockdown _backfill_lote06 insert" on public._backfill_lote06;
drop policy if exists "L3 prod lockdown _backfill_lote06 update" on public._backfill_lote06;
drop policy if exists "L3 prod lockdown _backfill_lote06 delete" on public._backfill_lote06;
drop policy if exists "L3 prod lockdown backup_audit_logs_exclusao_20261128 select" on public.backup_audit_logs_exclusao_20261128;
drop policy if exists "L3 prod lockdown backup_audit_logs_exclusao_20261128 insert" on public.backup_audit_logs_exclusao_20261128;
drop policy if exists "L3 prod lockdown backup_audit_logs_exclusao_20261128 update" on public.backup_audit_logs_exclusao_20261128;
drop policy if exists "L3 prod lockdown backup_audit_logs_exclusao_20261128 delete" on public.backup_audit_logs_exclusao_20261128;
drop policy if exists "L3 prod lockdown backup_dados_receivable_20261127 select" on public.backup_dados_receivable_20261127;
drop policy if exists "L3 prod lockdown backup_dados_receivable_20261127 insert" on public.backup_dados_receivable_20261127;
drop policy if exists "L3 prod lockdown backup_dados_receivable_20261127 update" on public.backup_dados_receivable_20261127;
drop policy if exists "L3 prod lockdown backup_dados_receivable_20261127 delete" on public.backup_dados_receivable_20261127;
drop policy if exists "L3 prod lockdown backup_fase3d_lote3_aperto_delete_20261203 select" on public.backup_fase3d_lote3_aperto_delete_20261203;
drop policy if exists "L3 prod lockdown backup_fase3d_lote3_aperto_delete_20261203 insert" on public.backup_fase3d_lote3_aperto_delete_20261203;
drop policy if exists "L3 prod lockdown backup_fase3d_lote3_aperto_delete_20261203 update" on public.backup_fase3d_lote3_aperto_delete_20261203;
drop policy if exists "L3 prod lockdown backup_fase3d_lote3_aperto_delete_20261203 delete" on public.backup_fase3d_lote3_aperto_delete_20261203;
drop policy if exists "L3 prod lockdown backup_logs select" on public.backup_logs;
drop policy if exists "L3 prod lockdown backup_logs insert" on public.backup_logs;
drop policy if exists "L3 prod lockdown backup_logs update" on public.backup_logs;
drop policy if exists "L3 prod lockdown backup_logs delete" on public.backup_logs;
drop policy if exists "L3 prod lockdown backup_session_timeout_20261129 select" on public.backup_session_timeout_20261129;
drop policy if exists "L3 prod lockdown backup_session_timeout_20261129 insert" on public.backup_session_timeout_20261129;
drop policy if exists "L3 prod lockdown backup_session_timeout_20261129 update" on public.backup_session_timeout_20261129;
drop policy if exists "L3 prod lockdown backup_session_timeout_20261129 delete" on public.backup_session_timeout_20261129;

notify pgrst, 'reload schema';

commit;