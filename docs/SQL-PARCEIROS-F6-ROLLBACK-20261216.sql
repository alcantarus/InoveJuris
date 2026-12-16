-- PARCEIROS F6 — ROLLBACK.
begin;
drop trigger if exists trg_parceiros_audit_relationship on public.client_relationships;
drop function if exists public.parceiros_audit_relationship();
drop table if exists public.partner_retention_config;
drop table if exists public.partner_access_audit;
delete from public.role_permissions
 where permission_id in (select id from public.permissions where slug = 'clients.minor.read');
delete from public.permissions where slug = 'clients.minor.read';
delete from public._parceiros_backup_20261216 where fase = 'F6';
notify pgrst, 'reload schema';
commit;
