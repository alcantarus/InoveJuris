-- PARCEIROS F4 — ROLLBACK (dispensas registradas são apagadas: exporte antes).
begin;
drop function if exists public.parceiros_shared_custody_check(bigint, text, text);
drop table if exists public.shared_custody_waivers;
delete from public._parceiros_backup_20261216 where fase = 'F4';
notify pgrst, 'reload schema';
commit;
