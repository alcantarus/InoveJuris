-- VERIFY-MEDICAO-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql
-- Objetivo: medir impacto de adicionar organization_id em
--   publications, process_sync_log, publication_sync_log.
-- Read-only: nao altera dados.
-- Executar no SQL Editor (agente nao executa SQL).

-- 1) Presenca da coluna organization_id
select
  t.table_name,
  exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = t.table_name
      and c.column_name = 'organization_id'
  ) as has_organization_id
from (values
  ('publications'),
  ('process_sync_log'),
  ('publication_sync_log')
) as t(table_name)
order by t.table_name;

-- 2) Contagens gerais e backfillabilidade (dinamico; seguro se organization_id nao existir)
do $$
declare
  r record;
  has_org boolean;
  sql text;
begin
  drop table if exists pg_temp._medicao_org_sync_pub;
  create temp table _medicao_org_sync_pub (
    table_name text,
    medicao jsonb
  ) on commit drop;

  for r in
    select * from (values
      ('publications'::text),
      ('process_sync_log'::text),
      ('publication_sync_log'::text)
    ) as t(table_name)
  loop
    select exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = r.table_name and c.column_name = 'organization_id'
    ) into has_org;

    if r.table_name = 'publications' then
      if has_org then
        sql := $q$
          select jsonb_build_object(
            'total', count(*),
            'org_null', count(*) filter (where organization_id is null),
            'process_id_null', count(*) filter (where process_id is null),
            'backfill_via_process', count(*) filter (
              where organization_id is null and process_id is not null and exists (
                select 1 from public.processes p where p.id = publications.process_id and p.organization_id is not null
              )
            ),
            'process_sem_org', count(*) filter (
              where organization_id is null and process_id is not null and not exists (
                select 1 from public.processes p where p.id = publications.process_id and p.organization_id is not null
              )
            ),
            'sem_processo_sem_org', count(*) filter (where organization_id is null and process_id is null)
          ) from public.publications
        $q$;
      else
        sql := $q$
          select jsonb_build_object(
            'total', count(*),
            'org_null', count(*),
            'process_id_null', count(*) filter (where process_id is null),
            'backfill_via_process', count(*) filter (
              where process_id is not null and exists (
                select 1 from public.processes p where p.id = publications.process_id and p.organization_id is not null
              )
            ),
            'process_sem_org', count(*) filter (
              where process_id is not null and not exists (
                select 1 from public.processes p where p.id = publications.process_id and p.organization_id is not null
              )
            ),
            'sem_processo_sem_org', count(*) filter (where process_id is null)
          ) from public.publications
        $q$;
      end if;

    elsif r.table_name = 'process_sync_log' then
      if has_org then
        sql := $q$
          select jsonb_build_object(
            'total', count(*),
            'org_null', count(*) filter (where organization_id is null),
            'process_id_null', count(*) filter (where process_id is null),
            'backfill_via_process', count(*) filter (
              where organization_id is null and process_id is not null and exists (
                select 1 from public.processes p where p.id = process_sync_log.process_id and p.organization_id is not null
              )
            ),
            'process_sem_org', count(*) filter (
              where organization_id is null and process_id is not null and not exists (
                select 1 from public.processes p where p.id = process_sync_log.process_id and p.organization_id is not null
              )
            )
          ) from public.process_sync_log
        $q$;
      else
        sql := $q$
          select jsonb_build_object(
            'total', count(*),
            'org_null', count(*),
            'process_id_null', count(*) filter (where process_id is null),
            'backfill_via_process', count(*) filter (
              where process_id is not null and exists (
                select 1 from public.processes p where p.id = process_sync_log.process_id and p.organization_id is not null
              )
            ),
            'process_sem_org', count(*) filter (
              where process_id is not null and not exists (
                select 1 from public.processes p where p.id = process_sync_log.process_id and p.organization_id is not null
              )
            )
          ) from public.process_sync_log
        $q$;
      end if;

    else -- publication_sync_log
      if has_org then
        sql := $q$
          select jsonb_build_object(
            'total', count(*),
            'org_null', count(*) filter (where organization_id is null),
            'process_number_null', count(*) filter (where process_number is null or btrim(process_number) = ''),
            'backfill_via_process_number', count(*) filter (
              where organization_id is null
                and process_number is not null and btrim(process_number) <> ''
                and exists (
                  select 1 from public.processes p
                  where regexp_replace(p.number::text, '\D', '', 'g') = regexp_replace(publication_sync_log.process_number::text, '\D', '', 'g')
                    and p.organization_id is not null
                )
            )
          ) from public.publication_sync_log
        $q$;
      else
        sql := $q$
          select jsonb_build_object(
            'total', count(*),
            'org_null', count(*),
            'process_number_null', count(*) filter (where process_number is null or btrim(process_number) = ''),
            'backfill_via_process_number', count(*) filter (
              where process_number is not null and btrim(process_number) <> ''
                and exists (
                  select 1 from public.processes p
                  where regexp_replace(p.number::text, '\D', '', 'g') = regexp_replace(publication_sync_log.process_number::text, '\D', '', 'g')
                    and p.organization_id is not null
                )
            )
          ) from public.publication_sync_log
        $q$;
      end if;
    end if;

    execute format('insert into pg_temp._medicao_org_sync_pub(table_name, medicao) select %L, (%s)', r.table_name, sql);
  end loop;
