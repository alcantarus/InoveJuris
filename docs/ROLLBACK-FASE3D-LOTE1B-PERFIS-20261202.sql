-- ROLLBACK — FASE 3D / LOTE 1B: perfis de produção
-- Data: 02/12/2026
--
-- Remove EXATAMENTE as linhas inseridas pelo FORWARD do Lote 1B, usando a
-- auditoria public.backup_fase3d_lote1b_added_20261202.
-- Não toca em nenhuma chave que já existia antes do lote.
--
-- Pré-requisito: o FORWARD do Lote 1B já foi executado (tabela de auditoria
-- existe). Rode no SQL Editor do Supabase.

begin;

delete from public.role_permissions rp
 using public.backup_fase3d_lote1b_added_20261202 b
 where rp.role_id = b.role_id
   and rp.permission_id = b.permission_id;

-- Zera a auditoria para que uma nova execução do FORWARD seja medida limpa.
truncate public.backup_fase3d_lote1b_added_20261202;

-- Opcional: remover a tabela de auditoria do lote (descomente se quiser).
-- drop table if exists public.backup_fase3d_lote1b_added_20261202;

commit;
