-- VERIFY — Ajuste L2/D demo fin_tx insert para recebimentos via receivables (20261202)
select policyname, permissive, with_check
from pg_policies
where schemaname='public' and tablename='financial_transactions'
  and policyname in ('L2 test crud fin_tx insert','D demo escrita financeiro insert');

select case when count(*)=2
  and count(*) filter (where with_check ilike '%receivables.create%')=2
  then 'OK' else 'INVESTIGAR' end as situacao
from pg_policies
where schemaname='public' and tablename='financial_transactions'
  and policyname in ('L2 test crud fin_tx insert','D demo escrita financeiro insert');
