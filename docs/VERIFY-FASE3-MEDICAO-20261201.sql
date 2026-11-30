-- FASE 3 — MEDIÇÃO (somente leitura). 01/12/2026
-- Objetivo: provar, antes de qualquer troca, o que muda quando o menu/rotas/RLS
-- passam a usar user_can() na HOMOLOGACAO. Nada e alterado aqui.
--
-- Descoberta que orienta a fase:
--   * a RLS da homologacao JA usa somente demo_permissions (private.user_demo_permission);
--   * o Sidebar usa flag global E chave (canAccessX AND pN).
--   Logo, o menu esconde itens que os dados ja liberam — este e o bug relatado.
--   A troca alinha o menu a RLS; nao amplia acesso a dados.
--
-- Leia o resultado assim:
--   secao 3 "faltando"      = a chave legada concede, mas o perfil/override nao
--                             da a chave CRUD equivalente -> o BACKFILL concede.
--   secao 3 "sobressalente" = o perfil da acesso que a chave legada nao concede
--                             -> o BACKFILL nega, para o efetivo ficar igual a pN.
--   secao 4 (producao)      = apenas informativo; a Fase 3 NAO troca producao.

-- 1) Inventario de flags canAccess* (todas, sem filtro de nome)
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'users'
  and column_name like 'canAccess%'
order by ordinal_position;

-- 2) Flags SEM mapeamento conhecido para o CRUD (precisa resolver antes da Fase 3D)
with mapa(flag) as (
  values
    ('canAccessDashboard'),('canAccessClients'),('canAccessLawyers'),
    ('canAccessProcesses'),('canAccessContracts'),('canAccessReceivables'),
    ('canAccessCashFlow'),('canAccessProducts'),('canAccessIndicators'),
    ('canAccessReports'),('canAccessPrazos'),('canAccessCalendario'),
    ('canAccessPublicacoes'),('canAccessDocuments'),('canAccessDocTemplates'),
    ('canAccessDocGeneration'),('canAccessLeads'),('canAccessUsers'),
    ('canAccessSettings'),('canAccessAudit'),
    ('canAccessProdEnv'),('canAccessTestEnv'),
    ('canAccessFinance')
)
select c.column_name as flag_sem_mapa
from information_schema.columns c
where c.table_schema='public' and c.table_name='users'
  and c.column_name like 'canAccess%'
  and not exists (select 1 from mapa m where m.flag = c.column_name)
order by 1;

-- 3) Divergencia na HOMOLOGACAO entre o desejado (pN -> aliases) e o efetivo (perfil/override)
with demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
membros as (
  select distinct uo.user_id
  from public.user_organizations uo
  where uo.organization_id = (select id from demo) and uo.is_active
),
desejado as (
  select dp.user_id, a.new_slug as slug
  from public.demo_permissions dp
  join public.permission_aliases a on a.legacy_slug = dp.permission_key
  where dp.organization_id = (select id from demo)
),
base as (
  select m.user_id, p.slug
  from membros m
  join public.user_organizations uo
    on uo.user_id = m.user_id and uo.organization_id = (select id from demo) and uo.is_active
  join public.role_permissions rp on rp.role_id = uo.role_id
  join public.permissions p on p.id = rp.permission_id
  union
  select o.user_id, o.permission_slug
  from public.user_permission_overrides o
  where o.organization_id = (select id from demo)
    and o.allow and (o.expires_at is null or o.expires_at > now())
),
negado as (
  select o.user_id, o.permission_slug as slug
  from public.user_permission_overrides o
  where o.organization_id = (select id from demo)
    and not o.allow and (o.expires_at is null or o.expires_at > now())
),
efetivo as (
  select b.user_id, b.slug from base b
  where not exists (select 1 from negado n where n.user_id = b.user_id and n.slug = b.slug)
)
select 'faltando' as tipo, u.name, d.slug
from desejado d
join public.users u on u.id = d.user_id
where not exists (select 1 from efetivo e where e.user_id = d.user_id and e.slug = d.slug)
union all
select 'sobressalente', u.name, e.slug
from efetivo e
join public.users u on u.id = e.user_id
where not exists (select 1 from desejado d where d.user_id = e.user_id and d.slug = e.slug)
order by tipo desc, name, slug;

-- 3b) Resumo da divergencia (numeros para decidir o BACKFILL)
with demo as (select id from public.organizations where is_demo order by created_at limit 1),
membros as (select distinct uo.user_id from public.user_organizations uo
             where uo.organization_id=(select id from demo) and uo.is_active),
