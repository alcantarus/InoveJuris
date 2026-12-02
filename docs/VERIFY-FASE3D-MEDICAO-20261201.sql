-- ============================================================================
-- VERIFY — FASE 3D / LOTE 0: MEDIÇÃO (SOMENTE LEITURA) — 02/12/2026
-- ============================================================================
-- Objetivo: medir o terreno ANTES de qualquer backfill/policy da Fase 3D.
--
-- Como rodar: Supabase > SQL Editor > colar este arquivo > Run.
-- Copie a coluna "medicao" (uma linha JSONB) e salve como evidência.
--
-- O que este script faz:
--   - NÃO cria, altera ou apaga nada (sem DDL/DML);
--   - abre uma transação e termina em ROLLBACK, por segurança;
--   - devolve UMA linha com a coluna "medicao" (JSONB).
--
-- O que ele mede:
--   1. organizações (total, demo, produção);
--   2. usuários (total, ativos, expirados, superadmins, environment);
--   3. distribuição das flags canAccess*;
--   4. membership (role_id nulo, role_key nulo/inválido, usuários ativos sem
--      vínculo, referências inválidas);
--   5. catálogo de permissões/perfis (CRUD vs legado);
--   6. RLS: tabelas sem RLS, tabelas só com policies permissivas, policies
--      que liberam tudo, tabelas com organization_id sem policy de tenant;
--   7. divergência flags x CRUD em PRODUÇÃO, por módulo, com lista de quem
--      perderia/ganharia acesso se o switch fosse feito hoje;
--   8. gate "pode_iniciar_backfill" e recomendações.
--
-- O que NÃO é medido aqui (auditoria estática de código, não SQL):
--   - rotas service_role sem serverCan;
--   - páginas/botões sem useCan/BtnAcao.
--   Para isso, rodar a auditoria de rotas descrita no fim deste arquivo.
--
-- Como ler:
--   - "situacao" = OK ......... integridade mínima para iniciar o Lote 1;
--   - "situacao" = ATENCAO_* .. corrigir o item indicado antes do backfill;
--   - "divergencia_producao.por_modulo" mostra, por módulo:
--       flag_true  = membros com a flag antiga ligada;
--       crud_true  = membros com a chave CRUD equivalente no banco;
--       perderiam  = flag ligada, CRUD ausente (backfill obrigatório);
--       ganhariam  = CRUD presente, flag desligada;
--       crud_create/update/delete_true = quantos já têm escrita no CRUD.
--   - "rls.so_permissivas_lista" são candidatas naturais a AS RESTRICTIVE.
--
-- Regra permanente: banco único; production/test são valores de environment.
-- ============================================================================

begin;

with
-- ---------------------------------------------------------------------------
-- 1) Organizações
-- ---------------------------------------------------------------------------
orgs as (
  select
    count(*) as total,
    count(*) filter (where coalesce(o.is_demo, false)) as demo,
    count(*) filter (where not coalesce(o.is_demo, false)) as producao,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'name', o.name,
          'slug', to_jsonb(o)->>'slug',
          'is_demo', coalesce(o.is_demo, false)
        )
        order by coalesce(o.is_demo, false) desc, o.name
      ),
      '[]'::jsonb
    ) as lista
  from public.organizations o
),

-- ---------------------------------------------------------------------------
-- 2) Usuários
-- ---------------------------------------------------------------------------
users_base as (
  select
    count(*) as total,
    count(*) filter (where expiration_date is null or expiration_date >= current_date) as ativos,
    count(*) filter (where expiration_date is not null and expiration_date < current_date) as expirados,
    count(*) filter (where coalesce(is_superadmin, false)) as superadmins,
    count(*) filter (where expiration_date is null) as sem_expiracao
  from public.users
),
users_env as (
  select
    coalesce(to_jsonb(u)->>'environment', 'sem_coluna_environment') as env,
    count(*) as n
  from public.users u
  group by 1
),
users_env_json as (
  select coalesce(jsonb_object_agg(env, n), '{}'::jsonb) as j
  from users_env
),

