-- PARCEIROS F5 — ROLLBACK.
begin;
drop function if exists public.parceiros_generate_alerts(text);
drop table if exists public.partner_alerts;
delete from public._parceiros_backup_20261216 where fase = 'F5';
notify pgrst, 'reload schema';
commit;
