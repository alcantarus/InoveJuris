-- Somente leitura — como usuarios e ambiente se relacionam (01/12/2026).
-- Objetivo: responder "quem pode entrar em producao e quem so na homologacao".

-- 1) Colunas de ambiente em users
select column_name, data_type, column_default
from information_schema.columns
where table_schema='public' and table_name='users'
  and column_name in ('canAccessProdEnv','canAccessTestEnv','environment','organization_id')
order by ordinal_position;

-- 2) Matriz de acesso a ambiente por usuario (sem expor senha/hash)
select
  id, name, email,
  "canAccessProdEnv" as producao,
  "canAccessTestEnv" as homologacao,
  is_superadmin
from public.users
order by name;

-- 3) Organizacoes por ambiente/is_demo
select o.id, o.name, o.slug, o.is_demo, count(uo.id) as vinculos
from public.organizations o
left join public.user_organizations uo on uo.organization_id=o.id and uo.is_active
group by o.id, o.name, o.slug, o.is_demo
order by o.is_demo desc, o.name;

-- 4) Vinculos ativos: usuario x organizacao x ambiente
select
  u.name, u.email, o.name as empresa, o.is_demo,
  uo.role_key, uo.role_id, uo.is_active
from public.user_organizations uo
join public.users u on u.id=uo.user_id
join public.organizations o on o.id=uo.organization_id
where uo.is_active
order by o.is_demo desc, u.name;

-- 5) Situacao: usuarios sem restricao de ambiente (risco)
select
  count(*) filter (where "canAccessProdEnv") as pode_producao,
  count(*) filter (where "canAccessTestEnv") as pode_homologacao,
  count(*) filter (where "canAccessProdEnv" and not "canAccessTestEnv") as so_producao,
  count(*) filter (where not "canAccessProdEnv" and "canAccessTestEnv") as so_homologacao,
  count(*) filter (where "canAccessProdEnv" and "canAccessTestEnv") as ambos
from public.users;