-- ---------------------------------------------------------------------------
-- 3) Flags canAccess*
-- ---------------------------------------------------------------------------
flag_list(flag) as (
  values
    ('canAccessDashboard'),
    ('canAccessClients'),
    ('canAccessLawyers'),
    ('canAccessProcesses'),
    ('canAccessContracts'),
    ('canAccessReceivables'),
    ('canAccessCashFlow'),
    ('canAccessProducts'),
    ('canAccessIndicators'),
    ('canAccessReports'),
    ('canAccessPrazos'),
    ('canAccessCalendario'),
    ('canAccessPublicacoes'),
    ('canAccessDocuments'),
    ('canAccessDocTemplates'),
    ('canAccessDocGeneration'),
    ('canAccessLeads'),
    ('canAccessUsers'),
    ('canAccessSettings'),
    ('canAccessAudit'),
    ('canAccessFinance'),
    ('canAccessProdEnv'),
    ('canAccessTestEnv')
),
flags_stats as (
  select
    (select count(*)
       from information_schema.columns
      where table_schema = 'public'
        and table_name = 'users'
        and column_name like 'canAccess%') as colunas_canaccess,
    coalesce(
      (
        select jsonb_agg(
                 jsonb_build_object(
                   'flag', f.flag,
                   'total_true',
                     (select count(*)
                        from public.users u
                       where coalesce((to_jsonb(u)->>f.flag)::boolean, false)),
                   'ativos_true',
                     (select count(*)
                        from public.users u
                       where (u.expiration_date is null or u.expiration_date >= current_date)
                         and coalesce((to_jsonb(u)->>f.flag)::boolean, false))
                 )
                 order by f.flag
               )
          from flag_list f
      ),
      '[]'::jsonb
    ) as por_flag
),

-- ---------------------------------------------------------------------------
-- 4) Membership
-- ---------------------------------------------------------------------------
membership as (
  select
    (select count(*) from public.user_organizations) as total,
    (select count(*) from public.user_organizations where is_active) as ativos,
    (select count(*) from public.user_organizations where role_id is null) as role_id_null,
    (select count(*) from public.user_organizations where is_active and role_id is null) as role_id_null_ativos,
    (select count(*) from public.user_organizations where role_key is null) as role_key_null,
    (select count(*) from public.user_organizations where is_active and role_key is null) as role_key_null_ativos,
    (select count(*)
       from public.user_organizations
      where role_key is not null
        and role_key not in ('admin','lawyer','assistant','viewer')) as role_key_invalido,
    (select count(*)
       from public.users u
      where (u.expiration_date is null or u.expiration_date >= current_date)
        and not exists (
          select 1 from public.user_organizations uo
           where uo.user_id = u.id and uo.is_active
        )) as ativos_sem_membership,
    (select count(*)
       from public.user_organizations uo
      where not exists (
        select 1 from public.organizations o where o.id = uo.organization_id
      )) as org_invalida,
    (select count(*)
       from public.user_organizations uo
      where not exists (
        select 1 from public.users u where u.id = uo.user_id
      )) as user_invalido,
    (select count(*)
       from public.users u
      where coalesce((to_jsonb(u)->>'canAccessProdEnv')::boolean, false)) as com_flag_prod,
    (select count(*)
       from public.users u
      where coalesce((to_jsonb(u)->>'canAccessProdEnv')::boolean, false)
        and not exists (
          select 1
            from public.user_organizations uo
            join public.organizations o on o.id = uo.organization_id
           where uo.user_id = u.id
             and uo.is_active
             and not coalesce(o.is_demo, false)
        )) as com_flag_prod_sem_membership_prod,
    coalesce(
      (
        select jsonb_agg(
                 jsonb_build_object(
                   'organization_id', organization_id,
                   'vinculos', vinculos,
                   'ativos', ativos,
                   'admins', admins
                 )
                 order by organization_id
               )
          from (
            select
              organization_id,
              count(*) as vinculos,
              count(*) filter (where is_active) as ativos,
              count(*) filter (where is_active and role_key = 'admin') as admins
            from public.user_organizations
            group by organization_id
          ) s
      ),
      '[]'::jsonb
    ) as por_org
),

