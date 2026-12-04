begin;

-- M4 RBAC: adiciona slug backup.restore (usado por rotas de restore/vault/historico)
-- Mantém paridade com backup.create por ambiente/organização.
insert into public.permissions (slug, description, environment, organization_id)
select 'backup.restore', 'Restaurar/gerenciar restauração de backup', p.environment, p.organization_id
from public.permissions p
where p.slug = 'backup.create'
  and not exists (
    select 1 from public.permissions x
    where x.slug = 'backup.restore'
      and coalesce(x.environment,'') = coalesce(p.environment,'')
      and coalesce(x.organization_id::text,'') = coalesce(p.organization_id::text,'')
  );

-- Concede backup.restore aos mesmos papéis que já possuem backup.create.
insert into public.role_permissions (role_id, permission_id, environment, organization_id)
select rp.role_id, pr.id, rp.environment, rp.organization_id
from public.role_permissions rp
join public.permissions pc
  on pc.id = rp.permission_id and pc.slug = 'backup.create'
join public.permissions pr
  on pr.slug = 'backup.restore'
 and coalesce(pr.environment,'') = coalesce(rp.environment,'')
 and coalesce(pr.organization_id::text,'') = coalesce(rp.organization_id::text,'')
where not exists (
  select 1 from public.role_permissions rp2
  where rp2.role_id = rp.role_id
    and rp2.permission_id = pr.id
    and coalesce(rp2.environment,'') = coalesce(rp.environment,'')
    and coalesce(rp2.organization_id::text,'') = coalesce(rp.organization_id::text,'')
);

commit;
