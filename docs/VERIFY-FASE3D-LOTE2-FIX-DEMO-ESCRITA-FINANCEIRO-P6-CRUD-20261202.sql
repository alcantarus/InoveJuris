-- VERIFY — Fix D demo escrita financeiro p6 aceita CRUD novo — 02/12/2026
select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname='public' and tablename='financial_transactions'
  and policyname in ('D demo escrita financeiro insert','D demo escrita financeiro update','D demo escrita financeiro delete')
order by cmd, policyname;

with expected(name) as (
  values ('D demo escrita financeiro insert'),('D demo escrita financeiro update'),('D demo escrita financeiro delete')
), found as (
  select policyname, permissive, qual, with_check from pg_policies
  where schemaname='public' and policyname in (select name from expected)
)
select case when (select count(*) from found)=3
  and (select count(*) from found where permissive='RESTRICTIVE')=3
  and (select count(*) from found where coalesce(qual,'') ilike '%user_can%' or coalesce(with_check,'') ilike '%user_can%')>=3
  then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_encontradas,
  (select count(*) from found where permissive='RESTRICTIVE') as restritivas,
  (select count(*) from public.backup_fase3d_lote2_fix_demo_escrita_p6_20261202) as backup_rows;
