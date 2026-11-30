-- VERIFY — DESEMPENHO DO MODULO "USUARIOS & EMPRESAS" (somente leitura).
-- Data: 01/12/2026
-- Rode ANTES e DEPOIS do FORWARD-ORGANIZACAO-PERFORMANCE para comparar.
-- Nada e alterado aqui.
--
-- Como ler:
--   secao 2  -> confirma quais indices existem no caminho critico.
--   secao 3  -> pct_seq alto em user_organizations/organizations significa
--               leitura sem indice (tabela pequena tolera; grande nao).
--   secao 4  -> volume real. Se users tiver milhares de linhas, o gargalo e
--               a tela listar TODAS as pessoas (falta paginacao), nao o indice.

-- 1) Volumes (para dimensionar)
select 'users' as tabela, count(*) as linhas from public.users
union all select 'organizations', count(*) from public.organizations
union all select 'user_organizations', count(*) from public.user_organizations
union all select 'permissions', count(*) from public.permissions
union all select 'permission_aliases', count(*) from public.permission_aliases
union all select 'user_permission_overrides', count(*) from public.user_permission_overrides
union all select 'demo_permissions', count(*) from public.demo_permissions
order by 1;

-- 2) Indices das tabelas usadas pela tela/RPCs
select tablename, indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'users', 'organizations', 'user_organizations',
    'permissions', 'permission_aliases',
    'user_permission_overrides', 'demo_permissions',
    'role_permissions', 'roles'
  )
order by tablename, indexname;

-- 3) Seq scan x Index scan (desde o ultimo reset de estatisticas)
select relname,
       n_live_tup,
       seq_scan,
       idx_scan,
       case
         when coalesce(seq_scan, 0) + coalesce(idx_scan, 0) = 0 then null
         else round(100.0 * coalesce(seq_scan, 0)
                    / (coalesce(seq_scan, 0) + coalesce(idx_scan, 0)), 1)
       end as pct_seq
from pg_stat_user_tables
where relname in (
  'users', 'organizations', 'user_organizations',
  'permissions', 'permission_aliases',
  'user_permission_overrides', 'demo_permissions',
  'role_permissions', 'roles'
)
order by seq_scan desc nulls last;

-- 4) Top consultas (OPCIONAL: so funciona se a extensao pg_stat_statements
--    estiver habilitada). Descomente o bloco se quiser os numeros reais.
--
-- select calls, round(total_exec_time::numeric, 1) as total_ms,
--        round(mean_exec_time::numeric, 2) as media_ms, rows,
--        left(regexp_replace(query, '\s+', ' ', 'g'), 200) as consulta
--   from public.pg_stat_statements
--  where query ilike '%user_organizations%'
--     or query ilike '%user_permission_overrides%'
--     or query ilike '%app_unified_%'
--  order by total_exec_time desc
--  limit 15;

-- 5) Gate: o terreno da otimizacao existe?
select case
  when to_regprocedure('public.app_unified_access(uuid,uuid)') is not null
   and to_regclass('public.user_organizations') is not null
   and to_regclass('public.user_permission_overrides') is not null
  then 'OK' else 'FALHA'
end as medicao;

-- 6) Objetos da otimizacao (antes do FORWARD: as tres colunas vem false).
--    Depois do FORWARD: as tres devem vir true.
select
  to_regprocedure('public.app_unified_people_companies(uuid)') is not null as rpc_people_companies,
  case
    when to_regprocedure('public.app_unified_people_companies(uuid)') is null then false
    else has_function_privilege(
      'authenticated',
      'public.app_unified_people_companies(uuid)',
      'EXECUTE'
    )
  end as authenticated_executa,
  exists (
    select 1 from pg_indexes
     where schemaname = 'public'
       and indexname = 'ix_uo_user_org_active_20261201'
  ) as indice_parcial;
