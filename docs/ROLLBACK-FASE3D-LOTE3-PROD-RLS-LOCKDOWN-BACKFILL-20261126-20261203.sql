-- ROLLBACK — Lock-down _backfill_lote*_20261126 — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod lockdown _backfill_lote01_20261126 select" on public._backfill_lote01_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote01_20261126 insert" on public._backfill_lote01_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote01_20261126 update" on public._backfill_lote01_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote01_20261126 delete" on public._backfill_lote01_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote02_20261126 select" on public._backfill_lote02_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote02_20261126 insert" on public._backfill_lote02_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote02_20261126 update" on public._backfill_lote02_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote02_20261126 delete" on public._backfill_lote02_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote03_20261126 select" on public._backfill_lote03_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote03_20261126 insert" on public._backfill_lote03_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote03_20261126 update" on public._backfill_lote03_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote03_20261126 delete" on public._backfill_lote03_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote04_20261126 select" on public._backfill_lote04_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote04_20261126 insert" on public._backfill_lote04_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote04_20261126 update" on public._backfill_lote04_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote04_20261126 delete" on public._backfill_lote04_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote05_20261126 select" on public._backfill_lote05_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote05_20261126 insert" on public._backfill_lote05_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote05_20261126 update" on public._backfill_lote05_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote05_20261126 delete" on public._backfill_lote05_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote06_20261126 select" on public._backfill_lote06_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote06_20261126 insert" on public._backfill_lote06_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote06_20261126 update" on public._backfill_lote06_20261126;
drop policy if exists "L3 prod lockdown _backfill_lote06_20261126 delete" on public._backfill_lote06_20261126;

notify pgrst, 'reload schema';

commit;