-- ROLLBACK — FASE 3D / LOTE 3: aperto de deletes fora de Administrador
-- Data: 03/12/2026
--
-- Restaura EXATAMENTE os grants removidos pelo FORWARD de aperto, usando
-- public.backup_fase3d_lote3_aperto_delete_20261203.
--
-- Pre-requisito: FORWARD do aperto executado.
-- Rode no SQL Editor do Supabase.

begin;

insert into public.role_permissions (role_id, permission_id)
select b.role_id, b.permission_id
  from public.backup_fase3d_lote3_aperto_delete_20261203 b
  join public.roles r on r.id = b.role_id
  join public.permissions p on p.id = b.permission_id
on conflict do nothing;

truncate public.backup_fase3d_lote3_aperto_delete_20261203;

-- Opcional: remover a tabela de auditoria do lote (descomente se quiser).
-- drop table if exists public.backup_fase3d_lote3_aperto_delete_20261203;

commit;
