-- PARCEIROS F0 — VERIFY (somente leitura). Rode ANTES e DEPOIS do FORWARD.
-- Antes: confira órfãos/divergentes (o FORWARD aborta se houver).
-- Depois: grants de anon = 0, policies parceiros*, view security_invoker.

select 'vinculos_total' as check_name, count(*)::text as valor from public.client_relationships
union all
select 'vinculos_sem_org', count(*)::text from public.client_relationships r
  join public.clients c on c.id = r.client_id where c.organization_id is null
union all
select 'vinculos_cruzando_org_env', count(*)::text
  from public.client_relationships r
  join public.clients menor on menor.id = r.client_id
  join public.clients resp on resp.id = r.related_client_id
 where menor.organization_id is distinct from resp.organization_id
    or menor.environment is distinct from r.environment
    or resp.environment is distinct from r.environment;

select grantee, privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public'
   and table_name in ('client_relationships', 'v_client_guardians')
 order by table_name, grantee, privilege_type;

select policyname, cmd, permissive, roles, qual, with_check
  from pg_policies
 where schemaname = 'public' and tablename = 'client_relationships'
 order by policyname;

select c.relname, c.reloptions
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('v_client_guardians', 'client_relationships');

select column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public' and table_name = 'client_relationships'
 order by ordinal_position;
