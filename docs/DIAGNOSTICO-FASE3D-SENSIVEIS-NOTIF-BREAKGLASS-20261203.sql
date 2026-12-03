-- DIAGNÓSTICO — Consolidação sensíveis: notifications + break_glass_audits — 03/12/2026
-- Somente leitura. Execute CADA BLOCO separadamente.

-- BLOCO A: break_glass_audits - estrutura, RLS, policies, grants
select c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='break_glass_audits';

select policyname, permissive, cmd, roles, qual, with_check
from pg_policies where schemaname='public' and tablename='break_glass_audits'
order by cmd, policyname;

select grantee, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name='break_glass_audits'
  and grantee in ('anon','authenticated','service_role')
order by grantee, privilege_type;

-- BLOCO B: notifications - identidade (sub vs user_id)
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema='public' and table_name='notifications'
  and column_name in ('id','user_id','organization_id','environment','type','created_at')
order by ordinal_position;

-- Amostra de user_id e checagem de formato
select user_id, pg_typeof(user_id)::text as tipo, count(*) as qtd
from public.notifications
group by user_id, pg_typeof(user_id)::text
order by qtd desc
limit 30;

-- Notificações cujo user_id não existe em users.id (possível órfão / mismatch de identidade)
select n.user_id, count(*) as qtd
from public.notifications n
left join public.users u on u.id::text = n.user_id::text
where u.id is null
group by n.user_id
order by qtd desc
limit 30;

-- Total geral
select count(*) as total_notifications,
       count(distinct user_id) as usuarios_distintos,
       count(*) filter (where user_id is null) as sem_user_id
from public.notifications;