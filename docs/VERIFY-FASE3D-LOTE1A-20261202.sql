-- ============================================================================
-- VERIFY — FASE 3D / LOTE 1A: PREPARAÇÃO DA ESCRITA (SOMENTE LEITURA)
-- Data: 02/12/2026
-- ============================================================================
-- Rode DEPOIS do VERIFY-FASE3D-MEDICAO-20261201 (Lote 0).
--
-- Por que existe: o Lote 0 mediu producao sem membros nao-superadmin, entao a
-- divergencia flags x CRUD ficou vazia. Antes de qualquer switch, este script
-- mede o que realmente importa agora:
--   1. quem sao os membros de producao (inclusive superadmins e inativos);
--   2. a matriz CRUD de cada perfil de producao (r/c/u/d por modulo);
--   3. quais modulos nao tem escrita em nenhum perfil (lacuna de mapeamento);
--   4. o resumo da demo (garantir que a homologacao nao muda);
--   5. as 5 tabelas com organization_id e RLS sem policy de tenant;
--   6. overrides por ambiente (producao deve estar zerado).
--
-- Somente leitura: begin ... rollback, uma linha JSONB em "preparacao".
-- ============================================================================

begin;

with
-- ---------------------------------------------------------------------------
-- 1) Organizacoes e membros de producao
-- ---------------------------------------------------------------------------
prod_orgs as (
  select
    o.id,
    o.name,
    to_jsonb(o)->>'slug' as slug
  from public.organizations o
  where not coalesce(o.is_demo, false)
),
prod_members as (
  select
    u.id as user_id,
    u.name,
    u.email,
    coalesce(u.is_superadmin, false) as is_superadmin,
    u.expiration_date,
    (u.expiration_date is null or u.expiration_date >= current_date) as vigente,
    uo.organization_id,
    o.name as org_name,
    uo.role_id,
    uo.role_key,
    uo.is_active
  from public.users u
  join public.user_organizations uo
    on uo.user_id = u.id
  join public.organizations o
    on o.id = uo.organization_id
  where not coalesce(o.is_demo, false)
),
prod_summary as (
  select
    count(*) as vinculos,
    count(*) filter (where is_active) as vinculos_ativos,
    count(*) filter (where is_active and not is_superadmin) as ativos_nao_superadmin,
    count(*) filter (where is_active and not is_superadmin and vigente) as ativos_validos_nao_superadmin,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'user_id', user_id,
          'name', name,
          'email', email,
          'is_superadmin', is_superadmin,
          'vigente', vigente,
          'expiration_date', expiration_date,
          'organization_id', organization_id,
          'org', org_name,
          'role_id', role_id,
          'role_key', role_key,
          'is_active', is_active
        )
        order by is_active desc, is_superadmin desc, email
      ),
      '[]'::jsonb
    ) as lista
  from prod_members
),

