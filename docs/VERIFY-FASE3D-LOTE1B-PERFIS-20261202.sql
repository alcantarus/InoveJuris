-- VERIFY — FASE 3D / LOTE 1B: perfis de produção (SOMENTE LEITURA)
-- Data: 02/12/2026
-- Rode DEPOIS do FORWARD-FASE3D-LOTE1B-PERFIS-20261202.sql.
--
-- Prova três coisas:
--   1. REGRESSÕES = 0: nenhuma flag legada ficou sem o CRUD equivalente
--      (ou seja, a virada não retira acesso de ninguém).
--   2. TETO aplicado: as chaves de escrita aprovadas estão presentes.
--   3. Isolamento: homologação (environment<>'production') e o perfil
--      Administrador não receberam nenhuma linha deste lote.
--
-- Somente leitura: begin ... rollback, uma linha JSONB em "verify".

begin;

with
prod_roles as (
  select r.id, r.name, r.environment
    from public.roles r
   where r.environment = 'production'
),
role_keys as (
  select rp.role_id, p.slug
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
),
totais as (
  select pr.id,
         pr.name,
         count(rk.slug) as total_keys,
         count(*) filter (where rk.slug like '%.read')   as read_keys,
         count(*) filter (where rk.slug like '%.create') as create_keys,
         count(*) filter (where rk.slug like '%.update') as update_keys,
         count(*) filter (where rk.slug like '%.delete') as delete_keys
    from prod_roles pr
    left join role_keys rk on rk.role_id = pr.id
   group by pr.id, pr.name
),
alias_expect as (
  select pr.id as role_id,
         pr.name as perfil,
         pl.slug as chave_legada,
         a.new_slug as chave_crud
    from prod_roles pr
    join role_keys rk on rk.role_id = pr.id
    join public.permissions pl on pl.slug = rk.slug
    join public.permission_aliases a on a.legacy_slug = pl.slug
),
regressoes as (
  select ae.perfil, ae.chave_legada, ae.chave_crud
    from alias_expect ae
   where not exists (
     select 1 from role_keys rk2
      where rk2.role_id = ae.role_id
        and rk2.slug = ae.chave_crud
   )
),
teto_esperado(perfil_prefixo, slug) as (
  values
    ('Estagi%', 'clients.create'),
    ('Estagi%', 'clients.update'),
    ('Estagi%', 'contracts.update'),
    ('Secret%', 'clients.update'),
    ('Secret%', 'prazos.update'),
    ('Secret%', 'calendario.update')
),
teto_faltando as (
  select pr.name as perfil, t.slug
    from teto_esperado t
    join prod_roles pr on pr.name like t.perfil_prefixo
   where not exists (
     select 1 from role_keys rk
      where rk.role_id = pr.id
        and rk.slug = t.slug
   )
),
adicionadas as (
  select r.name as perfil,
         count(*) as qtd,
         jsonb_agg(p.slug order by p.slug) as slugs
    from public.backup_fase3d_lote1b_added_20261202 b
    join public.roles r on r.id = b.role_id
    join public.permissions p on p.id = b.permission_id
   group by r.name
),
demo_roles as (
  select r.id, r.name, r.environment,
         (select count(*) from role_keys rk where rk.role_id = r.id) as keys
    from public.roles r
   where r.environment is distinct from 'production'
),
demo_tocada as (
  select count(*) as qtd
    from public.backup_fase3d_lote1b_added_20261202 b
    join public.roles r on r.id = b.role_id
   where r.environment is distinct from 'production'
),
admin_check as (
  select r.name as perfil,
         (select count(*) from role_keys rk where rk.role_id = r.id) as keys,
         (select count(*) from public.backup_fase3d_lote1b_added_20261202 b
           where b.role_id = r.id) as linhas_do_lote
    from public.roles r
   where r.environment = 'production'
     and r.name like 'Administr%'
)
select jsonb_build_object(
  'database', current_database(),
  'medido_em', now(),
  'etapa', 'FASE3D_LOTE1B_VERIFY',
  'somente_leitura', true,
  'perfis_producao', coalesce((
    select jsonb_agg(jsonb_build_object(
             'name', t.name,
             'total_keys', t.total_keys,
             'read', t.read_keys,
             'create', t.create_keys,
             'update', t.update_keys,
             'delete', t.delete_keys
           ) order by t.name)
      from totais t
  ), '[]'::jsonb),
  'regressoes', coalesce((
    select jsonb_agg(jsonb_build_object(
             'perfil', r.perfil,
             'chave_legada', r.chave_legada,
             'esperada', r.chave_crud
           ) order by r.perfil, r.chave_legada)
      from regressoes r
  ), '[]'::jsonb),
  'regressoes_total', (select count(*) from regressoes),
  'teto_faltando', coalesce((
    select jsonb_agg(jsonb_build_object('perfil', tf.perfil, 'slug', tf.slug)
                     order by tf.perfil, tf.slug)
      from teto_faltando tf
  ), '[]'::jsonb),
  'teto_faltando_total', (select count(*) from teto_faltando),
  'adicionadas_por_perfil', coalesce((
    select jsonb_agg(jsonb_build_object(
             'perfil', a.perfil,
             'qtd', a.qtd,
             'slugs', a.slugs
           ) order by a.perfil)
      from adicionadas a
  ), '[]'::jsonb),
  'adicionadas_total', (select coalesce(sum(qtd), 0) from adicionadas),
  'demo', jsonb_build_object(
    'perfis', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', d.name,
               'environment', d.environment,
               'keys', d.keys
             ) order by d.name)
        from demo_roles d
    ), '[]'::jsonb),
    'tocada_pelo_lote', (select qtd from demo_tocada)
  ),
  'administrador', coalesce((
    select jsonb_agg(jsonb_build_object(
             'perfil', ac.perfil,
             'keys', ac.keys,
             'linhas_do_lote', ac.linhas_do_lote
           ))
      from admin_check ac
  ), '[]'::jsonb),
  'situacao', case
    when (select count(*) from regressoes) > 0 then 'FALHA_REGRESSAO'
    when (select count(*) from teto_faltando) > 0 then 'FALHA_TETO'
    when (select qtd from demo_tocada) > 0 then 'FALHA_DEMO'
    when exists (
      select 1 from admin_check ac where ac.linhas_do_lote > 0
    ) then 'FALHA_ADMIN'
    else 'OK'
  end
) as verify;

rollback;
