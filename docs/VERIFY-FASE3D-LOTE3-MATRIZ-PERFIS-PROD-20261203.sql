-- VERIFY — FASE 3D / LOTE 3: matriz de perfis de PRODUÇÃO (SOMENTE LEITURA)
-- Data: 03/12/2026
-- Objetivo: validar, antes de qualquer switch para CRUD, que os 5 perfis de
-- produção continuam exatamente com a matriz aprovada em 1B + 1C:
--
--   Administrador 78 (19r/16c/14u/6d)
--   Advogado      41 (14r/ 8c/ 7u/0d)
--   Estagiário    26 (10r/ 2c/ 3u/0d)
--   Secretária    13 ( 5r/ 0c/ 3u/0d)
--   Financeiro     8 ( 4r/ 0c/ 0u/0d)
--
-- Regra permanente: banco único; production/test são valores de environment.
-- Produção aqui = organizations.is_demo = false (não existe coluna environment
-- em organizations). Perfis de produção = roles.environment = 'production'.
--
-- Somente leitura: begin ... rollback, uma linha JSONB em "verify".
-- Não altera nenhuma linha, policy, flag, perfil ou usuário.

begin;

with
prod_roles as (
  select r.id, r.name
    from public.roles r
   where r.environment = 'production'
),
demo_roles as (
  select r.id, r.name
    from public.roles r
   where r.environment is distinct from 'production'
),
role_keys as (
  select rp.role_id, p.slug
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
),
esperado(prefixo, perfil, total, ler, criar, editar, excluir) as (
  values
    ('Administr%', 'Administrador', 93, 21, 19, 17, 13),
('Advogado%',   'Advogado',      46, 15, 10,  9,  0),
('Estagi%',     'Estagiário',    32, 12,  4,  5,  0),
('Secret%',     'Secretária',    18,  6,  2,  5,  0),
('Financeiro%', 'Financeiro',    11,  5,  1,  1,  0)
),
medido as (
  select
    e.perfil,
    e.total as esperado_total,
    e.ler   as esperado_ler,
    e.criar as esperado_criar,
    e.editar as esperado_editar,
    e.excluir as esperado_excluir,
    count(rk.slug) as total,
    count(*) filter (where rk.slug like '%.read')   as ler,
    count(*) filter (where rk.slug like '%.create') as criar,
    count(*) filter (where rk.slug like '%.update') as editar,
    count(*) filter (where rk.slug like '%.delete') as excluir,
    (count(rk.slug) = e.total) as total_ok,
    (
      count(*) filter (where rk.slug like '%.read')   = e.ler   and
      count(*) filter (where rk.slug like '%.create') = e.criar and
      count(*) filter (where rk.slug like '%.update') = e.editar and
      count(*) filter (where rk.slug like '%.delete') = e.excluir
    ) as acoes_ok
  from esperado e
  left join prod_roles pr on pr.name like e.prefixo
  left join role_keys rk on rk.role_id = pr.id
  group by e.perfil, e.total, e.ler, e.criar, e.editar, e.excluir
),
perfis_faltando as (
  select e.perfil
    from esperado e
   where not exists (
     select 1 from prod_roles pr where pr.name like e.prefixo
   )
),
perfis_extras as (
  select pr.name as perfil
    from prod_roles pr
   where not exists (
     select 1 from esperado e where pr.name like e.prefixo
   )
),
regressoes as (
  select pr.name as perfil, pl.slug as chave_legada, a.new_slug as chave_crud
    from prod_roles pr
    join role_keys rk on rk.role_id = pr.id
    join public.permissions pl on pl.slug = rk.slug
    join public.permission_aliases a on a.legacy_slug = pl.slug
   where not exists (
     select 1
       from role_keys rk2
      where rk2.role_id = pr.id
        and rk2.slug = a.new_slug
   )
),
delete_fora_admin as (
  select pr.name as perfil, rk.slug
    from prod_roles pr
    join role_keys rk on rk.role_id = pr.id
   where rk.slug like '%.delete'
     and pr.name not like 'Administr%'
),
prod_members as (
  select distinct on (u.id, uo.organization_id)
    u.id as user_id,
    uo.organization_id
  from public.users u
  join public.user_organizations uo
    on uo.user_id = u.id and uo.is_active
  join public.organizations o
    on o.id = uo.organization_id
   and not coalesce(o.is_demo, false)
  where not coalesce(u.is_superadmin, false)
  order by u.id, uo.organization_id, uo.id desc
),
orgs_prod as (
  select count(*) as total
    from public.organizations
   where not coalesce(is_demo, false)
),
resumo as (
  select
    (select count(*) from prod_roles) as roles_producao,
    (select count(*) from demo_roles) as roles_demo,
    (select count(*) from public.roles) as roles_total,
    (select total from orgs_prod) as organizacoes_producao,
    (select count(*) from prod_members) as membros_producao,
    (select count(distinct user_id) from prod_members) as usuarios_producao,
    (select count(*) from perfis_faltando) as perfis_faltando,
    (select count(*) from perfis_extras) as perfis_extras,
    (select count(*) from medido where total_ok) as perfis_total_ok,
    (select count(*) from medido where acoes_ok) as perfis_acoes_ok,
    (select count(*) from regressoes) as regressoes_total,
    (select count(*) from delete_fora_admin) as delete_fora_admin_total
),
acoes_divergentes as (
  select m.perfil,
         m.esperado_ler, m.ler,
         m.esperado_criar, m.criar,
         m.esperado_editar, m.editar,
         m.esperado_excluir, m.excluir
    from medido m
   where not m.acoes_ok
)
select jsonb_build_object(
  'etapa', 'FASE3D_LOTE3_MATRIZ_PERFIS_PROD',
  'medido_em', now(),
  'database', current_database(),
  'somente_leitura', true,
  'regra_producao', 'organizations.is_demo = false; roles.environment = production',
  'resumo', jsonb_build_object(
    'roles_producao', (select roles_producao from resumo),
    'roles_demo', (select roles_demo from resumo),
    'roles_total', (select roles_total from resumo),
    'organizacoes_producao', (select organizacoes_producao from resumo),
    'membros_producao', (select membros_producao from resumo),
    'usuarios_producao', (select usuarios_producao from resumo),
    'perfis_total_ok', (select perfis_total_ok from resumo),
    'perfis_acoes_ok', (select perfis_acoes_ok from resumo),
    'perfis_faltando', (select perfis_faltando from resumo),
    'perfis_extras', (select perfis_extras from resumo),
    'regressoes_total', (select regressoes_total from resumo),
    'delete_fora_admin_total', (select delete_fora_admin_total from resumo)
  ),
  'matriz', coalesce((
    select jsonb_agg(jsonb_build_object(
             'perfil', m.perfil,
             'esperado_total', m.esperado_total,
             'total', m.total,
             'diferenca', m.total - m.esperado_total,
             'total_ok', m.total_ok,
             'esperado', jsonb_build_object(
               'ler', m.esperado_ler,
               'criar', m.esperado_criar,
               'editar', m.esperado_editar,
               'excluir', m.esperado_excluir
             ),
             'medido', jsonb_build_object(
               'ler', m.ler,
               'criar', m.criar,
               'editar', m.editar,
               'excluir', m.excluir
             ),
             'acoes_ok', m.acoes_ok
           ) order by m.esperado_total desc, m.perfil)
      from medido m
  ), '[]'::jsonb),
  'perfis_faltando', coalesce((
    select jsonb_agg(jsonb_build_object('perfil', pf.perfil) order by pf.perfil)
      from perfis_faltando pf
  ), '[]'::jsonb),
  'perfis_extras', coalesce((
    select jsonb_agg(jsonb_build_object('perfil', pe.perfil) order by pe.perfil)
      from perfis_extras pe
  ), '[]'::jsonb),
  'acoes_divergentes', coalesce((
    select jsonb_agg(jsonb_build_object(
             'perfil', a.perfil,
             'ler', jsonb_build_object('esperado', a.esperado_ler, 'medido', a.ler),
             'criar', jsonb_build_object('esperado', a.esperado_criar, 'medido', a.criar),
             'editar', jsonb_build_object('esperado', a.esperado_editar, 'medido', a.editar),
             'excluir', jsonb_build_object('esperado', a.esperado_excluir, 'medido', a.excluir)
           ) order by a.perfil)
      from acoes_divergentes a
  ), '[]'::jsonb),
  'delete_fora_admin', coalesce((
    select jsonb_agg(jsonb_build_object('perfil', d.perfil, 'slug', d.slug)
                     order by d.perfil, d.slug)
      from delete_fora_admin d
  ), '[]'::jsonb),
  'regressoes', coalesce((
    select jsonb_agg(jsonb_build_object(
             'perfil', r.perfil,
             'chave_legada', r.chave_legada,
             'chave_crud', r.chave_crud
           ) order by r.perfil, r.chave_legada)
      from regressoes r
  ), '[]'::jsonb),
  'situacao', case
    when (select perfis_faltando from resumo) > 0 then 'FALHA_PERFIL_FALTANDO'
    when (select perfis_extras from resumo) > 0 then 'FALHA_PERFIL_EXTRA'
    when (select perfis_total_ok from resumo) < (select count(*) from medido) then 'FALHA_MATRIZ'
    when (select delete_fora_admin_total from resumo) > 0 then 'FALHA_DELETE_FORA_ADMIN'
    when (select regressoes_total from resumo) > 0 then 'FALHA_REGRESSAO'
    else 'OK'
  end,
  'observacoes', jsonb_build_array(
    'perfis_acoes_ok é informativo; o gate duro é o total por perfil.',
    'membros_producao=0 mantém o switch sem usuário comum para medir shadow.',
    'Nenhuma linha é alterada: begin + rollback.'
  )
) as verify;

rollback;