-- ---------------------------------------------------------------------------
-- 2) Matriz CRUD dos perfis de producao
-- ---------------------------------------------------------------------------
module_list(module) as (
  values
    ('dashboard'::text),
    ('clients'),
    ('lawyers'),
    ('processes'),
    ('contracts'),
    ('receivables'),
    ('cashflow'),
    ('products'),
    ('indicators'),
    ('reports'),
    ('prazos'),
    ('calendario'),
    ('publicacoes'),
    ('documents'),
    ('doc_templates'),
    ('doc_generation'),
    ('leads'),
    ('users'),
    ('settings'),
    ('audit')
),
prod_roles as (
  select
    r.id as role_id,
    r.name,
    to_jsonb(r)->>'environment' as environment
  from public.roles r
  where to_jsonb(r)->>'environment' = 'production'
),
role_keys as (
  select
    rp.role_id,
    p.slug
  from public.role_permissions rp
  join public.permissions p on p.id = rp.permission_id
),
role_totais as (
  select
    pr.role_id,
    pr.name,
    pr.environment,
    count(rk.slug) as total_keys,
    count(*) filter (where rk.slug like '%.read') as read_keys,
    count(*) filter (where rk.slug like '%.create') as create_keys,
    count(*) filter (where rk.slug like '%.update') as update_keys,
    count(*) filter (where rk.slug like '%.delete') as delete_keys,
    coalesce(
      jsonb_agg(rk.slug order by rk.slug) filter (where rk.slug is not null),
      '[]'::jsonb
    ) as slugs
  from prod_roles pr
  left join role_keys rk on rk.role_id = pr.role_id
  group by pr.role_id, pr.name, pr.environment
),
role_modulos as (
  select
    rt.role_id,
    ml.module,
    coalesce(bool_or(rk.slug = ml.module || '.read'), false) as read,
    coalesce(bool_or(rk.slug = ml.module || '.create'), false) as create,
    coalesce(bool_or(rk.slug = ml.module || '.update'), false) as update,
    coalesce(bool_or(rk.slug = ml.module || '.delete'), false) as delete
  from role_totais rt
  cross join module_list ml
  left join role_keys rk on rk.role_id = rt.role_id
  group by rt.role_id, ml.module
),
perfis as (
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'role_id', rt.role_id,
          'name', rt.name,
          'environment', rt.environment,
          'total_keys', rt.total_keys,
          'read_keys', rt.read_keys,
          'create_keys', rt.create_keys,
          'update_keys', rt.update_keys,
          'delete_keys', rt.delete_keys,
          'slugs', rt.slugs,
          'modulos',
            coalesce(
              (
                select jsonb_object_agg(
                         rm.module,
                         jsonb_build_object(
                           'r', rm.read,
                           'c', rm.create,
                           'u', rm.update,
                           'd', rm.delete
                         )
                         order by rm.module
                       )
                  from role_modulos rm
                 where rm.role_id = rt.role_id
              ),
              '{}'::jsonb
            )
        )
        order by rt.name
      ),
      '[]'::jsonb
    ) as j
  from role_totais rt
),
cobertura as (
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'module', ml.module,
          'perfis_com_read',
            (select count(distinct rm.role_id) from role_modulos rm where rm.module = ml.module and rm.read),
          'perfis_com_create',
            (select count(distinct rm.role_id) from role_modulos rm where rm.module = ml.module and rm.create),
          'perfis_com_update',
            (select count(distinct rm.role_id) from role_modulos rm where rm.module = ml.module and rm.update),
          'perfis_com_delete',
            (select count(distinct rm.role_id) from role_modulos rm where rm.module = ml.module and rm.delete)
        )
        order by ml.module
      ),
      '[]'::jsonb
    ) as j
  from module_list ml
),

-- ---------------------------------------------------------------------------
-- 3) Demo (resumo; nao deve mudar)
-- ---------------------------------------------------------------------------
demo as (
  select id from public.organizations where is_demo order by created_at limit 1
),
demo_members as (
  select
    u.id as user_id,
    u.name,
    u.email,
    uo.role_id,
    uo.role_key,
    coalesce(
      array_length(public.user_permissions_for(u.id, (select id from demo)), 1),
      0
    ) as keys
  from public.users u
  join public.user_organizations uo
    on uo.user_id = u.id
   and uo.organization_id = (select id from demo)
   and uo.is_active
),
demo_summary as (
  select
    count(*) as membros_ativos,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'user_id', user_id,
          'name', name,
          'email', email,
          'role_id', role_id,
          'role_key', role_key,
          'keys', keys
        )
        order by name
      ),
      '[]'::jsonb
    ) as lista
  from demo_members
),

-- ---------------------------------------------------------------------------
-- 4) Tabelas com organization_id e RLS sem policy de tenant
-- ---------------------------------------------------------------------------
suspects(tabela) as (
  values
    ('backup_correcao_fase3_acesso_demo_20261201'),
    ('backup_fase3_overrides_20261201'),
    ('backup_session_timeout_20261129'),
    ('backup_user_organizations_20261129'),
    ('user_permission_overrides')
),
suspect_info as (
  select
    s.tabela,
    c.oid,
    c.relrowsecurity,
    (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
    coalesce(
      (
        select jsonb_agg(
                 jsonb_build_object(
                   'name', p.polname,
                   'cmd', p.polcmd,
                   'permissive', p.polpermissive,
                   'qual', left(coalesce(pg_get_expr(p.polqual, p.polrelid), ''), 240),
                   'check', left(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''), 240)
                 )
                 order by p.polname
               )
          from pg_policy p
         where p.polrelid = c.oid
      ),
      '[]'::jsonb
    ) as lista
  from suspects s
  left join pg_class c
    on c.oid = to_regclass('public.' || s.tabela)
),
suspect_summary as (
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'tabela', tabela,
          'existe', oid is not null,
          'rls', coalesce(relrowsecurity, false),
          'policies', policies,
          'lista', lista
        )
        order by tabela
      ),
      '[]'::jsonb
    ) as j
  from suspect_info
),

