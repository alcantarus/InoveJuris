-- VERIFY — Hotfix Onda 6G notifications — 03/12/2026
-- Somente leitura.
select tablename, policyname, permissive, cmd, qual, with_check
from pg_policies
where schemaname='public' and tablename='notifications' and policyname like 'L3 prod crud notifications %'
order by cmd;

with found as (
  select policyname, qual, with_check
  from pg_policies
  where schemaname='public' and tablename='notifications' and policyname like 'L3 prod crud notifications %'
)
select case
  when (select count(*) from found)=4
   and (select count(*) from found where coalesce(qual,'') ilike '%_rls_claims%' or coalesce(with_check,'') ilike '%_rls_claims%')=4
   and (select count(*) from found where coalesce(qual,'') ilike '%_rls_user_id%' or coalesce(with_check,'') ilike '%_rls_user_id%')=0
  then 'OK' else 'INVESTIGAR' end as situacao,
  (select count(*) from found) as policies_encontradas;