desejado as (select dp.user_id, a.new_slug as slug
               from public.demo_permissions dp
               join public.permission_aliases a on a.legacy_slug=dp.permission_key
              where dp.organization_id=(select id from demo)),
base as (
  select m.user_id, p.slug
    from membros m
    join public.user_organizations uo on uo.user_id=m.user_id
     and uo.organization_id=(select id from demo) and uo.is_active
    join public.role_permissions rp on rp.role_id=uo.role_id
    join public.permissions p on p.id=rp.permission_id
  union
  select o.user_id, o.permission_slug from public.user_permission_overrides o
   where o.organization_id=(select id from demo) and o.allow
     and (o.expires_at is null or o.expires_at>now())
),
negado as (select o.user_id, o.permission_slug as slug from public.user_permission_overrides o
            where o.organization_id=(select id from demo) and not o.allow
              and (o.expires_at is null or o.expires_at>now())),
efetivo as (select b.user_id,b.slug from base b
             where not exists (select 1 from negado n where n.user_id=b.user_id and n.slug=b.slug))
select
  (select count(*) from membros) as membros_demo,
  (select count(*) from desejado) as pares_desejados,
  (select count(*) from desejado d where not exists
     (select 1 from efetivo e where e.user_id=d.user_id and e.slug=d.slug)) as faltando,
  (select count(*) from efetivo e where not exists
     (select 1 from desejado d where d.user_id=e.user_id and d.slug=e.slug)) as sobressalente;

-- 4) Producao (informativo): onde a flag diz SIM e o CRUD nao daria acesso
with mapa(flag, slug) as (
  values
    ('canAccessDashboard','dashboard.read'), ('canAccessClients','clients.read'),
    ('canAccessLawyers','lawyers.read'), ('canAccessProcesses','processes.read'),
    ('canAccessContracts','contracts.read'), ('canAccessReceivables','receivables.read'),
    ('canAccessCashFlow','cashflow.read'), ('canAccessProducts','products.read'),
    ('canAccessIndicators','indicators.read'), ('canAccessReports','reports.read'),
    ('canAccessPrazos','prazos.read'), ('canAccessCalendario','calendario.read'),
    ('canAccessPublicacoes','publicacoes.read'), ('canAccessDocuments','documents.read'),
    ('canAccessDocTemplates','doc_templates.read'), ('canAccessDocGeneration','doc_generation.create'),
    ('canAccessLeads','leads.read'), ('canAccessUsers','users.read'),
    ('canAccessSettings','settings.read'), ('canAccessAudit','audit.read')
)
select u.name, o.name as empresa, mapa.flag, mapa.slug
from public.user_organizations uo
join public.users u on u.id = uo.user_id
join public.organizations o on o.id = uo.organization_id
join mapa on true
where uo.is_active and not o.is_demo
  and coalesce((to_jsonb(u) ->> mapa.flag)::boolean, false)
  and not exists (
    select 1 from public.user_permission_overrides ov
     where ov.user_id = uo.user_id and ov.organization_id = uo.organization_id
       and ov.permission_slug = mapa.slug and ov.allow
       and (ov.expires_at is null or ov.expires_at > now())
  )
  and not exists (
    select 1 from public.role_permissions rp
      join public.permissions p on p.id = rp.permission_id
     where rp.role_id = uo.role_id and p.slug = mapa.slug
  )
order by u.name, mapa.slug;

-- 5) Policies que dependem do helper (NAO serao reescritas)
select p.polname as policy, c.relname as tabela, p.polcmd as comando, p.polpermissive
from pg_policy p
join pg_class c on c.oid = p.polrelid
where pg_get_expr(p.polqual, p.polrelid) like '%_rls_demo_allowed%'
   or pg_get_expr(p.polwithcheck, p.polrelid) like '%_rls_demo_allowed%'
order by c.relname, p.polname;

-- 6) Gate de medicao (nao mede divergencia: so confirma que o terreno existe)
select case
  when exists (select 1 from public.organizations where is_demo)
   and to_regclass('public.permission_aliases') is not null
   and to_regclass('public.user_permission_overrides') is not null
   and to_regprocedure('public.user_can(text)') is not null
   and to_regprocedure('public._rls_demo_allowed(text)') is not null
  then 'OK' else 'FALHA'
end as medicao;
