-- ============================================================================
-- VERIFY — FASE 3D / LOTE 3: MEDIÇÃO DE PRODUÇÃO (SOMENTE LEITURA) — 03/12/2026
-- ============================================================================
-- Objetivo: medir o impacto do switch de Produção (flags -> CRUD) ANTES de
-- qualquer alteração de código, backfill ou policy.
--
-- Como rodar: Supabase > SQL Editor > colar este arquivo > Run.
-- Copie a linha única retornada (coluna "medicao", JSONB) como evidência.
--
-- O que este script faz:
--   - NÃO cria, altera ou apaga nada (sem DDL/DML);
--   - abre transação e termina em ROLLBACK, por segurança;
--   - devolve UMA linha com a coluna "medicao" (JSONB).
--
-- O que ele mede (a partir das regras hoje em lib/permissions.ts):
--   1. presença dos helpers (user_can_for, user_permissions_for,
--      app_my_permissions);
--   2. integridade de membership (global, como gate conservador; inclui produção);
--   3. catálogo de permissões/perfis e colunas canAccess*;
--   4. DECISÃO flags x CRUD para TODAS as chaves que canFromFlags avalia:
--        - leitura/ação de módulo (PERMISSION_FLAG), incluindo
--          doc_generation.create;
--        - escrita administrativa (ADMIN_WRITE_FLAG: users.*, members.manage,
--          settings.update, backup.create);
--        - escrita de documentos (documents.create/update/delete).
--      flag_allows = como Produção decide HOJE;
--      crud_allows = como Produção decidiria DEPOIS do Lote 3.
--   5. quem perderia / ganharia acesso no switch, por slug, categoria e perfil;
--   6. gate: pode_iniciar_shadow e pode_switch_crud.
--
-- Como ler:
--   - "situacao=OK" .................. íntegro e sem divergência de decisão;
--   - "DIVERGENTE_SWITCH" ............ há membros que perderiam/ganhariam
--                                      acesso: fazer shadow/backfill antes;
--   - "BLOQUEADO_*"/"ATENCAO_*" ...... corrigir antes de qualquer escrita;
--   - "pode_iniciar_shadow" depende só de helpers + integridade;
--   - "pode_switch_crud" exige além disso 0 perderiam e 0 ganhariam.
--
-- Regra permanente: banco único; production/test são valores de environment.
-- Produção aqui = organizações com is_demo = false.
-- ============================================================================

begin;

with
-- ---------------------------------------------------------------------------
-- 1) Helpers da Fase 3 / 3D
-- ---------------------------------------------------------------------------
helpers as (
  select
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'user_can_for'
    ) as user_can_for,
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'user_permissions_for'
    ) as user_permissions_for,
    exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'app_my_permissions'
    ) as app_my_permissions
),

-- ---------------------------------------------------------------------------
-- 2) Organizações
-- ---------------------------------------------------------------------------
orgs as (
  select
    count(*) as total,
    count(*) filter (where coalesce(is_demo, false)) as demo,
    count(*) filter (where not coalesce(is_demo, false)) as producao
  from public.organizations
),

-- ---------------------------------------------------------------------------
-- 3) Usuários e flags legadas
-- ---------------------------------------------------------------------------
users_base as (
  select
    count(*) as total,
    count(*) filter (
      where expiration_date is null or expiration_date >= current_date
    ) as ativos,
    count(*) filter (where coalesce(is_superadmin, false)) as superadmins,
    count(*) filter (
      where coalesce((to_jsonb(u)->>'canAccessFinance')::boolean, false)
    ) as flag_finance_legada_true
  from public.users u
),

flags_stats as (
  select
    (select count(*)
       from information_schema.columns
      where table_schema = 'public'
        and table_name = 'users'
        and column_name like 'canAccess%') as colunas_canaccess
),

