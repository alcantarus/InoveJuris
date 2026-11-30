-- VERIFY — Item 4 / endurecimento LOTE 1: leitura
-- Somente leitura. Termina em rollback.

select current_database() as database,
       now() as verificado_em;

-- 1. Policies restritivas criadas
select c.relname as tabela,
       p.polname as policy,
       p.polcmd as comando,
       p.polpermissive as permissiva,
       pg_get_expr(p.polqual, p.polrelid) as using_expr
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and p.polname like 'D demo leitura %'
 order by c.relname;

-- 2. Policies P0 continuam presentes (nao foram removidas)
select c.relname as tabela,
       count(*) filter (where p.polname like 'P0%') as policies_p0,
       count(*) filter (where p.polname like 'D demo leitura %') as restritivas
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('contracts','installments','clients',
                     'financial_transactions','bank_accounts','payments')
 group by c.relname
 order by c.relname;

-- 3. Helper existe e nao e executavel por PUBLIC
select (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
         where n.nspname='public' and p.proname='_rls_demo_allowed') = 1 as helper_ok,
       has_function_privilege('public',
         'public._rls_demo_allowed(text)', 'execute') as publico_pode_executar;

-- 4. Situacao
with checks as (
  select (select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid
           where p.polname like 'D demo leitura %' and c.relname in
             ('contracts','installments','clients','financial_transactions','bank_accounts','payments')) = 6 as restritivas_ok,
         (select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid
           where p.polname like 'P0%' and c.relname in
             ('contracts','installments','clients','financial_transactions','bank_accounts','payments')) >= 6 as p0_preservadas,
         (select bool_and(p.polpermissive = false) from pg_policy p where p.polname like 'D demo leitura %') as todas_restritivas
)
select case when restritivas_ok and p0_preservadas and todas_restritivas
            then 'OK' else 'FALHA' end as situacao,
       restritivas_ok, p0_preservadas, todas_restritivas
  from checks;

rollback;