-- ---------------------------------------------------------------------------
-- 5) Overrides por ambiente
-- ---------------------------------------------------------------------------
overrides as (
  select
    count(*) as total,
    count(*) filter (where coalesce(org.is_demo, false)) as demo,
    count(*) filter (where not coalesce(org.is_demo, false)) as producao,
    count(*) filter (where ov.allow) as allow_total,
    count(*) filter (where not ov.allow) as deny_total,
    count(distinct ov.user_id) filter (where not coalesce(org.is_demo, false)) as usuarios_producao,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'user_id', ov.user_id,
          'organization_id', ov.organization_id,
          'org', org.name,
          'permission_slug', ov.permission_slug,
          'allow', ov.allow,
          'expires_at', ov.expires_at,
          'reason', ov.reason
        )
        order by ov.organization_id, ov.user_id, ov.permission_slug
      ) filter (where not coalesce(org.is_demo, false)),
      '[]'::jsonb
    ) as lista_producao
  from public.user_permission_overrides ov
  join public.organizations org on org.id = ov.organization_id
),

-- ---------------------------------------------------------------------------
-- 6) Recomendacoes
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
          when (select ativos_validos_nao_superadmin from prod_summary) = 0
            then 'Backfill de leitura dispensado: producao sem membros ativos nao-superadmin.'
          else 'Executar backfill de leitura para os membros ativos nao-superadmin de producao.'
        end
      ),
      (
        2,
        case
          when (select producao from overrides) > 0
            then 'Existem overrides em producao; revisar a lista antes de ligar o CRUD.'
        end
      ),
      (
        3,
        case
          when (
            select count(*)
              from module_list ml
             where not exists (
               select 1 from role_modulos rm
                where rm.module = ml.module and rm.create
             )
          ) > 0
            then 'Modulos sem create em nenhum perfil de producao: '
                 || (
                      select string_agg(ml.module, ', ' order by ml.module)
                        from module_list ml
                       where not exists (
                         select 1 from role_modulos rm
                          where rm.module = ml.module and rm.create
                       )
                    )
                 || '. Decidir se e intencional.'
        end
      ),
      (
        4,
        case
          when exists (
            select 1 from suspect_info where oid is not null and policies = 0
          )
            then 'Ha tabela(s) com RLS e zero policies (deny-all para authenticated); confirmar que so service_role acessa e planejar limpeza dos backups.'
        end
      ),
      (
        5,
        case
          when (select ativos_validos_nao_superadmin from prod_summary) > 0
            then 'Antes do switch no front, implementar useCan/BtnAcao (Frente 5) para esconder acoes sem create/update/delete.'
        end
      )
  ) v(ord, r)
)

select jsonb_build_object(
  'database', current_database(),
  'medido_em', now(),
  'etapa', 'FASE3D_LOTE1A_PREPARACAO_ESCRITA',
  'somente_leitura', true,
  'producao', jsonb_build_object(
    'orgs', coalesce(
      (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'slug', slug) order by name) from prod_orgs),
      '[]'::jsonb
    ),
    'vinculos', (select vinculos from prod_summary),
    'vinculos_ativos', (select vinculos_ativos from prod_summary),
    'ativos_nao_superadmin', (select ativos_nao_superadmin from prod_summary),
    'ativos_validos_nao_superadmin', (select ativos_validos_nao_superadmin from prod_summary),
    'membros', (select lista from prod_summary)
  ),
  'perfis_producao', (select j from perfis),
  'cobertura_modulos_producao', (select j from cobertura),
  'demo', jsonb_build_object(
    'membros_ativos', (select membros_ativos from demo_summary),
    'membros', (select lista from demo_summary)
  ),
  'rls_sem_policy', (select j from suspect_summary),
  'overrides', jsonb_build_object(
    'total', (select total from overrides),
    'demo', (select demo from overrides),
    'producao', (select producao from overrides),
    'allow_total', (select allow_total from overrides),
    'deny_total', (select deny_total from overrides),
    'usuarios_producao', (select usuarios_producao from overrides),
    'lista_producao', (select lista_producao from overrides)
  ),
  'backfill_de_leitura_necessario',
    (select ativos_validos_nao_superadmin from prod_summary) > 0,
  'situacao',
    case
      when (select ativos_validos_nao_superadmin from prod_summary) = 0
        then 'OK_SEM_MEMBROS_PROD'
      when (select producao from overrides) > 0
        then 'ATENCAO_OVERRIDES_PROD'
      else 'OK'
    end,
  'recomendacoes', (select lista from recomendacoes)
) as preparacao;

rollback;
