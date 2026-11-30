-- VERIFY — ADMIN CONCEDE HOMOLOGACAO E SUPERADMIN NAO E REBAIXADO — 02/12/2026
-- Somente leitura. Rode ANTES (PENDENTE) e DEPOIS (OK) do FORWARD.
-- Uma linha, cinco colunas.

select
  to_regprocedure('public.app_admin_save_user(uuid,jsonb)') is not null as funcao_existe,
  case
    when to_regprocedure('public.app_admin_save_user(uuid,jsonb)') is null then null
    else pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
         like '%''canAccessProdEnv'', ''canAccessTestEnv''%'
  end as test_env_restrita,
  case
    when to_regprocedure('public.app_admin_save_user(uuid,jsonb)') is null then null
    else pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
         like '%''canAccessUsers'', ''canAccessSettings'', ''canAccessAudit''%'
  end as outras_restritas,
  case
    when to_regprocedure('public.app_admin_save_user(uuid,jsonb)') is null then null
    else pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
         like '%when coalesce(v_existing.is_superadmin, false) then true%'
  end as protege_superadmin,
  case
    when to_regprocedure('public.app_admin_save_user(uuid,jsonb)') is null
      then 'FALHA (funcao ausente)'
    when pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
         like '%''canAccessProdEnv'', ''canAccessTestEnv''%'
      then 'PENDENTE (aplicar FORWARD)'
    when pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
         not like '%''canAccessUsers'', ''canAccessSettings'', ''canAccessAudit''%'
      then 'FALHA (outras flags liberadas)'
    when pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
         not like '%when coalesce(v_existing.is_superadmin, false) then true%'
      then 'PENDENTE (falta protecao de superadmin)'
    else 'OK'
  end as medicao;
