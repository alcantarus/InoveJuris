-- Somente leitura — ambiente real do Heitor apos revogacao (01/12/2026)
select
  u.id, u.name, u.email,
  u."canAccessProdEnv" as flag_producao,
  u."canAccessTestEnv" as flag_homologacao,
  jsonb_agg(jsonb_build_object('empresa',o.name,'is_demo',o.is_demo,'ativo',uo.is_active))
    filter (where uo.id is not null) as vinculos
from public.users u
left join public.user_organizations uo on uo.user_id=u.id
left join public.organizations o on o.id=uo.organization_id
where lower(u.name) like '%heitor%'
group by u.id, u.name, u.email;

-- Vinculos ativos do Heitor (fonte da verdade)
select u.name, o.name as empresa, o.is_demo, uo.is_active, uo.role_key
from public.user_organizations uo
join public.users u on u.id=uo.user_id
join public.organizations o on o.id=uo.organization_id
where lower(u.name) like '%heitor%'
order by uo.is_active desc, o.name;
