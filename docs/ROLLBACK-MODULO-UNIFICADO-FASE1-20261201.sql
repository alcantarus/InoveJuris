-- ROLLBACK — Fase 1 do modulo unificado (01/12/2026)
-- Remove SOMENTE objetos novos. Preserva permissions, role_permissions e backup.
-- As chaves CRUD e aliases inseridas sao removidas; as permissoes pre-existentes
-- (access_*, p1..p12) permanecem intactas.

begin;

drop function if exists public.user_can(text);

drop table if exists public.user_permission_overrides;
drop table if exists public.permission_aliases;

delete from public.permissions p
where p.slug like '%.read' or p.slug like '%.create'
   or p.slug like '%.update' or p.slug like '%.delete'
   or p.slug in ('members.manage','backup.create');

-- IMPORTANTE: as chaves CRUD foram apagadas acima. Se a FK de
-- role_permissions for ON DELETE CASCADE, os vinculos ja foram removidos
-- automaticamente e NAO ha nada mais a fazer. Se nao houver cascade, o
-- DELETE abaixo e necessario para limpar os vinculos orfaos -- mas ele NAO
-- pode apagar vinculos de permissoes antigas, por isso o filtro extra
-- (a permissao antiga ainda existe na tabela permissions).
delete from public.role_permissions rp
where not exists (
  select 1 from public.permissions p where p.id = rp.permission_id
);

commit;
