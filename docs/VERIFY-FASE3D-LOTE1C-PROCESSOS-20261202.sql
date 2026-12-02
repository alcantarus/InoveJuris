-- VERIFY — FASE 3D / LOTE 1C: processes.update no Estagiário (SOMENTE LEITURA)
-- Data: 02/12/2026
-- Rode DEPOIS do FORWARD-FASE3D-LOTE1C-PROCESSOS-20261202.sql.

begin;

with
prod_roles as (
  select r.id, r.name
    from public.roles r
   where r.environment = 'production'
),
role_keys as (
  select rp.role_id, p.slug
    from public.role_permissions rp
    join public.permissions p on p.id = rp.permission_id
),
estagiario as (
  select pr.id, pr.name
    from prod_roles pr
   where pr.name like 'Estagi%'
),
estagiario_mod as (
  select e.name,
         exists (select 1 from role_keys rk where rk.role_id = e.id and rk.slug = 'processes.read')   as processes_read,
         exists (select 1 from role_keys rk where rk.role_id = e.id and rk.slug = 'processes.update') as processes_update,
         exists (select 1 from role_keys rk where rk.role_id = e.id and rk.slug = 'processes.create') as processes_create,
         exists (select 1 from role_keys rk where rk.role_id = e.id and rk.slug = 'processes.delete') as processes_delete,
         (select count(*) from role_keys rk where rk.role_id = e.id) as total_keys
    from estagiario e
),
adicionadas as (
  select r.name as perfil, p.slug
    from public.backup_fase3d_lote1c_added_20261202 b
    join public.roles r on r.id = b.role_id
    join public.permissions p on p.id = b.permission_id
),
outros_perfis_tocados as (
  select count(*) as qtd
    from public.backup_fase3d_lote1c_added_20261202 b
    join public.roles r on r.id = b.role_id
   where r.name not like 'Estagi%'
)
select jsonb_build_object(
  'etapa', 'FASE3D_LOTE1C_VERIFY',
  'somente_leitura', true,
  'medido_em', now(),
  'estagiario', coalesce((
    select jsonb_agg(jsonb_build_object(
             'name', em.name,
             'total_keys', em.total_keys,
             'processes_read', em.processes_read,
             'processes_create', em.processes_create,
             'processes_update', em.processes_update,
             'processes_delete', em.processes_delete
           ) order by em.name)
      from estagiario_mod em
  ), '[]'::jsonb),
  'adicionadas', coalesce((
    select jsonb_agg(jsonb_build_object('perfil', a.perfil, 'slug', a.slug)
                     order by a.perfil, a.slug)
      from adicionadas a
  ), '[]'::jsonb),
  'adicionadas_total', (select count(*) from adicionadas),
  'outros_perfis_tocados', (select qtd from outros_perfis_tocados),
  'situacao', case
    when (select count(*) from estagiario_mod) <> 1 then 'FALHA_PERFIL'
    when not coalesce((select processes_update from estagiario_mod), false) then 'FALHA_CHAVE'
    when coalesce((select processes_create from estagiario_mod), true) then 'FALHA_CREATE_EXTRA'
    when coalesce((select processes_delete from estagiario_mod), true) then 'FALHA_DELETE_EXTRA'
    when (select qtd from outros_perfis_tocados) > 0 then 'FALHA_OUTRO_PERFIL'
    else 'OK'
  end
) as verify;

rollback;
