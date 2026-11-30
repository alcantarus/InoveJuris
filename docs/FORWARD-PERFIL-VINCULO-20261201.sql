-- FORWARD — PERFIL DO VÍNCULO (corrige "mudar o perfil e não salvar") — 01/12/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
--
-- Causa do bug:
--   1) O "Salvar" da edicao em /organizacao nunca enviava o perfil escolhido;
--      gravava nome/e-mail/flags e as excecoes, mas nao tocava em
--      user_organizations.role_id — a coluna que a tela mostra como "Perfil".
--   2) A RPC antiga app_org_update_member_role so altera role_key (cargo
--      grosso), entao o nome do perfil exibido nunca mudava.
--
-- O que muda: cria public.app_unified_set_member_profile, que grava o perfil
--   no vinculo com as duas colunas coerentes:
--     role_id    -> perfil (conjunto de chaves exibido na tela)
--     role_key   -> cargo grosso usado nas verificacoes de admin
--   Resolve o perfil por NOME dentro do ambiente da empresa (test/production),
--   preferindo o perfil da propria empresa over o global.
--
-- O que NAO muda: nenhuma policy, flag, tabela de negocio, RPC existente.
--   app_org_update_member_role e app_org_invite_member continuam como estao.
-- Para desfazer: ROLLBACK-PERFIL-VINCULO-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare v integer;
begin
  select count(*) into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'app_unified_access';
  if v <> 1 then
    raise exception 'Abortado: execute antes o FORWARD-MODULO-UNIFICADO-FASE2-RPCS.';
  end if;
end
$guard$;

create or replace function public.app_unified_set_member_profile(
  p_session_id uuid,
  p_user_id bigint,
  p_organization_id uuid,
  p_role_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_super boolean;
  v_caller bigint;
  v_org uuid;
  v_env text;
  v_is_demo boolean;
  v_name text;
  v_target bigint;
  v_target_name text;
  v_role_key text;
  v_old_role bigint;
  v_old_key text;
  v_old_name text;
  v_admins integer;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_caller := (v_payload->>'id')::bigint;

  select o.id,
         case when coalesce(o.is_demo, false) then 'test' else 'production' end,
         coalesce(o.is_demo, false)
    into v_org, v_env, v_is_demo
    from public.organizations o
   where o.id = p_organization_id;

  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Empresa não encontrada.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations uo
       where uo.user_id = v_caller
         and uo.organization_id = v_org
         and uo.is_active
         and uo.role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  -- Nome do perfil escolhido (a tela envia o role_id)
  select lower(btrim(r.name)) into v_name
    from public.roles r
   where r.id = p_role_id;

  if v_name is null then
    return jsonb_build_object('success', false, 'error', 'Perfil não encontrado.');
  end if;

  -- Mesmo nome dentro do ambiente da empresa; perfil da empresa tem prioridade
  select r.id, r.name into v_target, v_target_name
    from public.roles r
   where lower(btrim(r.name)) = v_name
     and r.environment = v_env
   order by case when r.organization_id = v_org then 0 else 1 end, r.id
   limit 1;

  -- Fallback: mesmo nome em outro ambiente (perfis legados)
  if v_target is null then
    select r.id, r.name into v_target, v_target_name
      from public.roles r
     where lower(btrim(r.name)) = v_name
     order by case when r.environment = v_env then 0 else 1 end,
              case when r.organization_id = v_org then 0 else 1 end,
              r.id
     limit 1;
  end if;

  if v_target is null then
    return jsonb_build_object(
      'success', false,
      'error', 'Perfil não encontrado para o ambiente desta empresa.'
    );
  end if;

  v_role_key := case
    when v_name like '%administrador%' then 'admin'
    when v_name like '%advogado%' then 'lawyer'
    when v_name like '%estagi%' then 'assistant'
    else 'viewer'
  end;

  -- Vínculo atual
  select uo.role_id, uo.role_key into v_old_role, v_old_key
    from public.user_organizations uo
   where uo.user_id = p_user_id
     and uo.organization_id = v_org
     and uo.is_active
   order by uo.id desc
   limit 1;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Membro não encontrado nesta empresa.');
  end if;

  select r.name into v_old_name from public.roles r where r.id = v_old_role;

  -- Não rebaixar o último administrador da empresa
  if coalesce(v_old_key, '') = 'admin' and v_role_key <> 'admin' then
    select count(*) into v_admins
      from public.user_organizations
     where organization_id = v_org and is_active and role_key = 'admin';

    if v_admins <= 1 then
      return jsonb_build_object(
        'success', false,
        'error', 'Não é possível rebaixar o último administrador da empresa.'
      );
    end if;
  end if;

  update public.user_organizations
     set role_id = v_target,
         role_key = v_role_key
   where user_id = p_user_id
     and organization_id = v_org
     and is_active;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment,
     old_data, new_data, performed_at, organization_id)
  values (
    'user_organizations', p_user_id::text, 'member_profile_changed', v_caller, v_env,
    jsonb_build_object('role_id', v_old_role, 'profile', v_old_name, 'role_key', v_old_key),
    jsonb_build_object('role_id', v_target, 'profile', v_target_name, 'role_key', v_role_key),
    now(), v_org
  );

  return jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'role_id', v_target,
    'role_key', v_role_key,
    'profile', v_target_name
  );
end $$;

revoke all on function public.app_unified_set_member_profile(uuid, bigint, uuid, bigint) from public, anon;
grant execute on function public.app_unified_set_member_profile(uuid, bigint, uuid, bigint) to authenticated;

notify pgrst, 'reload schema';

commit;
