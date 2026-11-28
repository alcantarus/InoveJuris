-- ============================================================================
-- VERIFY — chave única usada pelo FORWARD-ESCOPO-FUNDACAO (somente leitura)
-- 27/11/2026
--
-- Confere que o ON CONFLICT corrigido tem uma constraint compatível antes de
-- qualquer reexecução. Banco único; production/test são rótulos de environment.
-- Sem valores de configuração nem linhas completas: só definições e contagens.
-- ============================================================================

begin;

select current_database() as database,
       'unique tenant presente' as bloco,
       case when exists (
         select 1 from pg_constraint
          where conrelid = 'public.system_settings'::regclass
            and conname = 'uq_system_settings_key_environment_organization'
            and contype = 'u'
            and pg_get_constraintdef(oid) ilike '%NULLS NOT DISTINCT%'
            and pg_get_constraintdef(oid) ilike '%key%'
            and pg_get_constraintdef(oid) ilike '%environment%'
            and pg_get_constraintdef(oid) ilike '%organization_id%'
       ) then 1 else 0 end as encontrado,
       1 as esperado,
       case when exists (
         select 1 from pg_constraint
          where conrelid = 'public.system_settings'::regclass
            and conname = 'uq_system_settings_key_environment_organization'
            and contype = 'u'
            and pg_get_constraintdef(oid) ilike '%NULLS NOT DISTINCT%'
       ) then 'OK' else 'FALHA' end as situacao

union all

select current_database(), 'pk antiga removida',
       case when exists (
         select 1 from pg_constraint
          where conrelid = 'public.system_settings'::regclass
            and conname = 'system_settings_pkey'
            and contype = 'p'
       ) then 1 else 0 end,
       0,
       case when not exists (
         select 1 from pg_constraint
          where conrelid = 'public.system_settings'::regclass
            and conname = 'system_settings_pkey'
            and contype = 'p'
       ) then 'OK' else 'FALHA' end

union all

select current_database(), 'tenant_test_scope',
       (select count(*) from public.system_settings
         where key = 'tenant_test_scope'
           and environment in ('production', 'test')),
       1,
       case when (select count(*) from public.system_settings
                   where key = 'tenant_test_scope'
                     and environment in ('production', 'test')) = 1
            then 'OK' else 'CONFERIR' end

union all

select current_database(), 'duplicatas na chave',
       (select count(*) from (
          select key, environment, organization_id
            from public.system_settings
           group by 1, 2, 3
          having count(*) > 1
       ) d),
       0,
       case when not exists (
          select 1 from (
            select key, environment, organization_id
              from public.system_settings
             group by 1, 2, 3
            having count(*) > 1
          ) d
       ) then 'OK' else 'FALHA' end

union all

select current_database(), 'helpers',
       (select count(*) from pg_proc p
         where p.pronamespace = 'public'::regnamespace
           and p.proname in ('_rls_organization_id', '_rls_test_shared')),
       2,
       case when (select count(*) from pg_proc p
                   where p.pronamespace = 'public'::regnamespace
                     and p.proname in ('_rls_organization_id', '_rls_test_shared')) = 2
            then 'OK' else 'PENDENTE' end

order by 2;

rollback;
