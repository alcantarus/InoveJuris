-- ROLLBACK — FASE 3D / LOTE 1C: processes.update no Estagiário
-- Data: 02/12/2026
-- Remove só a linha inserida pelo FORWARD do Lote 1C (via auditoria).

begin;

delete from public.role_permissions rp
 using public.backup_fase3d_lote1c_added_20261202 b
 where rp.role_id = b.role_id
   and rp.permission_id = b.permission_id;

truncate public.backup_fase3d_lote1c_added_20261202;

-- Opcional: remover a tabela de auditoria (descomente se quiser).
-- drop table if exists public.backup_fase3d_lote1c_added_20261202;

commit;
