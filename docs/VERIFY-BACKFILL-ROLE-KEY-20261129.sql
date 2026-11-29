-- VERIFY — Item 4 / Fase A: backfill de role_key
-- Somente leitura. Termina em rollback.

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as verificado_em;

select uo.user_id,
       u.email,
       uo.organization_id,
       o.name as organizacao,
       o.is_demo,
       uo.role_id,
       uo.role_key,
       uo.is_active
  from public.user_organizations uo
  left join public.users u on u.id = uo.user_id
  left join public.organizations o on o.id = uo.organization_id
 order by o.is_demo desc, o.name;

with checks as (
  select
    (select count(*) from public.user_organizations
      where user_id = 2
        and organization_id = 'eaf29983-1998-40a4-bd07-03ea09b4adfa'
        and role_key = 'admin') = 1 as producao_admin_ok,
    (select count(*) from public.user_organizations
      where user_id = 2
        and organization_id = 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'
        and role_key = 'viewer') = 1 as demo_viewer_ok,
    (select count(*) from public.user_organizations
      where user_id = 2 and role_key is null) = 0 as sem_nulos_ok
)
select case when producao_admin_ok and demo_viewer_ok and sem_nulos_ok
            then 'OK' else 'FALHA' end as situacao,
       producao_admin_ok, demo_viewer_ok, sem_nulos_ok
  from checks;

rollback;
