-- VERIFY — PERFIL DO VÍNCULO (somente leitura) — 01/12/2026
-- Rode ANTES (para ver o estrago) e DEPOIS do FORWARD-PERFIL-VINCULO.
-- Nada e alterado.

-- 1) A RPC existe e o cliente autenticado pode executar?
select
  to_regprocedure('public.app_unified_set_member_profile(uuid,bigint,uuid,bigint)') is not null as rpc_existe,
  case
    when to_regprocedure('public.app_unified_set_member_profile(uuid,bigint,uuid,bigint)') is null then false
    else has_function_privilege(
      'authenticated',
      'public.app_unified_set_member_profile(uuid,bigint,uuid,bigint)',
      'EXECUTE'
    )
  end as authenticated_executa;

-- 2) Vínculos ATIVOS sem perfil (role_id nulo): a tela mostra "-" e o perfil
--    não pode ser alterado porque não há de onde partir.
select count(*) as vinculos_ativos_sem_perfil
from public.user_organizations
where is_active and role_id is null;

select o.name as empresa, u.name as pessoa
from public.user_organizations uo
join public.users u on u.id = uo.user_id
join public.organizations o on o.id = uo.organization_id
where uo.is_active and uo.role_id is null
order by o.name, u.name
limit 50;

-- 3) Vínculos em que o nome do perfil (role_id) contradiz o cargo (role_key).
--    É o sintoma clássico de ter usado a RPC antiga, que só mexia no role_key.
select o.name as empresa, u.name as pessoa,
       r.name as perfil, uo.role_key as cargo, uo.is_active
from public.user_organizations uo
join public.users u on u.id = uo.user_id
join public.organizations o on o.id = uo.organization_id
left join public.roles r on r.id = uo.role_id
where uo.is_active
  and (
    (lower(coalesce(r.name, '')) like '%administrador%' and coalesce(uo.role_key, '') <> 'admin')
    or (lower(coalesce(r.name, '')) like '%advogado%' and coalesce(uo.role_key, '') <> 'lawyer')
    or (lower(coalesce(r.name, '')) like '%estagi%' and coalesce(uo.role_key, '') <> 'assistant')
    or (lower(coalesce(r.name, '')) like '%viewer%' and coalesce(uo.role_key, '') <> 'viewer')
  )
order by o.name, u.name
limit 50;

-- 4) Gate: "PENDENTE" antes do FORWARD; "OK" depois.
select case
  when to_regprocedure('public.app_unified_set_member_profile(uuid,bigint,uuid,bigint)') is not null
  then 'OK'
  else 'PENDENTE (aplicar FORWARD-PERFIL-VINCULO-20261201.sql)'
end as medicao;
