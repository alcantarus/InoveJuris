-- VERIFICACAO SOMENTE LEITURA — usuario "Heitor" criado no assistente (01/12/2026).
-- Rode no SQL Editor e cole o resultado. Nada e alterado.

-- 1) Pessoa criada (dados basicos + flags derivadas das chaves)
select
  u.id, u.name, u.email, u.created_at,
  u.is_superadmin,
  to_jsonb(u)->>'canAccessDashboard' as dashboard,
  to_jsonb(u)->>'canAccessClients' as clientes,
  to_jsonb(u)->>'canAccessContracts' as contratos,
  to_jsonb(u)->>'canAccessUsers' as usuarios
from public.users u
where lower(u.name) like '%heitor%'
order by u.created_at desc;

-- 2) Vinculo com a empresa (role_id NAO pode ser nulo)
select
  uo.id, uo.user_id, u.name, uo.organization_id, o.name as empresa,
  uo.role_id, uo.role_key, uo.is_active, uo.invited_by, uo.created_at
from public.user_organizations uo
join public.users u on u.id = uo.user_id
join public.organizations o on o.id = uo.organization_id
where lower(u.name) like '%heitor%'
order by uo.created_at desc;

-- 3) Perfil do vinculo e permissoes que ele traz
select
  u.name, r.id as role_id, r.name as perfil, r.environment,
  coalesce(jsonb_agg(p.slug order by p.slug) filter (where p.slug is not null),'[]'::jsonb) as chaves_perfil
from public.user_organizations uo
join public.users u on u.id=uo.user_id
left join public.roles r on r.id=uo.role_id
left join public.role_permissions rp on rp.role_id=r.id
left join public.permissions p on p.id=rp.permission_id
where lower(u.name) like '%heitor%' and uo.is_active
group by u.name, r.id, r.name, r.environment;

-- 4) Excecoes concedidas/negadas gravadas pela UI
select
  u.name, ov.organization_id, ov.permission_slug, ov.allow, ov.reason, ov.created_at
from public.user_permission_overrides ov
join public.users u on u.id=ov.user_id
where lower(u.name) like '%heitor%'
order by ov.permission_slug;

-- 5) Auditoria das acoes do assistente
select
  a.table_name, a.action, a.performed_at, a.organization_id,
  a.new_data
from public.audit_logs a
where a.action in ('member_invited','access_overrides_saved')
   and a.performed_at > now() - interval '2 hours'
order by a.performed_at desc
limit 20;

-- 6) Catalogo/estrutura da frente (esperado: consistente com Fase 1 e 2)
select
  (select count(*) from public.permissions where slug like '%.read' or slug like '%.create'
     or slug like '%.update' or slug like '%.delete') as chaves_crud,
  (select count(*) from public.permission_aliases) as aliases,
  (select count(*) from public.roles) as perfis,
  (select count(*) from public.user_permission_overrides) as total_overrides,
  (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'app_unified_%') as rpcs_unificadas;

-- 7) Situacao final: persona gravada corretamente?
select case
  when exists (select 1 from public.users where lower(name) like '%heitor%')
   and exists (
     select 1 from public.user_organizations uo
     join public.users u on u.id=uo.user_id
     where lower(u.name) like '%heitor%' and uo.is_active and uo.role_id is not null
   )
  then 'OK' else 'FALHA'
end as situacao;
