-- VERIFY — Item 4 / endurecimento LOTE 2: escrita
-- Somente leitura. Termina em rollback.

select current_database() as database,
       now() as verificado_em;

-- 1. Policies restritivas de escrita
select c.relname as tabela,
       p.polname as policy,
       case p.polcmd when 'a' then 'INSERT' when 'w' then 'UPDATE'
                     when 'd' then 'DELETE' else p.polcmd::text end as comando,
       p.polpermissive as permissiva,
       pg_get_expr(p.polqual, p.polrelid) is not null as tem_using,
       pg_get_expr(p.polwithcheck, p.polrelid) is not null as tem_with_check
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and p.polname like 'D demo escrita %'
 order by c.relname, p.polname;

-- 2. Leitura do lote 1 continua intacta
select count(*) filter (where p.polname like 'D demo leitura %') as leitura_preservada,
       count(*) filter (where p.polname like 'D demo escrita %') as escrita_criada
  from pg_policy p;

-- 3. Situacao
with checks as (
  select
    (select count(*) from pg_policy p where p.polname like 'D demo escrita %') = 15 as quorum_ok,
    (select bool_and(p.polpermissive = false) from pg_policy p
      where p.polname like 'D demo escrita %') as todas_restritivas,
    (select count(*) from pg_policy p
      where p.polname like 'D demo escrita %' and p.polcmd = 'w'
        and pg_get_expr(p.polwithcheck, p.polrelid) is not null) = 5 as update_com_check,
    (select count(*) from pg_policy p where p.polname like 'D demo leitura %') = 6 as leitura_ok
)
select case when quorum_ok and todas_restritivas and update_com_check and leitura_ok
            then 'OK' else 'FALHA' end as situacao,
       quorum_ok, todas_restritivas, update_com_check, leitura_ok
  from checks;

rollback;
