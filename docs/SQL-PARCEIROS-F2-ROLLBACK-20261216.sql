-- PARCEIROS F2 — ROLLBACK (isMinor gravado permanece como está).
begin;
drop trigger if exists trg_parceiros_sync_capacity on public.clients;
drop function if exists public.parceiros_sync_capacity();
alter table public.clients
  drop column if exists capacity_status,
  drop column if exists emancipation_date,
  drop column if exists emancipation_basis;
delete from public._parceiros_backup_20261216 where fase = 'F2';
notify pgrst, 'reload schema';
commit;