end $$;

select table_name, medicao
from pg_temp._medicao_org_sync_pub
order by table_name;

-- 3) Distribuicao por environment e organization_id (dinamico)
do $$
declare
  r record;
  has_org boolean;
  sql text;
begin
  drop table if exists pg_temp._dist_org_sync_pub;
  create temp table _dist_org_sync_pub (
    table_name text,
    environment text,
    organization_id uuid,
    rows bigint
  ) on commit drop;

  for r in
    select * from (values ('publications'::text), ('process_sync_log'::text), ('publication_sync_log'::text)) t(table_name)
  loop
    select exists (
      select 1 from information_schema.columns c
      where c.table_schema='public' and c.table_name=r.table_name and c.column_name='organization_id'
    ) into has_org;

    if has_org then
      sql := format('select %L, environment::text, organization_id, count(*)::bigint from public.%I group by environment, organization_id', r.table_name, r.table_name);
    else
      sql := format('select %L, environment::text, null::uuid, count(*)::bigint from public.%I group by environment', r.table_name, r.table_name);
    end if;
    execute format('insert into pg_temp._dist_org_sync_pub %s', sql);
  end loop;
end $$;

select * from pg_temp._dist_org_sync_pub order by table_name, environment, organization_id nulls first;

-- 4) Policies atuais (RLS)
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('publications','process_sync_log','publication_sync_log')
order by tablename, policyname;

-- 5) Indices/unique
select
  t.relname as table_name,
  i.relname as index_name,
  ix.indisunique as is_unique,
  array_agg(a.attname order by x.n) as columns
from pg_class t
join pg_namespace n on n.oid = t.relnamespace
join pg_index ix on ix.indrelid = t.oid
join pg_class i on i.oid = ix.indexrelid
join unnest(ix.indkey) with ordinality as x(attnum, n) on true
join pg_attribute a on a.attrelid = t.oid and a.attnum = x.attnum
where n.nspname = 'public'
  and t.relname in ('publications','process_sync_log','publication_sync_log')
group by t.relname, i.relname, ix.indisunique
order by t.relname, i.relname;

-- 6) Colunas relevantes (tipo/null/default)
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('publications','process_sync_log','publication_sync_log')
  and column_name in ('id','process_id','process_number','environment','organization_id','source','external_id')
order by table_name, column_name;

-- 7) Possiveis conflitos se unique de publications incluir organization_id
-- (apenas diagnostico; NAO sugere mudar constraint automaticamente)
select
  source,
  external_id,
  environment,
  count(*) as total,
  count(distinct coalesce(process_id::text, '<null>')) as processos_distintos
from public.publications
group by source, external_id, environment
having count(*) > 1
order by total desc
limit 50;
