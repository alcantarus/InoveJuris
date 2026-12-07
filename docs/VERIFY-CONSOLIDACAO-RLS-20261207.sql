-- ============================================================================
-- VERIFY (somente leitura) - Consolidação final de RLS - 07/12/2026
-- ============================================================================

-- 1) Cobertura: todas as tabelas de public com RLS (esperado: sem_rls = 0)
select count(*) filter (where c.relrowsecurity) as com_rls,
       count(*) filter (where not c.relrowsecurity) as sem_rls,
       count(*) as total
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r';

-- 2) Policies totalmente permissivas (esperado: 0)
select count(*) as permissivas
  from pg_policies
 where schemaname = 'public' and (qual = 'true' or with_check = 'true');

-- 3) Grants de anon em tabelas internas de backup (esperado: 0 linhas)
select table_name, privilege_type
  from information_schema.role_table_grants
 where grantee = 'anon'
   and table_schema = 'public'
   and (table_name like 'backup\_%' or table_name like '%\_backup%' or table_name like '\_%')
 order by table_name, privilege_type;

-- 4) Grants de anon em tabelas de negócio (esperado: apenas fluxos públicos:
--    client_onboarding_tokens, clients, commission_payments, contracts,
--    indicators, indicator_tokens, organizations e views do portal)
select table_name, string_agg(privilege_type, ',' order by privilege_type) as privilegios
  from information_schema.role_table_grants
 where grantee = 'anon' and table_schema = 'public'
 group by table_name
 order by table_name;

-- 5) Funções SECURITY DEFINER executáveis por anon (esperado: conjunto
--    documentado de helpers de sessão/token e RPCs públicas)
select count(*) as funcoes_anon
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.prosecdef
   and has_function_privilege('anon', p.oid, 'EXECUTE');

-- 6) Políticas que citam anon (esperado: apenas fluxos públicos/portal/onboarding)
select tablename, policyname, cmd
  from pg_policies
 where schemaname = 'public' and 'anon' = any(roles)
 order by tablename, policyname;
