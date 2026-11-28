-- ============================================================================
-- VERIFY — exposição de exec_sql no banco (somente leitura)
-- 27/11/2026
--
-- Confere que a função exec_sql (se existir) NÃO é executável por
-- anon/authenticated/public. F3 revogou grants, não removeu a função.
-- service_role é informativo: é uso exclusivo do servidor.
-- Banco único; production/test são rótulos de environment.
-- Sem nomes de usuários, SQL arbitrário ou linhas completas.
-- ============================================================================

begin;

select current_database() as database,
       'funcao exec_sql presente' as bloco,
       (select count(*) from pg_proc where proname = 'exec_sql') as encontrado,
       1 as esperado,
       case when (select count(*) from pg_proc where proname = 'exec_sql') = 1
            then 'OK — presente, grants restritos' else 'CONFERIR' end as situacao

union all

select current_database(), 'exec anon',
       (select count(*) from pg_proc p
         where p.proname = 'exec_sql'
           and has_function_privilege('anon', p.oid, 'EXECUTE')),
       0,
       case when not exists (
         select 1 from pg_proc p
          where p.proname = 'exec_sql'
            and has_function_privilege('anon', p.oid, 'EXECUTE')
       ) then 'OK' else 'FALHA' end

union all

select current_database(), 'exec authenticated',
       (select count(*) from pg_proc p
         where p.proname = 'exec_sql'
           and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
       0,
       case when not exists (
         select 1 from pg_proc p
          where p.proname = 'exec_sql'
            and has_function_privilege('authenticated', p.oid, 'EXECUTE')
       ) then 'OK' else 'FALHA' end

union all

select current_database(), 'exec public',
       (select count(*) from pg_proc p
         where p.proname = 'exec_sql'
           and has_function_privilege('public', p.oid, 'EXECUTE')),
       0,
       case when not exists (
         select 1 from pg_proc p
          where p.proname = 'exec_sql'
            and has_function_privilege('public', p.oid, 'EXECUTE')
       ) then 'OK' else 'FALHA' end

union all

select current_database(), 'exec service_role',
       (select count(*) from pg_proc p
         where p.proname = 'exec_sql'
           and has_function_privilege('service_role', p.oid, 'EXECUTE')),
       null,
       'INFO'

order by 2;

rollback;