-- ---------------------------------------------------------------------------
-- 5) Catálogo de permissões e perfis
-- ---------------------------------------------------------------------------
catalogo as (
  select
    (select count(*) from public.permissions) as permissions_total,
    (select count(*)
       from public.permissions
      where slug ~ '\.(read|create|update|delete)$') as permissions_crud,
    (select count(*)
       from public.permissions
      where slug !~ '\.(read|create|update|delete)$') as permissions_legado,
    (select count(*) from public.roles) as roles_total,
    coalesce(
      (
        select jsonb_object_agg(
                 coalesce(environment, 'sem_environment'),
                 n
               )
          from (
            select to_jsonb(r)->>'environment' as environment, count(*) as n
              from public.roles r
             group by 1
          ) s
      ),
      '{}'::jsonb
    ) as roles_por_environment,
    (select count(*) from public.role_permissions) as role_permissions_total,
    case
      when to_regclass('public.permission_aliases') is null then null
      else (xpath(
        '/row/c/text()',
        query_to_xml(
          'select count(*) as c from public.permission_aliases',
          false, true, ''
        )
      ))[1]::text::bigint
    end as permission_aliases_total,
    case
      when to_regclass('public.demo_permissions') is null then null
      else (xpath(
        '/row/c/text()',
        query_to_xml(
          'select count(*) as c from public.demo_permissions',
          false, true, ''
        )
      ))[1]::text::bigint
    end as demo_permissions_total
),

-- ---------------------------------------------------------------------------
-- 6) RLS
-- ---------------------------------------------------------------------------
rls_tabs as (
  select
    c.oid,
    c.relname,
    c.relrowsecurity,
    (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
    (select count(*)
       from pg_policy p
      where p.polrelid = c.oid and p.polpermissive) as permissivas,
    (select count(*)
       from pg_policy p
      where p.polrelid = c.oid and not p.polpermissive) as restritivas
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
),
org_tabs as (
  select c.oid, c.relname, c.relrowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and exists (
      select 1
        from information_schema.columns col
       where col.table_schema = 'public'
         and col.table_name = c.relname
         and col.column_name = 'organization_id'
    )
),
org_tabs_sem_policy as (
  select ot.relname
  from org_tabs ot
  where ot.relrowsecurity
    and not exists (
      select 1
        from pg_policy p
       where p.polrelid = ot.oid
         and (
           coalesce(pg_get_expr(p.polqual, p.polrelid), '') like '%organization_id%'
           or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') like '%organization_id%'
           or coalesce(pg_get_expr(p.polqual, p.polrelid), '') like '%_rls_%'
           or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') like '%_rls_%'
         )
    )
),
public_policies as (
  select p.*
  from pg_policy p
  join pg_class c on c.oid = p.polrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
),
rls_stats as (
  select
    count(*) as total_tabelas,
    count(*) filter (where not relrowsecurity) as sem_rls,
    count(*) filter (where relrowsecurity) as com_rls,
    count(*) filter (where relrowsecurity and restritivas > 0) as com_restritiva,
    count(*) filter (where relrowsecurity and restritivas = 0 and permissivas > 0) as so_permissivas,
    (select count(*) from public_policies) as policies_total,
    (select count(*) from public_policies where polpermissive) as policies_permissivas,
    (select count(*) from public_policies where not polpermissive) as policies_restritivas,
    (select count(*) from org_tabs where relrowsecurity) as org_tabelas_com_rls,
    (select count(*) from org_tabs_sem_policy) as org_tabelas_sem_policy_tenant,
    coalesce(
      (
        select jsonb_agg(relname order by relname)
          from (
            select relname
              from rls_tabs
             where not relrowsecurity
             order by relname
             limit 100
          ) s
      ),
      '[]'::jsonb
    ) as sem_rls_lista,
    coalesce(
      (
        select jsonb_agg(relname order by relname)
          from (
            select relname
              from rls_tabs
             where relrowsecurity
               and restritivas = 0
               and permissivas > 0
             order by relname
             limit 100
          ) s
      ),
      '[]'::jsonb
    ) as so_permissivas_lista,
    coalesce(
      (
        select jsonb_agg(
                 jsonb_build_object(
                   'tabela', c.relname,
                   'policy', p.polname,
                   'cmd', p.polcmd
                 )
                 order by c.relname, p.polname
               )
          from (
            select p.*
              from public_policies p
             where pg_get_expr(p.polqual, p.polrelid) = 'true'
                or pg_get_expr(p.polwithcheck, p.polrelid) = 'true'
             limit 100
          ) p
          join pg_class c on c.oid = p.polrelid
      ),
      '[]'::jsonb
    ) as policies_true,
    coalesce(
      (
        select jsonb_agg(relname order by relname)
          from (
            select relname
              from org_tabs_sem_policy
             order by relname
             limit 100
          ) s
      ),
      '[]'::jsonb
    ) as org_tabelas_sem_policy_lista
  from rls_tabs
),

-- ---------------------------------------------------------------------------
-- 7) Helpers da Fase 3
-- ---------------------------------------------------------------------------
helpers as (
  select
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'user_permissions_for'
    ) as user_permissions_for,
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'user_can_for'
    ) as user_can_for,
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'app_my_permissions'
    ) as app_my_permissions,
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '_rls_organization_id'
    ) as rls_organization_id,
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '_rls_session_valid'
    ) as rls_session_valid,
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '_rls_can_access'
    ) as rls_can_access
),

