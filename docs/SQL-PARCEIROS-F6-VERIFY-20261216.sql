-- PARCEIROS F6 — VERIFY (somente leitura).
select slug, environment, organization_id from public.permissions
 where slug = 'clients.minor.read' order by environment;

-- Deve ser 0 logo após o FORWARD (concessão é manual, D4):
select count(*) as papeis_com_clients_minor_read
  from public.role_permissions rp
  join public.permissions p on p.id = rp.permission_id
 where p.slug = 'clients.minor.read';

select * from public.partner_retention_config;
select count(*) as registros_auditoria_vinculos from public.partner_access_audit;
