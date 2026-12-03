-- DIAGNOSTICO — Fase 3D: estado atual de public.organizations (RLS) — 03/12/2026
-- Somente leitura. Rodar inteiro em uma célula do SQL Editor.

-- 1) RLS habilitada? forçada?
select c.relname,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced,
       pg_get_userbyid(c.relowner) as owner
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'organizations';

-- 2) Policies atuais
select policyname, permissive, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public' and tablename = 'organizations'
order by permissive, cmd, policyname;

-- 3) Grants para roles do PostgREST
select grantee, privilege_type, is_grantable
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'organizations'
  and grantee in ('anon','authenticated','service_role')
order by grantee, privilege_type;

-- 4) Linhas existentes
select id, name, slug, is_demo, created_at
from public.organizations
order by coalesce(is_demo,false), created_at nulls last, slug;

-- 5) Vínculos por organização
select organization_id,
       count(*) filter (where coalesce(is_active,false)) as membros_ativos,
       count(*) as vinculos_total
from public.user_organizations
group by organization_id
order by membros_ativos desc;

-- 6) Dependências de FK em organizations (para saber o impacto de um delete)
select tc.table_name, kcu.column_name, tc.constraint_name
from information_schema.table_constraints tc
join information_schema.key_column_usage kcu
  on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
join information_schema.constraint_column_usage ccu
  on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
where tc.constraint_type = 'FOREIGN KEY'
  and ccu.table_name = 'organizations'
  and ccu.table_schema = 'public'
order by tc.table_name;