-- ---------------------------------------------------------------------------
-- 8) Divergência flags x CRUD em PRODUÇÃO (somente leitura)
--    Executada em SQL dinâmico para não quebrar o script caso o helper
--    user_permissions_for ainda não exista.
-- ---------------------------------------------------------------------------
divergencia as (
  select
    case
      when not (select user_permissions_for from helpers) then null
      else (xpath(
        '/row/j/text()',
        query_to_xml(
          $q$
          with flag_map(flag, slug, module) as (
            values
              ('canAccessDashboard'::text, 'dashboard.read'::text, 'dashboard'::text),
              ('canAccessClients',     'clients.read',         'clients'),
              ('canAccessLawyers',     'lawyers.read',         'lawyers'),
              ('canAccessProcesses',   'processes.read',       'processes'),
              ('canAccessContracts',   'contracts.read',       'contracts'),
              ('canAccessReceivables', 'receivables.read',     'receivables'),
              ('canAccessCashFlow',    'cashflow.read',        'cashflow'),
              ('canAccessProducts',    'products.read',        'products'),
              ('canAccessIndicators',  'indicators.read',      'indicators'),
              ('canAccessReports',     'reports.read',         'reports'),
              ('canAccessPrazos',      'prazos.read',          'prazos'),
              ('canAccessCalendario',  'calendario.read',      'calendario'),
              ('canAccessPublicacoes', 'publicacoes.read',     'publicacoes'),
              ('canAccessDocuments',   'documents.read',       'documents'),
              ('canAccessDocTemplates','doc_templates.read',   'doc_templates'),
              ('canAccessDocGeneration','doc_generation.create','doc_generation'),
              ('canAccessLeads',       'leads.read',           'leads'),
              ('canAccessUsers',       'users.read',           'users'),
              ('canAccessSettings',    'settings.read',        'settings'),
              ('canAccessAudit',       'audit.read',           'audit')
          ),
          prod_members as (
            select distinct on (u.id, uo.organization_id)
              u.id as user_id,
              u.name,
              u.email,
              uo.organization_id,
              o.name as org_name,
              uo.role_id,
              uo.role_key
            from public.users u
            join public.user_organizations uo
              on uo.user_id = u.id
             and uo.is_active
            join public.organizations o
              on o.id = uo.organization_id
             and not coalesce(o.is_demo, false)
            where not coalesce(u.is_superadmin, false)
            order by u.id, uo.organization_id, uo.id desc
          ),
          perms as (
            select
              pm.user_id,
              pm.organization_id,
              coalesce(
                public.user_permissions_for(pm.user_id, pm.organization_id),
                '{}'::text[]
              ) as slugs
            from prod_members pm
          ),
          expanded as (
            select
              pm.user_id,
              pm.name,
              pm.email,
              pm.organization_id,
              pm.org_name,
              pm.role_id,
              pm.role_key,
              fm.slug,
              fm.module,
              coalesce((to_jsonb(u)->>fm.flag)::boolean, false) as flag_perm,
              fm.slug = any(p.slugs) as crud_perm,
              (fm.module || '.create') = any(p.slugs) as crud_create,
              (fm.module || '.update') = any(p.slugs) as crud_update,
              (fm.module || '.delete') = any(p.slugs) as crud_delete
            from prod_members pm
            join public.users u on u.id = pm.user_id
            join perms p
              on p.user_id = pm.user_id
             and p.organization_id = pm.organization_id
            cross join flag_map fm
          ),
          modulos as (
            select
              module,
              count(*) as membros,
              count(*) filter (where flag_perm) as flag_true,
              count(*) filter (where crud_perm) as crud_true,
              count(*) filter (where flag_perm is distinct from crud_perm) as divergentes,
              count(*) filter (where flag_perm and not crud_perm) as perderiam,
              count(*) filter (where crud_perm and not flag_perm) as ganhariam,
              count(*) filter (where crud_create) as crud_create_true,
              count(*) filter (where crud_update) as crud_update_true,
              count(*) filter (where crud_delete) as crud_delete_true
            from expanded
            group by module
          )
          select jsonb_build_object(
            'membros_producao', (select count(*) from prod_members),
            'usuarios_producao', (select count(distinct user_id) from prod_members),
            'membros_divergentes',
              (select count(*) from expanded where flag_perm is distinct from crud_perm),
            'usuarios_divergentes',
              (select count(distinct user_id)
                 from expanded
                where flag_perm is distinct from crud_perm),
            'por_modulo',
              coalesce(
                (
                  select jsonb_agg(
                           jsonb_build_object(
                             'module', module,
                             'membros', membros,
                             'flag_true', flag_true,
                             'crud_true', crud_true,
                             'divergentes', divergentes,
                             'perderiam', perderiam,
                             'ganhariam', ganhariam,
                             'crud_create_true', crud_create_true,
                             'crud_update_true', crud_update_true,
                             'crud_delete_true', crud_delete_true
                           )
                           order by module
                         )
                    from modulos
                ),
                '[]'::jsonb
              ),
            'lista_divergentes',
              coalesce(
                (
                  select jsonb_agg(
                           jsonb_build_object(
                             'user_id', user_id,
                             'name', name,
                             'email', email,
                             'organization_id', organization_id,
                             'org', org_name,
                             'role_id', role_id,
                             'role_key', role_key,
                             'faltando',
                               coalesce(
                                 (
                                   select jsonb_agg(slug order by slug)
                                     from expanded e2
                                    where e2.user_id = e.user_id
                                      and e2.organization_id = e.organization_id
                                      and e2.flag_perm
                                      and not e2.crud_perm
                                 ),
                                 '[]'::jsonb
                               ),
                             'sobrando',
                               coalesce(
                                 (
                                   select jsonb_agg(slug order by slug)
                                     from expanded e2
                                    where e2.user_id = e.user_id
                                      and e2.organization_id = e.organization_id
                                      and e2.crud_perm
                                      and not e2.flag_perm
                                 ),
                                 '[]'::jsonb
                               )
                           )
                           order by email, organization_id
                         )
                    from (
                      select distinct
                        user_id, name, email, organization_id, org_name, role_id, role_key
                      from expanded
                      where flag_perm is distinct from crud_perm
                      order by email, organization_id
                      limit 50
                    ) e
                ),
                '[]'::jsonb
              )
          ) as j
          $q$,
          false, true, ''
        )
      ))[1]::text::jsonb
    end as j
),

