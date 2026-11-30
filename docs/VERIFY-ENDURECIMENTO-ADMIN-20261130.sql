-- VERIFY — Item 4 / endurecimento LOTE 3: administracao e modulos
-- Somente leitura. Termina em rollback.

select current_database() as database,
       now() as verificado_em;

-- 1. Resumo das restritivas por lote
select case
         when p.polname like 'D demo leitura %' then '1-leitura'
         when p.polname like 'D demo escrita %' then '2-escrita'
         else '3-admin'
       end as lote,
       count(*) as policies,
       bool_and(p.polpermissive = false) as todas_restritivas
  from pg_policy p
 where p.polname like 'D demo %'
 group by 1
 order by 1;

-- 2. Policies do lote 3
select c.relname as tabela,
       p.polname as policy,
       case p.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT'
                     when 'w' then 'UPDATE' when 'd' then 'DELETE'
                     else p.polcmd::text end as comando,
       pg_get_expr(p.polqual, p.polrelid) is not null as tem_using,
       pg_get_expr(p.polwithcheck, p.polrelid) is not null as tem_with_check
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and p.polname in (
     select polname from pg_policy
      where polname like 'D demo documentos %'
         or polname like 'D demo membros %'
         or polname like 'D demo config %'
         or polname like 'D demo marketing %'
         or polname like 'D demo backup %'
   )
 order by c.relname, p.polname;

-- 3. Situacao
with checks as (
  select
    (select count(*) from pg_policy p
      where p.polname like 'D demo documentos %') = 3 as p8_ok,
    (select count(*) from pg_policy p
      where p.polname like 'D demo membros %') = 4 as p9_ok,
    (select count(*) from pg_policy p
      where p.polname like 'D demo config %') = 3 as p10_ok,
    (select count(*) from pg_policy p
      where p.polname like 'D demo marketing %') = 16 as p11_ok,
    (select count(*) from pg_policy p
      where p.polname like 'D demo backup %') = 2 as p12_ok,
    (select count(*) from pg_policy p
      where p.polname like 'D demo leitura %') = 6 as lote1_ok,
    (select count(*) from pg_policy p
      where p.polname like 'D demo escrita %') = 15 as lote2_ok,
    (select bool_and(p.polpermissive = false) from pg_policy p
      where p.polname like 'D demo %') as todas_restritivas
)
select case when p8_ok and p9_ok and p10_ok and p11_ok and p12_ok
                 and lote1_ok and lote2_ok and todas_restritivas
            then 'OK' else 'FALHA' end as situacao,
       p8_ok, p9_ok, p10_ok, p11_ok, p12_ok, lote1_ok, lote2_ok, todas_restritivas
  from checks;

rollback;
