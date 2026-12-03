-- VERIFY — Hotfix2 Onda 6G notifications — 03/12/2026
select case
  when count(*)=4
   and count(*) filter (where coalesce(qual,'') ilike '%dashboard.read%' or coalesce(with_check,'') ilike '%dashboard.read%')=4
  then 'OK' else 'INVESTIGAR' end as situacao,
  count(*) as policies_encontradas
from pg_policies
where schemaname='public' and tablename='notifications' and policyname like 'L3 prod crud notifications %';
