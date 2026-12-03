-- VERIFY — Lock-down _backfill_lote*_20261126 — 03/12/2026
-- Somente leitura.
with expected(tbl) as (values
  ('_backfill_lote01_20261126'),('_backfill_lote02_20261126'),('_backfill_lote03_20261126'),
  ('_backfill_lote04_20261126'),('_backfill_lote05_20261126'),('_backfill_lote06_20261126')
),
existing as (
  select e.tbl from expected e
  join pg_class c on c.relname=e.tbl
  join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
),
found as (
  select p.tablename, p.policyname, p.permissive, p.cmd, p.qual, p.with_check
  from pg_policies p join existing e on e.tbl=p.tablename
  where p.schemaname='public' and p.policyname like 'L3 prod lockdown %'
)
select
  case
    when (select count(distinct tablename) from found) = (select count(*) from existing)
     and (select count(*) from found) = (select count(*) from existing)*4
     and (select count(*) from found where permissive='RESTRICTIVE') = (select count(*) from found)
    then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from existing) as tabelas_existentes,
  (select count(*) from found) as policies_encontradas;