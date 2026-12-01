-- ============================================================================
-- VERIFY — backup_logs: tenant, ambiente e lockdown
-- Data: 01/12/2026
-- Ambiente declarado: production + test (banco unico)
-- SOMENTE LEITURA. Termina em ROLLBACK. Nao imprime mensagens de erro,
-- caminhos de arquivo completos nem dados de usuario.
-- ============================================================================

begin;

do $guard$
begin
  if (
    select count(*) from information_schema.columns
     where table_schema = 'public'
       and table_name = 'backup_logs'
       and column_name in ('environment', 'organization_id', 'actor_user_id')
  ) <> 3 then
    raise exception 'VERIFY abortado: aplique antes o FORWARD-BACKUP-LOGS-TENANT-20261201.sql.';
  end if;
end
$guard$;

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- 1. Estrutura: colunas, tipos, constraints, indice e RLS.
select c.column_name,
       c.data_type,
       c.is_nullable,
       c.column_default
  from information_schema.columns c
 where c.table_schema = 'public'
   and c.table_name = 'backup_logs'
   and c.column_name in ('environment', 'organization_id', 'actor_user_id', 'user_id', 'status', 'created_at')
 order by c.column_name;

select conname,
       contype,
       pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.backup_logs'::regclass
   and conname in (
     'backup_logs_environment_check',
     'backup_logs_organization_id_fkey',
     'backup_logs_actor_user_id_fkey'
   )
 order by conname;

select indexname, indexdef
  from pg_indexes
 where schemaname = 'public'
   and tablename = 'backup_logs'
   and indexname = 'idx_backup_logs_environment_org_created';

-- 2. Seguranca: RLS e grants.
select (select relrowsecurity from pg_class where oid = 'public.backup_logs'::regclass) as rls_ligada,
       has_table_privilege('anon', 'public.backup_logs', 'SELECT') as anon_select,
       has_table_privilege('authenticated', 'public.backup_logs', 'SELECT') as authenticated_select,
       has_table_privilege('authenticated', 'public.backup_logs', 'INSERT') as authenticated_insert,
       has_table_privilege('service_role', 'public.backup_logs', 'SELECT') as service_role_select,
       has_table_privilege('service_role', 'public.backup_logs', 'INSERT') as service_role_insert,
       case
         when not has_table_privilege('anon', 'public.backup_logs', 'SELECT')
          and not has_table_privilege('authenticated', 'public.backup_logs', 'SELECT')
          and not has_table_privilege('authenticated', 'public.backup_logs', 'INSERT')
          and has_table_privilege('service_role', 'public.backup_logs', 'SELECT')
          and has_table_privilege('service_role', 'public.backup_logs', 'INSERT')
           then 'OK'
         else 'FALHA'
       end as situacao;

-- 3. Linhas por ambiente e organizacao (sem conteudo de mensagem).
select environment,
       case
         when organization_id is null then 'nula'
         when organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'::uuid then 'production'
         when organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid then 'test/demo'
         else 'outra'
       end as organizacao,
       count(*) as linhas,
       count(*) filter (where status = 'success') as sucesso,
       count(*) filter (where status = 'error') as erro,
       count(*) filter (where actor_user_id is not null) as com_autor,
       max(created_at) as ultimo_registro
  from public.backup_logs
 group by environment, organizacao
 order by environment, organizacao;

rollback;
