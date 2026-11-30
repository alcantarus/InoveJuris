-- VERIFY (somente leitura) — inventario de policies para o endurecimento
-- Item 4 / Fase D. Nao altera nada. Termina em rollback.

select current_database() as database,
       now() as verificado_em;

-- 1. OIDs dos papeles (para interpretar polroles)
select oid, rolname
  from pg_roles
 where rolname in ('anon', 'authenticated', 'service_role', 'public')
 order by rolname;

-- 2. Todas as policies do schema public
select c.relname as tabela,
       p.polname as policy,
       case p.polcmd
         when 'r' then 'SELECT' when 'a' then 'INSERT'
         when 'w' then 'UPDATE' when 'd' then 'DELETE'
         else p.polcmd::text
       end as comando,
       p.polpermissive as permissiva,
       p.polroles::text as roles_oids,
       pg_get_expr(p.polqual, p.polrelid) as using_expr,
       pg_get_expr(p.polwithcheck, p.polrelid) as with_check_expr
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
 order by c.relname, p.polname;

-- 3. Resumo por tabela (quantidade de policies)
select c.relname as tabela,
       count(p.polname) as policies,
       bool_or(c.relrowsecurity) as rls_ativa
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  left join pg_policy p on p.polrelid = c.oid
 where n.nspname = 'public'
   and c.relkind = 'r'
 group by c.relname
 order by policies desc, c.relname;

-- 4. Tabelas com RLS ligado e SEM policy (possivel default deny)
select c.relname as tabela
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relkind = 'r'
   and c.relrowsecurity
   and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
 order by c.relname;

rollback;
