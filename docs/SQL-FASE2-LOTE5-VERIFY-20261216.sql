-- FASE 2 LOTE 5 — VERIFY (somente leitura, 16/12/2026): índices das
-- consultas paginadas e contagens por escopo acima dos tetos antigos.
select indexname, tablename from pg_indexes
 where schemaname = 'public'
   and tablename in ('financial_transactions','installments','payments',
                     'publications','clients','processes','contracts')
 order by tablename, indexname;
select environment, organization_id, count(*) as transacoes
  from public.financial_transactions group by 1,2 order by 1,2;
select environment, organization_id, count(*) as publicacoes
  from public.publications group by 1,2 order by 1,2;
select environment, organization_id, count(*) as pessoas
  from public.clients group by 1,2 order by 1,2;
