-- VERIFY-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql
-- Read-only. Executar no SQL Editor após FORWARD-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql.

with cols as (
  select table_name, bool_or(column_name='organization_id') as has_org
  from information_schema.columns
  where table_schema='public'
    and table_name in ('publications','process_sync_log','publication_sync_log')
  group by table_name
),
nulls as (
  select 'publications'::text as table_name, count(*) filter (where organization_id is null) as org_null, count(*) as total from public.publications
  union all
  select 'process_sync_log', count(*) filter (where organization_id is null), count(*) from public.process_sync_log
  union all
  select 'publication_sync_log', count(*) filter (where organization_id is null), count(*) from public.publication_sync_log
),
pols as (
  select tablename,
    bool_or(policyname='P0 sessao') as has_p0,
    count(*) filter (where policyname like 'R org %' and permissive='RESTRICTIVE') as r_org_restrictive,
    count(*) filter (where policyname like 'W org %' and permissive='RESTRICTIVE') as w_org_restrictive
  from pg_policies
  where schemaname='public'
    and tablename in ('publications','process_sync_log','publication_sync_log')
  group by tablename
),
idx as (
  select t.relname as table_name,
    bool_or(i.relname like '%org_env%') as has_org_env_idx
  from pg_class t
  join pg_namespace n on n.oid=t.relnamespace
  join pg_index ix on ix.indrelid=t.oid
  join pg_class i on i.oid=ix.indexrelid
  where n.nspname='public'
    and t.relname in ('publications','process_sync_log','publication_sync_log')
  group by t.relname
),
nn as (
  select table_name, is_nullable
  from information_schema.columns
  where table_schema='public'
    and table_name='process_sync_log'
    and column_name='organization_id'
),
gr as (
  select table_name,
    has_table_privilege('authenticated', format('public.%I',table_name), 'SELECT') as auth_select,
    has_table_privilege('authenticated', format('public.%I',table_name), 'INSERT') as auth_insert,
    has_table_privilege('anon', format('public.%I',table_name), 'SELECT') as anon_select
  from (values ('publications'),('process_sync_log'),('publication_sync_log')) t(table_name)
)
select jsonb_build_object(
  'situacao', case
    when (select count(*) from cols where has_org) = 3
     and (select count(*) from nulls where org_null = 0) = 3
     and (select count(*) from pols where has_p0 and r_org_restrictive>=1 and w_org_restrictive>=1) = 3
     and (select count(*) from idx where has_org_env_idx) = 3
     and exists (select 1 from nn where is_nullable='NO')
     and (select bool_and(auth_select and auth_insert and not anon_select) from gr)
    then 'OK' else 'FALHA' end,
  'colunas', (select jsonb_agg(to_jsonb(c) order by c.table_name) from cols c),
  'nulos', (select jsonb_agg(to_jsonb(n) order by n.table_name) from nulls n),
  'policies', (select jsonb_agg(to_jsonb(p) order by p.tablename) from pols p),
  'indices', (select jsonb_agg(to_jsonb(i) order by i.table_name) from idx i),
  'process_sync_log_org_not_null', exists (select 1 from nn where is_nullable='NO'),
  'grants', (select jsonb_agg(to_jsonb(g) order by g.table_name) from gr g)
) as resultado;

-- Detalhe: linhas ainda NULL (devem ser 0 após backfill determinístico + fallback não ambíguo)
select 'publications' as table_name, id, environment, process_id, process_number, source, external_id
from public.publications where organization_id is null
limit 20;
select 'process_sync_log' as table_name, id, environment, process_id, process_number
from public.process_sync_log where organization_id is null
limit 20;
select 'publication_sync_log' as table_name, id, environment, process_number, tribunal, started_at
from public.publication_sync_log where organization_id is null
limit 20;