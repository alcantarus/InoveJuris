-- ============================================================================
-- FASE 1 ISOLAMENTO — VERIFY INICIAL GERAL (somente leitura, 16/12/2026)
-- Rode ANTES de qualquer lote e guarde a saida inteira (inclui NOTICEs).
-- E a foto do estado real: o inventario em docs/FASE1-ISOLAMENTO-20261216.md
-- foi montado de codigo/migrations, sem acesso ao banco. Onde divergir, o
-- banco vence e o lote correspondente deve ser ajustado antes do FORWARD.
-- Nenhum dado pessoal: estrutura, policies, grants, definicoes e contagens.
-- ============================================================================

-- 1) Todas as tabelas/views public: RLS, n. de policies, org/env, grants.
select c.relname as objeto,
  case c.relkind when 'r' then 'tabela' when 'v' then 'view'
       when 'm' then 'view materializada' when 'p' then 'particionada'
       else c.relkind::text end as tipo,
  c.relrowsecurity as rls_habilitada,
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname) as n_policies,
  exists (select 1 from information_schema.columns i
           where i.table_schema = 'public' and i.table_name = c.relname
             and i.column_name = 'organization_id') as tem_organization_id,
  exists (select 1 from information_schema.columns i
           where i.table_schema = 'public' and i.table_name = c.relname
             and i.column_name = 'environment') as tem_environment,
  coalesce((select string_agg(distinct g.privilege_type, ',' order by g.privilege_type)
              from information_schema.role_table_grants g
             where g.table_schema = 'public' and g.table_name = c.relname
               and g.grantee = 'anon'), '') as grants_anon,
  coalesce((select string_agg(distinct g.privilege_type, ',' order by g.privilege_type)
              from information_schema.role_table_grants g
             where g.table_schema = 'public' and g.table_name = c.relname
               and g.grantee = 'authenticated'), '') as grants_authenticated,
  c.reloptions
from pg_class c
join pg_namespace ns on ns.oid = c.relnamespace
where ns.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
order by c.relkind, c.relname;

-- 2) Policies permissivas de verdade (USING true / sem qual) — risco maximo.
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and (qual is null or qual = 'true' or with_check = 'true')
order by tablename, policyname;

-- 3) Policies que citam organization (quem ja esta no padrao novo).
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public' and coalesce(qual, '') like '%organization%'
order by tablename, policyname;

-- 4) Helpers de claim/RBAC: definicao viva. GUARDAR esta saida e versionar em
--    supabase/migrations/ — hoje _tenant_claim_organization_id() existe no
--    banco sem definicao localizada no repo (lacuna de reprodutibilidade).
--    Conferir em especial: user_can da bypass para superadmin? le a claim
--    organization_id/environment de onde (request.jwt.claims)? falha fechado
--    sem claim?
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
  p.prosecdef as security_definer, pg_get_functiondef(p.oid) as definicao
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('_tenant_claim_organization_id', '_rls_environment',
                    '_rls_can_access', 'user_can', 'user_can_for',
                    '_p0_apply_isolation', '_p0_drop_permissive')
order by p.proname;

-- 5) Executa os helpers (licao v_env: variavel nao declarada so falha em
--    runtime). No SQL Editor nao ha claim de sessao: esperado null/false,
--    nunca erro. Erro aqui = nao aplicar lote nenhum ate corrigir o helper.
do $$
declare v_org uuid; v_env text; v_can boolean;
begin
  v_org := public._tenant_claim_organization_id();
  v_env := public._rls_environment();
  v_can := public.user_can('clients.read');
  raise notice 'helpers ok sem claim: org=% env=% user_can(clients.read)=%',
    coalesce(v_org::text, 'NULL'), coalesce(v_env, 'NULL'), v_can;
end $$;

-- 6) Slugs existentes (os FORWARD abortam se faltar slug que usam).
select slug from public.permissions order by slug;

-- 7) FKs de todas as tabelas public (confirma os backfills pai->filho).
select cl.relname as tabela, con.conname, pg_get_constraintdef(con.oid) as definicao
from pg_constraint con join pg_class cl on cl.oid = con.conrelid
where con.contype = 'f' and con.connamespace = 'public'::regnamespace
order by 1, 2;

-- 8) Contagens por environment+organization e linhas sem organizacao, para
--    toda tabela que tenha as colunas (NOTICE; sem dado pessoal).
do $$
declare r record; r2 record; v_sem bigint;
begin
  for r in
    select c.relname as t,
      exists (select 1 from information_schema.columns i
               where i.table_schema = 'public' and i.table_name = c.relname
                 and i.column_name = 'organization_id') as tem_org,
      exists (select 1 from information_schema.columns i
               where i.table_schema = 'public' and i.table_name = c.relname
                 and i.column_name = 'environment') as tem_env
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public' and c.relkind in ('r', 'p')
    order by c.relname
  loop
    if r.tem_org then
      execute format('select count(*) from public.%I where organization_id is null', r.t)
        into v_sem;
      raise notice '%: sem_organization_id=%', r.t::text, v_sem;
      if r.tem_env then
        for r2 in execute format(
          'select environment::text as env, organization_id as org, count(*) as n
             from public.%I group by 1, 2 order by 1, 2', r.t)
        loop raise notice '%: env=% org=% n=%', r.t::text,
          coalesce(r2.env::text, '(null)'), coalesce(r2.org::text, 'NULL'), r2.n; end loop;
      end if;
    else
      execute format('select count(*) from public.%I', r.t) into v_sem;
      raise notice '%: SEM coluna organization_id, total=%', r.t::text, v_sem;
    end if;
  end loop;
end $$;

-- 9) Views: security_invoker? (sem ele, view roda como dono e fura a RLS
--    das tabelas de baixo para quem tem grant na view)
select c.relname as view, c.reloptions
from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
where ns.nspname = 'public' and c.relkind in ('v', 'm')
order by c.relname;

-- 10) Organizacoes e ambientes existentes (so ids/contagens, sem nome).
select environment, count(*) as usuarios_com_org_padrao
from public.users
where organization_id is not null
group by environment order by environment;
