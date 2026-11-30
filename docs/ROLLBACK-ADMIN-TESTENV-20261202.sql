-- ROLLBACK — ADMIN CONCEDE HOMOLOGACAO E SUPERADMIN NAO E REBAIXADO — 02/12/2026
-- Restaura a versao anterior de app_admin_save_user:
--   canAccessTestEnv volta a ser restrita a superadmin e o rebaixamento por
--   "Salvar" volta a ser possivel.
-- Nao mexe em dados, grants ou policies.

begin;

do $guard$
declare
  v_def text;
begin
  select pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
    into v_def;
  if v_def is null then
    raise exception 'Abortado: app_admin_save_user(uuid,jsonb) nao encontrada.';
  end if;
  if v_def not like '%when coalesce(v_existing.is_superadmin, false) then true%' then
    raise exception 'Nada a desfazer: a funcao nao esta na versao do FORWARD.';
  end if;
end
$guard$;

create or replace function public.app_admin_save_user(
  p_session_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.users%rowtype;
  v_existing public.users%rowtype;
  v_user public.users%rowtype;
  v_id bigint := nullif(p_payload->>'id', '')::bigint;
  v_password text := nullif(p_payload->>'password', '');
  v_role_id bigint := nullif(p_payload->>'role_id', '')::bigint;
  v_expiration date := case
    when p_payload ? 'expiration_date' and nullif(p_payload->>'expiration_date', '') is not null
      then (p_payload->>'expiration_date')::date
    else null
  end;
  v_is_superadmin boolean;
  v_flag text;
  v_requested boolean;
  v_current boolean;
  v_old_payload jsonb := '{}'::jsonb;
  v_new_payload jsonb;
  v_changed_fields jsonb;
  v_role_id_atual bigint;
begin
  v_admin := public._auth_require_admin(p_session_id);
  v_is_superadmin := coalesce(v_admin.is_superadmin, false);

  if v_id is not null then
    select * into v_existing from public.users where id = v_id;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Usuário não encontrado.');
    end if;

    if coalesce(v_existing.is_superadmin, false) and not v_is_superadmin then
      return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem alterar um superadministrador.');
    end if;
  end if;

  -- Um administrador comum não pode criar/promover superadministradores
  -- nem concedir as permissões administrativas/sensíveis.
  if not v_is_superadmin then
    if coalesce((p_payload->>'is_superadmin')::boolean, false) then
      return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem conceder privilégios de superadministrador.');
    end if;

    foreach v_flag in array array[
      'canAccessUsers', 'canAccessSettings', 'canAccessAudit',
      'canAccessProdEnv', 'canAccessTestEnv'
    ] loop
      v_requested := coalesce((p_payload->>v_flag)::boolean, false);
      v_current := case
        when v_id is null then false
        else coalesce((to_jsonb(v_existing) ->> v_flag)::boolean, false)
      end;

      if v_requested and not v_current then
        return jsonb_build_object(
          'success', false,
          'error', 'Somente superadministradores podem conceder acesso a ' || v_flag || '.'
        );
      end if;
    end loop;

    if v_role_id is not null and exists (
      select 1 from public.roles where id = v_role_id and name = 'Administrador'
    ) then
      return jsonb_build_object('success', false, 'error', 'Somente superadministradores podem atribuir o perfil Administrador.');
    end if;
  end if;

  if v_password is not null and length(v_password) < 10 then
    return jsonb_build_object('success', false, 'error', 'A senha deve ter no mínimo 10 caracteres.');
  end if;

  if v_id is null then
    if v_password is null then
      return jsonb_build_object('success', false, 'error', 'A senha é obrigatória para novos usuários.');
    end if;

    insert into public.users (
      name, email, password,
      "canAccessDashboard", "canAccessClients", "canAccessProcesses",
      "canAccessPrazos", "canAccessCalendario", "canAccessPublicacoes",
      "canAccessContracts", "canAccessCashFlow", "canAccessReceivables",
      "canAccessProducts", "canAccessIndicators", "canAccessReports",
      "canAccessUsers", "canAccessSettings", "canAccessAudit", "canAccessLawyers",
      "canAccessDocuments", "canAccessDocTemplates", "canAccessDocGeneration",
      "canAccessLeads", "canAccessProdEnv", "canAccessTestEnv",
      is_superadmin, expiration_date, created_by, updated_by
    )
    values (
      p_payload->>'name', lower(btrim(p_payload->>'email')),
      extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
      coalesce((p_payload->>'canAccessDashboard')::boolean, false),
      coalesce((p_payload->>'canAccessClients')::boolean, false),
      coalesce((p_payload->>'canAccessProcesses')::boolean, false),
      coalesce((p_payload->>'canAccessPrazos')::boolean, false),
      coalesce((p_payload->>'canAccessCalendario')::boolean, false),
      coalesce((p_payload->>'canAccessPublicacoes')::boolean, false),
      coalesce((p_payload->>'canAccessContracts')::boolean, false),
      coalesce((p_payload->>'canAccessCashFlow')::boolean, false),
      coalesce((p_payload->>'canAccessReceivables')::boolean, false),
      coalesce((p_payload->>'canAccessProducts')::boolean, false),
      coalesce((p_payload->>'canAccessIndicators')::boolean, false),
      coalesce((p_payload->>'canAccessReports')::boolean, false),
      coalesce((p_payload->>'canAccessUsers')::boolean, false),
      coalesce((p_payload->>'canAccessSettings')::boolean, false),
      coalesce((p_payload->>'canAccessAudit')::boolean, false),
      coalesce((p_payload->>'canAccessLawyers')::boolean, false),
      coalesce((p_payload->>'canAccessDocuments')::boolean, false),
      coalesce((p_payload->>'canAccessDocTemplates')::boolean, false),
      coalesce((p_payload->>'canAccessDocGeneration')::boolean, false),
      coalesce((p_payload->>'canAccessLeads')::boolean, false),
      coalesce((p_payload->>'canAccessProdEnv')::boolean, false),
      coalesce((p_payload->>'canAccessTestEnv')::boolean, false),
      coalesce((p_payload->>'is_superadmin')::boolean, false),
      v_expiration, v_admin.id, v_admin.id
    )
    returning * into v_user;
  else
    update public.users set
      name = p_payload->>'name',
      email = lower(btrim(p_payload->>'email')),
      password = case when v_password is null then password
                      else extensions.crypt(v_password, extensions.gen_salt('bf', 10)) end,
      "canAccessDashboard" = coalesce((p_payload->>'canAccessDashboard')::boolean, false),
      "canAccessClients" = coalesce((p_payload->>'canAccessClients')::boolean, false),
      "canAccessProcesses" = coalesce((p_payload->>'canAccessProcesses')::boolean, false),
      "canAccessPrazos" = coalesce((p_payload->>'canAccessPrazos')::boolean, false),
      "canAccessCalendario" = coalesce((p_payload->>'canAccessCalendario')::boolean, false),
      "canAccessPublicacoes" = coalesce((p_payload->>'canAccessPublicacoes')::boolean, false),
      "canAccessContracts" = coalesce((p_payload->>'canAccessContracts')::boolean, false),
      "canAccessCashFlow" = coalesce((p_payload->>'canAccessCashFlow')::boolean, false),
      "canAccessReceivables" = coalesce((p_payload->>'canAccessReceivables')::boolean, false),
      "canAccessProducts" = coalesce((p_payload->>'canAccessProducts')::boolean, false),
      "canAccessIndicators" = coalesce((p_payload->>'canAccessIndicators')::boolean, false),
      "canAccessReports" = coalesce((p_payload->>'canAccessReports')::boolean, false),
      "canAccessUsers" = coalesce((p_payload->>'canAccessUsers')::boolean, false),
      "canAccessSettings" = coalesce((p_payload->>'canAccessSettings')::boolean, false),
      "canAccessAudit" = coalesce((p_payload->>'canAccessAudit')::boolean, false),
      "canAccessLawyers" = coalesce((p_payload->>'canAccessLawyers')::boolean, false),
      "canAccessDocuments" = coalesce((p_payload->>'canAccessDocuments')::boolean, false),
      "canAccessDocTemplates" = coalesce((p_payload->>'canAccessDocTemplates')::boolean, false),
      "canAccessDocGeneration" = coalesce((p_payload->>'canAccessDocGeneration')::boolean, false),
      "canAccessLeads" = coalesce((p_payload->>'canAccessLeads')::boolean, false),
      "canAccessProdEnv" = coalesce((p_payload->>'canAccessProdEnv')::boolean, false),
      "canAccessTestEnv" = coalesce((p_payload->>'canAccessTestEnv')::boolean, false),
      is_superadmin = coalesce((p_payload->>'is_superadmin')::boolean, false),
      expiration_date = v_expiration,
      updated_by = v_admin.id
    where id = v_id
    returning * into v_user;
  end if;

  if v_role_id is not null then
    delete from public.user_roles where user_id = v_user.id;
    insert into public.user_roles (user_id, role_id, environment, created_by, updated_by)
    values (v_user.id, v_role_id, coalesce(p_payload->>'environment', 'production'), v_admin.id, v_admin.id);
  end if;

  -- Auditoria da diferença efetiva de permissões.
  if v_id is not null then
    select ur.role_id into v_role_id_atual
    from public.user_roles ur
    where ur.user_id = v_existing.id
    order by ur.id
    limit 1;
    v_old_payload := public._auth_user_payload(v_existing)
                    || jsonb_build_object('role_id', v_role_id_atual);
  end if;
  v_new_payload := public._auth_user_payload(v_user)
                  || jsonb_build_object('role_id', coalesce(v_role_id, v_role_id_atual));

  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  into v_changed_fields
  from jsonb_each(v_new_payload) e
  where v_old_payload -> e.key is distinct from e.value;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    old_data, new_data, changed_fields, performed_at
  )
  values (
    'users', v_user.id::text, case when v_id is null then 'INSERT' else 'UPDATE' end,
    v_admin.id, coalesce(p_payload->>'environment', 'production'),
    v_old_payload, v_new_payload, v_changed_fields, now()
  );

  return jsonb_build_object('success', true, 'user', public._auth_user_payload(v_user));
end;
$$;

do $check$
declare
  v_def text;
begin
  select pg_get_functiondef('public.app_admin_save_user(uuid,jsonb)'::regprocedure)
    into v_def;
  if v_def not like '%''canAccessProdEnv'', ''canAccessTestEnv''%' then
    raise exception 'Falha: a regra original de ambiente nao foi restaurada.';
  end if;
  if v_def like '%when coalesce(v_existing.is_superadmin, false) then true%' then
    raise exception 'Falha: a protecao de superadmin continua ativa.';
  end if;
end
$check$;

notify pgrst, 'reload schema';

commit;
