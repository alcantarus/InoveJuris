-- ROLLBACK — FASE 3D / LOTE 3: alinhamento de granularidade
-- Data: 03/12/2026 (remontado após reauditoria de chaves faltantes)
--
-- Remove EXATAMENTE as linhas inseridas pelo FORWARD do Lote 3, usando a
-- auditoria public.backup_fase3d_lote3_granular_20261203.
-- Nao toca em nenhuma chave que ja existia antes do lote.
--
-- Pre-requisito: o FORWARD do Lote 3 ja foi executado (tabela de auditoria
-- existe). Rode no SQL Editor do Supabase.

begin;

delete from public.role_permissions rp
 using public.backup_fase3d_lote3_granular_20261203 b
 where rp.role_id = b.role_id
   and rp.permission_id = b.permission_id;

-- Zera a auditoria para que uma nova execucao do FORWARD seja medida limpa.
truncate public.backup_fase3d_lote3_granular_20261203;

-- Remove o catalogo novo apenas se nao houver mais vinculos nem overrides.
delete from public.permissions p
 where p.slug in (
         'audit.delete',
         'tasks.read',
         'tasks.create',
         'tasks.update',
         'tasks.delete',
         'products.delete',
         'diseases.read',
         'diseases.create',
         'diseases.update',
         'diseases.delete',
         'indicators.create',
         'indicators.update',
         'indicators.delete',
         'doc_templates.delete',
         'prazos.delete'
       )
   and not exists (
     select 1 from public.role_permissions rp
      where rp.permission_id = p.id
   )
   and not exists (
     select 1 from public.user_permission_overrides o
      where o.permission_slug = p.slug
   );

-- Opcional: remover a tabela de auditoria do lote (descomente se quiser).
-- drop table if exists public.backup_fase3d_lote3_granular_20261203;

commit;
