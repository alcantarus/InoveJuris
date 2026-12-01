-- ============================================================================
-- VERIFY — system_settings: grants fechados e segredo fora do navegador
-- Data: 01/12/2026
-- Ambiente declarado: production + test (banco unico)
-- SOMENTE LEITURA. Termina em ROLLBACK. Nao imprime valores de configuracao,
-- senha nem tokens: apenas contagens e booleanos.
-- ============================================================================

begin;

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

-- 1. Grants efetivos e RLS.
select has_table_privilege('anon', 'public.system_settings', 'SELECT') as anon_select,
       has_table_privilege('authenticated', 'public.system_settings', 'SELECT') as authenticated_select,
       has_table_privilege('service_role', 'public.system_settings', 'SELECT') as service_role_select,
       has_table_privilege('service_role', 'public.system_settings', 'INSERT') as service_role_insert,
       has_table_privilege('service_role', 'public.system_settings', 'UPDATE') as service_role_update,
       (select relrowsecurity from pg_class where oid = 'public.system_settings'::regclass) as rls_ligada,
       (
         select count(*)
           from pg_class c,
                aclexplode(c.relacl) a
          where c.oid = 'public.system_settings'::regclass
            and a.grantee = 0
            and a.privilege_type = 'SELECT'
       ) as grants_select_para_public,
       case
         when not has_table_privilege('anon', 'public.system_settings', 'SELECT')
          and not has_table_privilege('authenticated', 'public.system_settings', 'SELECT')
          and has_table_privilege('service_role', 'public.system_settings', 'SELECT')
           then 'OK'
         else 'FALHA'
       end as situacao;

-- 2. Inventario por ambiente. Nenhum valor e exibido.
select environment,
       count(*) as linhas,
       count(*) filter (where key = 'smtp_config') as smtp_config,
       count(*) filter (where key like 'email_oauth_%') as oauth_tokens,
       count(*) filter (where key = 'smtp_config' and value ? 'password') as smtp_com_senha,
       count(*) filter (where key = 'smtp_config' and value ? 'pass') as smtp_com_pass_legado,
       count(*) filter (where key in (
         'appearance', 'backup_schedules', 'backup_status', 'dashboard_goals',
         'general_preferences', 'last_backup_date', 'maintenance_mode',
         'office_logo', 'session_timeout', 'smtp_config', 'webhooks'
       )) as chaves_entregues_ao_cliente
  from public.system_settings
 group by environment
 order by environment;

-- 3. Chaves que o GET /api/settings entrega, sem valores.
select key, environment, count(*) as linhas
  from public.system_settings
 where key in (
   'appearance', 'backup_schedules', 'backup_status', 'dashboard_goals',
   'general_preferences', 'last_backup_date', 'maintenance_mode',
   'office_logo', 'session_timeout', 'smtp_config', 'webhooks'
 )
 group by key, environment
 order by key, environment;

rollback;