-- ---------------------------------------------------------------------------
-- 9) Recomendações objetivas
-- ---------------------------------------------------------------------------
recomendacoes as (
  select
    coalesce(
      jsonb_agg(r order by ord) filter (where r is not null),
      '[]'::jsonb
    ) as lista
  from (
    values
      (
        1,
        case
          when (select role_id_null from membership) > 0
            then 'Corrigir user_organizations.role_id nulo antes de qualquer backfill.'
        end
      ),
      (
        2,
        case
          when (select ativos_sem_membership from membership) > 0
            then 'Existem usuários ativos sem membership ativo; revisar vínculos antes do Lote 1.'
        end
      ),
      (
        3,
        case
          when (select org_invalida from membership) > 0
            or (select user_invalido from membership) > 0
            then 'Há vínculos com organization_id/user_id inexistente; corrigir integridade.'
        end
      ),
      (
        4,
        case
          when not (select user_permissions_for from helpers)
            then 'Helper user_permissions_for ausente; aplicar FORWARD-FASE3-HELPERS antes da medição de divergência.'
        end
      ),
      (
        5,
        case
          when (select j #>> '{usuarios_divergentes}' from divergencia)::int > 0
            then 'Divergência flags x CRUD em produção: backfill de leitura obrigatório antes de ligar o CRUD.'
        end
      ),
      (
        6,
        case
          when coalesce((select (j->>'membros_producao')::int from divergencia), -1) = 0
            then 'Produção sem membros ativos não-superadmin; backfill de leitura vazio. Validar a matriz de escrita dos perfis no Lote 1A.'
          when (
            select coalesce(sum((m->>'crud_create_true')::int
                              + (m->>'crud_update_true')::int
                              + (m->>'crud_delete_true')::int), 0)
              from jsonb_array_elements(
                coalesce((select j -> 'por_modulo' from divergencia), '[]'::jsonb)
              ) m
          ) = 0
            then 'Nenhum membro de produção tem create/update/delete no CRUD; definir mapeamento de escrita (role_key) antes do switch.'
        end
      ),
      (
        7,
        case
          when (select so_permissivas from rls_stats) > 0
            then 'Há tabelas só com policies permissivas; planejar AS RESTRICTIVE por lote (não remover P0).'
        end
      ),
      (
        8,
        case
          when (select sem_rls from rls_stats) > 0
            then 'Há tabelas públicas sem RLS; avaliar por lote antes de expor novos fluxos.'
        end
      ),
      (
        9,
        case
          when (select org_tabelas_sem_policy_tenant from rls_stats) > 0
            then 'Há tabelas com organization_id e RLS sem policy de tenant; priorizar no Passo 12.'
        end
      ),
      (
        10,
        case
          when (select com_flag_prod_sem_membership_prod from membership) > 0
            then 'Há usuários com flag de produção sem membership ativo de produção; revisar antes do switch.'
        end
      )
  ) v(ord, r)
)

-- ---------------------------------------------------------------------------
-- Saída única
-- ---------------------------------------------------------------------------
select jsonb_build_object(
  'database', current_database(),
  'medido_em', now(),
  'etapa', 'FASE3D_LOTE0_MEDICAO',
  'somente_leitura', true,
  'helpers', jsonb_build_object(
    'user_permissions_for', (select user_permissions_for from helpers),
    'user_can_for', (select user_can_for from helpers),
    'app_my_permissions', (select app_my_permissions from helpers),
    'rls_organization_id', (select rls_organization_id from helpers),
    'rls_session_valid', (select rls_session_valid from helpers),
    'rls_can_access', (select rls_can_access from helpers)
  ),
  'organizacoes', jsonb_build_object(
    'total', (select total from orgs),
    'demo', (select demo from orgs),
    'producao', (select producao from orgs),
    'lista', (select lista from orgs)
  ),
  'usuarios', jsonb_build_object(
    'total', (select total from users_base),
    'ativos', (select ativos from users_base),
    'expirados', (select expirados from users_base),
    'sem_expiracao', (select sem_expiracao from users_base),
    'superadmins', (select superadmins from users_base),
    'por_environment', (select j from users_env_json)
  ),
  'flags', jsonb_build_object(
    'colunas_canaccess', (select colunas_canaccess from flags_stats),
    'por_flag', (select por_flag from flags_stats)
  ),
  'membership', jsonb_build_object(
    'total', (select total from membership),
    'ativos', (select ativos from membership),
    'role_id_null', (select role_id_null from membership),
    'role_id_null_ativos', (select role_id_null_ativos from membership),
    'role_key_null', (select role_key_null from membership),
    'role_key_null_ativos', (select role_key_null_ativos from membership),
    'role_key_invalido', (select role_key_invalido from membership),
    'ativos_sem_membership', (select ativos_sem_membership from membership),
    'org_invalida', (select org_invalida from membership),
    'user_invalido', (select user_invalido from membership),
    'com_flag_prod', (select com_flag_prod from membership),
    'com_flag_prod_sem_membership_prod', (select com_flag_prod_sem_membership_prod from membership),
    'por_org', (select por_org from membership)
  ),
  'catalogo', jsonb_build_object(
    'permissions_total', (select permissions_total from catalogo),
    'permissions_crud', (select permissions_crud from catalogo),
    'permissions_legado', (select permissions_legado from catalogo),
    'roles_total', (select roles_total from catalogo),
    'roles_por_environment', (select roles_por_environment from catalogo),
    'role_permissions_total', (select role_permissions_total from catalogo),
    'permission_aliases_total', (select permission_aliases_total from catalogo),
    'demo_permissions_total', (select demo_permissions_total from catalogo)
  ),
  'rls', jsonb_build_object(
    'total_tabelas', (select total_tabelas from rls_stats),
    'sem_rls', (select sem_rls from rls_stats),
    'com_rls', (select com_rls from rls_stats),
    'com_restritiva', (select com_restritiva from rls_stats),
    'so_permissivas', (select so_permissivas from rls_stats),
    'policies_total', (select policies_total from rls_stats),
    'policies_permissivas', (select policies_permissivas from rls_stats),
    'policies_restritivas', (select policies_restritivas from rls_stats),
    'org_tabelas_com_rls', (select org_tabelas_com_rls from rls_stats),
    'org_tabelas_sem_policy_tenant', (select org_tabelas_sem_policy_tenant from rls_stats),
    'sem_rls_lista', (select sem_rls_lista from rls_stats),
    'so_permissivas_lista', (select so_permissivas_lista from rls_stats),
    'policies_true', (select policies_true from rls_stats),
    'org_tabelas_sem_policy_lista', (select org_tabelas_sem_policy_lista from rls_stats)
  ),
  'divergencia_producao', (select j from divergencia),
  'situacao',
    case
      when not (select user_permissions_for from helpers) then 'BLOQUEADO_HELPERS'
      when (select role_id_null from membership) > 0 then 'ATENCAO_ROLE_ID'
      when (select ativos_sem_membership from membership) > 0 then 'ATENCAO_MEMBERSHIP'
      when (select org_invalida from membership) > 0
        or (select user_invalido from membership) > 0 then 'ATENCAO_INTEGRIDADE'
      else 'OK'
    end,
  'pode_iniciar_backfill',
    (select user_permissions_for from helpers)
    and (select role_id_null from membership) = 0
    and (select ativos_sem_membership from membership) = 0
    and (select org_invalida from membership) = 0
    and (select user_invalido from membership) = 0,
  'recomendacoes', (select lista from recomendacoes)
) as medicao;

rollback;

-- ============================================================================
-- ANEXO — AUDITORIA ESTÁTICA (não é SQL)
-- ============================================================================
-- O item "rotas service_role sem serverCan" não pode ser medido no banco.
-- Faça no repositório, sem executar nada:
--
--   # arquivos de API que usam client service_role / getSupabaseServer
--   Get-ChildItem app/api -Recurse -Filter *.ts |
--     Select-String -Pattern 'createServiceRoleClient|getSupabaseServer' -List |
--     Select-Object -ExpandProperty Path
--
--   # entre esses, os que NÃO citam serverCan/requireAdminContext/
--   # requireSuperadminContext (candidatos a revisão manual)
--   $files = Get-ChildItem app/api -Recurse -Filter *.ts |
--     Select-String -Pattern 'createServiceRoleClient|getSupabaseServer' -List |
--     Select-Object -ExpandProperty Path
--   $files | Where-Object {
--     -not (Select-String -Path $_ -Pattern 'serverCan|requireAdminContext|requireSuperadminContext' -Quiet)
--   }
--
-- A lista final deve ser revisada manualmente: requireSessionContext sozinho
-- NÃO valida permissão; ele apenas valida a sessão.
-- ============================================================================