-- ---------------------------------------------------------------------------
-- 4) Membership / integridade (global; gate conservador)
-- ---------------------------------------------------------------------------
membership as (
  select
    (select count(*) from public.user_organizations) as total,
    (select count(*) from public.user_organizations where is_active) as ativos,
    (select count(*) from public.user_organizations where role_id is null) as role_id_null,
    (select count(*) from public.user_organizations where is_active and role_id is null) as role_id_null_ativos,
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
      )) as user_invalido
),

-- ---------------------------------------------------------------------------
-- 5) Catálogo
-- ---------------------------------------------------------------------------
catalogo as (
  select
    (select count(*) from public.permissions) as permissions_total,
    (select count(*)
       from public.permissions
      where slug ~ '\.(read|create|update|delete)$') as permissions_crud,
    (select count(*) from public.roles) as roles_total,
    (select count(*) from public.role_permissions) as role_permissions_total
),

-- ---------------------------------------------------------------------------
-- 6) Decisão flags x CRUD em Produção (SQL dinâmico: não quebra se helper
--    estiver ausente; usa user_can_for, a mesma função de serverCan em test).
-- ---------------------------------------------------------------------------
decisao as (
  select
  case
    when not (select user_can_for from helpers) then null
    else (xpath(
      '/row/j/text()',
      query_to_xml(
        $q$
        with decisao(slug, flag, categoria, ordem) as (
          values
            ('dashboard.read'::text,        'canAccessDashboard'::text,     'leitura'::text,   1),
            ('clients.read',                'canAccessClients',              'leitura',         2),
            ('lawyers.read',                'canAccessLawyers',              'leitura',         3),
            ('processes.read',              'canAccessProcesses',            'leitura',         4),
            ('contracts.read',              'canAccessContracts',            'leitura',         5),
            ('receivables.read',            'canAccessReceivables',          'leitura',         6),
            ('cashflow.read',               'canAccessCashFlow',             'leitura',         7),
            ('products.read',               'canAccessProducts',             'leitura',         8),
            ('indicators.read',             'canAccessIndicators',           'leitura',         9),
            ('reports.read',                'canAccessReports',              'leitura',        10),
            ('prazos.read',                 'canAccessPrazos',               'leitura',        11),
            ('calendario.read',             'canAccessCalendario',           'leitura',        12),
            ('publicacoes.read',            'canAccessPublicacoes',          'leitura',        13),
            ('documents.read',              'canAccessDocuments',            'leitura',        14),
            ('doc_templates.read',          'canAccessDocTemplates',         'leitura',        15),
            ('doc_generation.create',       'canAccessDocGeneration',        'acao_documento',  16),
            ('leads.read',                  'canAccessLeads',                'leitura',        17),
            ('users.read',                  'canAccessUsers',                'leitura',        18),
            ('settings.read',               'canAccessSettings',             'leitura',        19),
            ('audit.read',                  'canAccessAudit',                'leitura',        20),
            ('users.create',                'canAccessUsers',                'escrita_admin',  21),
            ('users.update',                'canAccessUsers',                'escrita_admin',  22),
            ('users.delete',                'canAccessUsers',                'escrita_admin',  23),
            ('members.manage',              'canAccessUsers',                'escrita_admin',  24),
            ('settings.update',             'canAccessSettings',             'escrita_admin',  25),
            ('backup.create',               'canAccessSettings',             'escrita_admin',  26),
            ('documents.create',            'canAccessDocuments',            'escrita_doc',    27),
            ('documents.update',            'canAccessDocuments',            'escrita_doc',    28),
            ('documents.delete',            'canAccessDocuments',            'escrita_doc',    29)
        ),
        prod_members as (
          select distinct on (u.id, uo.organization_id)
            u.id as user_id,
            u.name,
            u.email,
            uo.organization_id,
            o.name as org_name,
            uo.role_id,
            uo.role_key,
            coalesce(r.name, '-') as role_name,
            coalesce(to_jsonb(r)->>'environment', 'sem_environment') as role_environment
          from public.users u
          join public.user_organizations uo
            on uo.user_id = u.id and uo.is_active
          join public.organizations o
            on o.id = uo.organization_id
           and not coalesce(o.is_demo, false)
          left join public.roles r on r.id = uo.role_id
          where not coalesce(u.is_superadmin, false)
          order by u.id, uo.organization_id, uo.id desc
        ),
        avaliacao as (
          select
            pm.user_id,
            pm.name,
            pm.email,
            pm.organization_id,
            pm.org_name,
            pm.role_id,
            pm.role_key,
            pm.role_name,
            pm.role_environment,
            d.slug,
            d.flag,
            d.categoria,
            d.ordem,
            coalesce((to_jsonb(u)->>d.flag)::boolean, false) as flag_allows,
            coalesce(
              public.user_can_for(pm.user_id, pm.organization_id, d.slug),
              false
            ) as crud_allows
          from prod_members pm
          join public.users u on u.id = pm.user_id
          cross join decisao d
        ),
        resumo as (
          select
            (select count(*) from prod_members) as membros_producao,
            (select count(distinct user_id) from prod_members) as usuarios_producao,
            count(*) as decisoes_avaliadas,
            count(*) filter (where flag_allows) as flag_true,
            count(*) filter (where crud_allows) as crud_true,
            count(*) filter (where flag_allows and not crud_allows) as perderiam,
            count(*) filter (where not flag_allows and crud_allows) as ganhariam,
            count(*) filter (where flag_allows is distinct from crud_allows) as divergentes,
            count(distinct user_id) filter (where flag_allows and not crud_allows) as usuarios_perderiam,
            count(distinct user_id) filter (where not flag_allows and crud_allows) as usuarios_ganhariam
          from avaliacao
        ),
        por_categoria as (
          select
            categoria,
            count(*) as decisoes,
            count(*) filter (where flag_allows and not crud_allows) as perderiam,
            count(*) filter (where not flag_allows and crud_allows) as ganhariam
          from avaliacao
          group by categoria
        ),
        por_slug as (
          select
            slug,
            flag,
            categoria,
            count(*) as decisoes,
            count(*) filter (where flag_allows) as flag_true,
            count(*) filter (where crud_allows) as crud_true,
            count(*) filter (where flag_allows and not crud_allows) as perderiam,
            count(*) filter (where not flag_allows and crud_allows) as ganhariam
          from avaliacao
          group by slug, flag, categoria
        ),
        por_perfil as (
          select
            role_id,
            role_name,
            role_environment,
            count(*) as decisoes,
            count(*) filter (where flag_allows and not crud_allows) as perderiam,
            count(*) filter (where not flag_allows and crud_allows) as ganhariam
          from avaliacao
          group by role_id, role_name, role_environment
        ),
        divergentes as (
          select distinct
            user_id,
            name,
            email,
            organization_id,
            org_name,
            role_id,
            role_key,
            role_name
          from avaliacao
          where flag_allows is distinct from crud_allows
        )
        select jsonb_build_object(
          'resumo', jsonb_build_object(
            'membros_producao',      (select membros_producao from resumo),
            'usuarios_producao',     (select usuarios_producao from resumo),
            'decisoes_avaliadas',    (select decisoes_avaliadas from resumo),
            'flag_true',             (select flag_true from resumo),
            'crud_true',             (select crud_true from resumo),
            'perderiam',             (select perderiam from resumo),
            'ganhariam',             (select ganhariam from resumo),
            'divergentes',           (select divergentes from resumo),
            'usuarios_perderiam',    (select usuarios_perderiam from resumo),
            'usuarios_ganhariam',    (select usuarios_ganhariam from resumo)
          ),
          'por_categoria', coalesce(
            (
              select jsonb_agg(
                       jsonb_build_object(
                         'categoria', categoria,
                         'decisoes', decisoes,
                         'perderiam', perderiam,
                         'ganhariam', ganhariam
                       ) order by categoria
                     )
                from por_categoria
            ),
            '[]'::jsonb
          ),
          'por_slug', coalesce(
            (
              select jsonb_agg(
                       jsonb_build_object(
                         'slug', slug,
                         'flag', flag,
                         'categoria', categoria,
                         'decisoes', decisoes,
                         'flag_true', flag_true,
                         'crud_true', crud_true,
                         'perderiam', perderiam,
                         'ganhariam', ganhariam
                       ) order by ordem
                     )
                from (
                  select a.*, d.ordem
                    from por_slug a
                    join decisao d on d.slug = a.slug
                ) s
            ),
            '[]'::jsonb
          ),
          'por_perfil', coalesce(
            (
              select jsonb_agg(
                       jsonb_build_object(
                         'role_id', role_id,
                         'role_name', role_name,
                         'role_environment', role_environment,
                         'decisoes', decisoes,
                         'perderiam', perderiam,
                         'ganhariam', ganhariam
                       ) order by role_name, role_id
                     )
                from por_perfil
            ),
            '[]'::jsonb
          ),
          'lista_divergentes', coalesce(
            (
              select jsonb_agg(
                       jsonb_build_object(
                         'user_id', dv.user_id,
                         'name', dv.name,
                         'email', dv.email,
                         'organization_id', dv.organization_id,
                         'org', dv.org_name,
                         'role_id', dv.role_id,
                         'role_key', dv.role_key,
                         'role', dv.role_name,
                         'perderiam',
                           coalesce(
                             (
                               select jsonb_agg(a.slug order by a.slug)
                                 from avaliacao a
                                where a.user_id = dv.user_id
                                  and a.organization_id = dv.organization_id
                                  and a.flag_allows
                                  and not a.crud_allows
                             ),
                             '[]'::jsonb
                           ),
                         'ganhariam',
                           coalesce(
                             (
                               select jsonb_agg(a.slug order by a.slug)
                                 from avaliacao a
                                where a.user_id = dv.user_id
                                  and a.organization_id = dv.organization_id
                                  and not a.flag_allows
                                  and a.crud_allows
                             ),
                             '[]'::jsonb
                           )
                       )
                       order by dv.email, dv.organization_id
                     )
                from divergentes dv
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
-- 7) Recomendações
-- ---------------------------------------------------------------------------
recomendacoes as (
  select coalesce(
    jsonb_agg(r order by ord) filter (where r is not null),
    '[]'::jsonb
  ) as lista
  from (
    values
      (
        1,
        case
          when not (select user_can_for from helpers)
            then 'Helper user_can_for ausente; aplicar FORWARD-FASE3-HELPERS antes da medição/decisão.'
        end
      ),
      (
        2,
        case
          when (select role_id_null from membership) > 0
            then 'Corrigir user_organizations.role_id nulo antes de qualquer backfill/switch.'
        end
      ),
      (
        3,
        case
          when (select ativos_sem_membership from membership) > 0
            then 'Há usuários ativos sem membership ativo; revisar vínculos antes do switch.'
        end
      ),
      (
        4,
        case
          when (select org_invalida from membership) > 0
            or (select user_invalido from membership) > 0
            then 'Há vínculos órfãos; corrigir integridade antes do switch.'
        end
      ),
      (
        5,
        case
          when coalesce((select (j #>> '{resumo,perderiam}')::int from decisao), -1) > 0
            then 'Há membros que PERDERIAM acesso no switch: preparar backfill/shadow antes de mudar o runtime.'
        end
      ),
      (
        6,
        case
          when coalesce((select (j #>> '{resumo,ganhariam}')::int from decisao), -1) > 0
            then 'Há membros que GANHARIAM acesso no switch: revisar perfis/overrides antes de mudar o runtime.'
        end
      ),
      (
        7,
        case
          when coalesce((select (j #>> '{resumo,membros_producao}')::int from decisao), -1) = 0
            then 'Produção sem membros ativos não-superadmin: validar a matriz de perfis (1B/1C) antes do switch.'
        end
      ),
      (
        8,
        case
          when (select flag_finance_legada_true from users_base) > 0
            then 'Existe flag canAccessFinance legada; canFromFlags não a usa. Confirmar se pode ser depreciada.'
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
  'etapa', 'FASE3D_LOTE3_MEDICAO_PROD',
  'somente_leitura', true,
  'helpers', jsonb_build_object(
    'user_can_for',       (select user_can_for from helpers),
    'user_permissions_for', (select user_permissions_for from helpers),
    'app_my_permissions',   (select app_my_permissions from helpers)
  ),
  'organizacoes', jsonb_build_object(
    'total', (select total from orgs),
    'demo', (select demo from orgs),
    'producao', (select producao from orgs)
  ),
  'usuarios', jsonb_build_object(
    'total', (select total from users_base),
    'ativos', (select ativos from users_base),
    'superadmins', (select superadmins from users_base),
    'flag_finance_legada_true', (select flag_finance_legada_true from users_base)
  ),
  'flags', jsonb_build_object(
    'colunas_canaccess', (select colunas_canaccess from flags_stats)
  ),
  'membership', jsonb_build_object(
    'total', (select total from membership),
    'ativos', (select ativos from membership),
    'role_id_null', (select role_id_null from membership),
    'role_id_null_ativos', (select role_id_null_ativos from membership),
    'role_key_invalido', (select role_key_invalido from membership),
    'ativos_sem_membership', (select ativos_sem_membership from membership),
    'org_invalida', (select org_invalida from membership),
    'user_invalido', (select user_invalido from membership)
  ),
  'catalogo', jsonb_build_object(
    'permissions_total', (select permissions_total from catalogo),
    'permissions_crud', (select permissions_crud from catalogo),
    'roles_total', (select roles_total from catalogo),
    'role_permissions_total', (select role_permissions_total from catalogo)
  ),
  'decisao_switch', (select j from decisao),
  'situacao',
    case
      when not (select user_can_for from helpers) then 'BLOQUEADO_HELPERS'
      when (select role_id_null from membership) > 0 then 'ATENCAO_ROLE_ID'
      when (select ativos_sem_membership from membership) > 0 then 'ATENCAO_MEMBERSHIP'
      when (select org_invalida from membership) > 0
        or (select user_invalido from membership) > 0 then 'ATENCAO_INTEGRIDADE'
      when coalesce((select (j #>> '{resumo,perderiam}')::int from decisao), 0) > 0
        or coalesce((select (j #>> '{resumo,ganhariam}')::int from decisao), 0) > 0
        then 'DIVERGENTE_SWITCH'
      else 'OK'
    end,
  'pode_iniciar_shadow',
      (select user_can_for from helpers)
  and (select role_id_null from membership) = 0
  and (select ativos_sem_membership from membership) = 0
  and (select org_invalida from membership) = 0
  and (select user_invalido from membership) = 0,
  'pode_switch_crud',
      (select user_can_for from helpers)
  and (select role_id_null from membership) = 0
  and (select ativos_sem_membership from membership) = 0
  and (select org_invalida from membership) = 0
  and (select user_invalido from membership) = 0
  and coalesce((select (j #>> '{resumo,perderiam}')::int from decisao), -1) = 0
  and coalesce((select (j #>> '{resumo,ganhariam}')::int from decisao), -1) = 0,
  'recomendacoes', (select lista from recomendacoes)
) as medicao;

rollback;

-- ============================================================================
-- PRÓXIMO PASSO (após o resultado)
-- ============================================================================
-- 1) Salvar a linha JSON como evidência (ex.: docs/EVIDENCIA-FASE3D-LOTE3-20261203.md).
-- 2) Se "pode_iniciar_shadow=false": corrigir os itens de integridade/helpers.
-- 3) Se "DIVERGENTE_SWITCH": preparar backfill/shadow antes de qualquer deploy.
-- 4) Se "situacao=OK": seguir com a auditoria de rotas service_role e o patch
--    de permissions_mode (Fases B/C do plano).
--
-- Observação: este VERIFY não mede rotas service_role sem serverCan nem botões
-- sem useCan/BtnAcao — isso é auditoria estática de código, feita no repo.
-- O agente não executa SQL; o usuário roda no SQL Editor.
-- ============================================================================
