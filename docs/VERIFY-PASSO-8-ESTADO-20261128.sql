-- ============================================================================
-- VERIFY — diagnóstico do passo 8 (somente leitura)
-- 28/11/2026
--
-- Banco único: `production` e `test` são valores de environment, não bancos
-- separados. Mede auditoria, Storage e views antes de qualquer mudança.
-- Sem dumps, nomes de clientes, conteúdo de arquivos ou linhas completas.
-- Termina em ROLLBACK.
-- ============================================================================

begin;

-- 1. Estrutura de audit_logs
select current_database() as database,
       'audit_logs estrutura' as bloco,
       (select count(*) from information_schema.columns
         where table_schema = 'public'
           and table_name = 'audit_logs'
           and column_name = 'environment') as tem_environment,
       (select count(*) from information_schema.columns
         where table_schema = 'public'
           and table_name = 'audit_logs'
           and column_name = 'organization_id') as tem_organization_id,
       case when (select count(*) from information_schema.columns
                   where table_schema = 'public'
                     and table_name = 'audit_logs'
                     and column_name = 'environment') = 1
                 and (select count(*) from information_schema.columns
                       where table_schema = 'public'
                         and table_name = 'audit_logs'
                         and column_name = 'organization_id') = 1
            then 'OK' else 'PENDENTE' end as situacao;

-- 2. Linhas de audit_logs por ambiente e presença de organization_id.
--    to_jsonb evita erro caso a coluna ainda não exista.
select current_database() as database,
       'audit_logs linhas' as bloco,
       coalesce(to_jsonb(t) ->> 'environment', 'sem environment') as ambiente,
       count(*) as linhas,
       count(*) filter (where to_jsonb(t) ->> 'organization_id' is not null) as com_org,
       count(*) filter (where to_jsonb(t) ->> 'organization_id' is null) as sem_org
  from public.audit_logs t
 group by 3
 order by 3;

-- 3. Buckets de Storage (configuração, não dado de negócio)
select current_database() as database,
       'storage buckets' as bloco,
       count(*) as buckets,
       count(*) filter (where public) as publicos,
       count(*) filter (where not public) as privados
  from storage.buckets;

-- 4. Objetos por bucket: prefixo UUID no início do path identifica o tenant.
select current_database() as database,
       'storage objetos' as bloco,
       o.bucket_id,
       count(*) as objetos,
       count(*) filter (
         where o.name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
       ) as com_prefixo_org,
       count(*) filter (
         where o.name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/'
       ) as sem_prefixo_org
  from storage.objects o
 group by o.bucket_id
 order by o.bucket_id;

-- 5. Policies de Storage (contagens por esquema/tabela)
select current_database() as database,
       'storage policies' as bloco,
       schemaname,
       tablename,
       count(*) as policies,
       count(*) filter (where permissive = 'PERMISSIVE') as permissivas,
       count(*) filter (where permissive = 'RESTRICTIVE') as restritivas
  from pg_policies
 where schemaname = 'storage'
 group by schemaname, tablename
 order by schemaname, tablename;

-- 6. Views públicas: security_invoker e colunas de tenant/ambiente
select current_database() as database,
       'views' as bloco,
       c.relname as objeto,
       coalesce((
         select bool_or(opt like 'security_invoker=on')
           from unnest(c.reloptions) opt
       ), false) as security_invoker,
       (select count(*) from information_schema.columns ic
         where ic.table_schema = 'public'
           and ic.table_name = c.relname
           and ic.column_name = 'organization_id') as tem_organization_id,
       (select count(*) from information_schema.columns ic
         where ic.table_schema = 'public'
           and ic.table_name = c.relname
           and ic.column_name = 'environment') as tem_environment
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relkind = 'v'
 order by c.relname;

-- 7. Resumo para decisão
select current_database() as database,
       'resumo' as bloco,
       (select count(*) from information_schema.columns
         where table_schema = 'public'
           and table_name = 'audit_logs'
           and column_name = 'organization_id') as audit_tem_org,
       (select count(*) from public.audit_logs t
         where to_jsonb(t) ->> 'organization_id' is null) as audit_sem_org,
       (select count(*) from storage.buckets where public) as buckets_publicos,
       (select count(*) from storage.objects o
         where o.name !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/') as objetos_sem_prefixo,
       (select count(*) from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relkind = 'v'
          and not coalesce((
            select bool_or(opt like 'security_invoker=on')
              from unnest(c.reloptions) opt
          ), false)) as views_sem_security_invoker,
       case when (select count(*) from information_schema.columns
                   where table_schema = 'public'
                     and table_name = 'audit_logs'
                     and column_name = 'organization_id') = 1
                 and (select count(*) from storage.buckets where public) = 0
                 and (select count(*) from pg_class c
                       join pg_namespace n on n.oid = c.relnamespace
                      where n.nspname = 'public'
                        and c.relkind = 'v'
                        and not coalesce((
                          select bool_or(opt like 'security_invoker=on')
                            from unnest(c.reloptions) opt
                        ), false)) = 0
            then 'OK' else 'CONFERIR' end as situacao;

rollback;
