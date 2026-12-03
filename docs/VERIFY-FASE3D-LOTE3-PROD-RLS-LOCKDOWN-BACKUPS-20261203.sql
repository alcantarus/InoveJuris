-- VERIFY — Fase 3D Lote 3: Lock-down de backups/artifacts PRODUÇÃO — 03/12/2026
-- Somente leitura. Verifica apenas tabelas que existem.
with existing_tables(tbl) as (
  select c.relname
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r','p')
    and c.relname in (
      '_backfill_lote01','_backfill_lote02','_backfill_lote03','_backfill_lote04','_backfill_lote05','_backfill_lote06',
      'backup_audit_logs_exclusao_20261128',
      'backup_dados_receivable_20261127',
      'backup_fase3d_lote3_aperto_delete_20261203',
      'backup_logs',
      'backup_session_timeout_20261129'
    )
),
found as (
  select p.tablename, p.policyname, p.permissive, p.cmd, p.qual, p.with_check
  from pg_policies p
  join existing_tables e on e.tbl = p.tablename
  where p.schemaname = 'public'
    and p.policyname like 'L3 prod lockdown %'
),
expected as (
  select e.tbl, cmd from existing_tables e
  cross join (values ('select'),('insert'),('update'),('delete')) as c(cmd)
)
select
  case
    when (select count(distinct tablename) from found) = (select count(*) from existing_tables)
     and (select count(*) from found) = (select count(*) from expected)
     and (select count(*) from found where permissive='RESTRICTIVE') = (select count(*) from found)
     and (select count(*) from found where coalesce(qual,'') = 'false' or coalesce(with_check,'') = 'false') = (select count(*) from found)
    then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from existing_tables) as tabelas_existentes,
  (select count(distinct tablename) from found) as tabelas_com_policies,
  (select count(*) from found) as total_policies,
  (select count(*) from public.backup_fase3d_lote3_prod_rls_lockdown_backups_20261203) as backup_rows;