-- ============================================================================
-- Remoção definitiva das colunas users.canAccess* (07/12/2026)
--
-- Pré-requisito: nenhuma policy de RLS referencia as colunas (verificado).
-- Dependências tratadas aqui:
--   - triggers que mantinham as flags (users e user_organizations);
--   - funções _enforce_*/_recalc_*;
--   - _auth_require_admin, app_get_security_data e app_complete_login (agora
--     decidem por CRUD / vínculos de organização);
--   - app_admin_save_user (deixa de ler/gravar as flags).
--
-- Backup das colunas em public.backup_users_canaccess_20261207.
-- Rollback: recriar as colunas (boolean) e restaurar do backup; recriar as
-- funções pela versão anterior no histórico do git.
-- ============================================================================

begin;

-- 1) Triggers e funções que mantinham as flags.
drop trigger if exists trg_enforce_demo_environment on public.users;
drop trigger if exists trg_enforce_superadmin_env on public.users;
drop trigger if exists trg_recalc_environment on public.user_organizations;
drop function if exists public._enforce_demo_environment();
drop function if exists public._enforce_superadmin_env();
drop function if exists public._trg_recalc_environment();
drop function if exists public._recalc_user_environment(bigint);

-- 2) _auth_require_admin: gate pelo CRUD (users.read) em vez da flag.
create or replace function public._auth_require_admin(p_session_id uuid)
returns public.users
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_user public.users%rowtype;
  v_org uuid;
begin
  v_payload := public._auth_session_payload(p_session_id, null);

  select organization_id into v_org
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_payload is null
     or (coalesce((v_payload->>'is_superadmin')::boolean, false) = false
         and coalesce(public.user_can_for((v_payload->>'id')::bigint, v_org, 'users.read'), false) = false) then
    raise exception 'Acesso negado';
  end if;

  select * into v_user from public.users where id = (v_payload->>'id')::bigint;
  return v_user;
end;
$function$;

-- 3) app_get_security_data: gate por audit.read.
CREATE OR REPLACE FUNCTION public.app_get_security_data(p_session_id uuid, p_environment text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_admin public.users%rowtype;
  v_payload jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, p_environment);

  if v_payload is null
     or (coalesce((v_payload->>'is_superadmin')::boolean, false) = false
         and coalesce(public.user_can_for(
           (v_payload->>'id')::bigint,
           (select organization_id from public.user_sessions where id = p_session_id),
           'audit.read'
         ), false) = false) then
    raise exception 'Acesso negado';
  end if;

  select * into v_admin from public.users where id = (v_payload->>'id')::bigint;

  return jsonb_build_object(
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'user_id', s.user_id,
        'user', jsonb_build_object('name', u.name, 'email', u.email),
        'environment', s.environment,
        'ip_address', s.ip_address,
        'user_agent', s.user_agent,
        'login_at', s.login_at,
        'last_seen_at', s.last_seen_at,
        'logout_at', s.logout_at
      ) order by s.login_at desc)
      from (
        select * from public.user_sessions
        where environment = p_environment
        order by login_at desc limit 500
      ) s
      left join public.users u on u.id = s.user_id
    ), '[]'::jsonb),
    'failed', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'email', a.email,
        'ip_address', a.ip_address,
        'user_agent', a.user_agent,
        'reason', a.reason,
        'attempted_at', a.attempted_at
      ) order by a.attempted_at desc)
      from (
        select * from public.login_attempts
        where environment = p_environment
        order by attempted_at desc limit 500
      ) a
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'user_id', d.user_id,
        'device_name', d.device_name,
        'user_agent', d.user_agent,
        'ip_address', d.ip_address,
        'location', d.location,
        'trusted_at', d.trusted_at,
        'last_used_at', d.last_used_at
      ) order by d.last_used_at desc)
      from (
        select * from public.trusted_devices
        where environment = p_environment
        order by last_used_at desc limit 500
      ) d
    ), '[]'::jsonb)
  );
end;
$function$;


-- 4) app_complete_login: acesso a ambiente pelos vínculos.
CREATE OR REPLACE FUNCTION public.app_complete_login(p_challenge uuid, p_environment text, p_ip text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_challenge public.login_challenges%rowtype;
  v_user public.users%rowtype;
  v_session_id uuid;
  v_ua text := left(coalesce(p_user_agent, 'Desconhecido'), 500);
  v_trusted public.trusted_devices%rowtype;
  v_previous integer := 0;
begin
  if p_environment not in ('production', 'test') then
    return jsonb_build_object('success', false, 'error', 'Ambiente inválido.');
  end if;

  select * into v_challenge
  from public.login_challenges
  where id = p_challenge
    and used_at is null
    and expires_at > now()
  for update;

  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'A validação expirou. Faça login novamente.',
      'code', 'invalid_challenge'
    );
  end if;

  select * into v_user
  from public.users
  where id = v_challenge.user_id;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Usuário não encontrado.');
  end if;

  if not coalesce(v_user.is_superadmin, false) and not exists (
    select 1
      from public.user_organizations uo
      join public.organizations o on o.id = uo.organization_id
     where uo.user_id = v_user.id
       and uo.is_active
       and (case when o.is_demo then 'test' else 'production' end) = p_environment
  ) then
    return jsonb_build_object('success', false, 'error', 'Você não tem permissão para acessar este ambiente.');
  end if;

  update public.login_challenges set used_at = now() where id = v_challenge.id;

  update public.user_sessions
  set logout_at = now(), last_seen_at = now()
  where user_id = v_user.id and logout_at is null;

  select * into v_trusted
  from public.trusted_devices
  where user_id = v_user.id and user_agent = v_ua
  limit 1;

  if found then
    update public.trusted_devices set last_used_at = now() where id = v_trusted.id;
  else
    select count(*) into v_previous
    from public.user_sessions
    where user_id = v_user.id and user_agent = v_ua;

    if v_previous = 0 then
      insert into public.notifications (user_id, title, message, type, environment, created_at)
      values (
        v_user.id,
        'Alerta de Segurança',
        'Acesso de um novo dispositivo (' || v_ua || ').',
        'warning',
        p_environment,
        now()
      );
    end if;
  end if;

  insert into public.user_sessions (
    user_id, environment, ip_address, user_agent, login_at, last_seen_at
  )
  values (v_user.id, p_environment, p_ip, v_ua, now(), now())
  returning id into v_session_id;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment, new_data, performed_at
  )
  values (
    'user_sessions', v_session_id::text, 'login', v_user.id, p_environment,
    jsonb_build_object('ip_address', p_ip, 'user_agent', v_ua, 'login_at', now()),
    now()
  );

  return jsonb_build_object(
    'success', true,
    'sessionId', v_session_id,
    'user', public._auth_user_payload(v_user, v_session_id) || jsonb_build_object('environment', p_environment)
  );
end;
$function$;


-- 5) app_admin_save_user: sem leitura/gravação das flags.
CREATE OR REPLACE FUNCTION public.app_admin_save_user(p_session_id uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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
      is_superadmin, expiration_date, created_by, updated_by
    )
    values (
      p_payload->>'name', lower(btrim(p_payload->>'email')),
      extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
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
      is_superadmin = case
        when coalesce(v_existing.is_superadmin, false) then true
        else coalesce((p_payload->>'is_superadmin')::boolean, false)
      end,
      expiration_date = v_expiration,
      updated_by = v_admin.id
    where id = v_id
    returning * into v_user;
  end if;

  if v_role_id is not null then
    delete from public.user_roles where user_id = v_user.id;
    insert into public.user_roles (user_id, role_id, environment, created_by, updated_by)
    values (v_user.id, v_role_id, case when lower(btrim(coalesce(p_payload->>'environment',''))) in ('production','test') then lower(btrim(p_payload->>'environment','')) else 'test' end, v_admin.id, v_admin.id);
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
    v_admin.id, case when lower(btrim(coalesce(p_payload->>'environment',''))) in ('production','test') then lower(btrim(p_payload->>'environment','')) else 'test' end,
    v_old_payload, v_new_payload, v_changed_fields, now()
  );

  return jsonb_build_object('success', true, 'user', public._auth_user_payload(v_user));
end;
$function$;


-- 6) Backup das colunas e remoção definitiva.
create table if not exists public.backup_users_canaccess_20261207 as
select id,
  "canAccessDashboard",
  "canAccessClients",
  "canAccessProcesses",
  "canAccessPrazos",
  "canAccessCalendario",
  "canAccessPublicacoes",
  "canAccessContracts",
  "canAccessCashFlow",
  "canAccessReceivables",
  "canAccessProducts",
  "canAccessIndicators",
  "canAccessReports",
  "canAccessUsers",
  "canAccessSettings",
  "canAccessAudit",
  "canAccessLawyers",
  "canAccessDocuments",
  "canAccessDocTemplates",
  "canAccessDocGeneration",
  "canAccessLeads",
  "canAccessProdEnv",
  "canAccessTestEnv"
from public.users;

alter table public.users
  drop column if exists "canAccessDashboard",
  drop column if exists "canAccessClients",
  drop column if exists "canAccessProcesses",
  drop column if exists "canAccessPrazos",
  drop column if exists "canAccessCalendario",
  drop column if exists "canAccessPublicacoes",
  drop column if exists "canAccessContracts",
  drop column if exists "canAccessCashFlow",
  drop column if exists "canAccessReceivables",
  drop column if exists "canAccessProducts",
  drop column if exists "canAccessIndicators",
  drop column if exists "canAccessReports",
  drop column if exists "canAccessUsers",
  drop column if exists "canAccessSettings",
  drop column if exists "canAccessAudit",
  drop column if exists "canAccessLawyers",
  drop column if exists "canAccessDocuments",
  drop column if exists "canAccessDocTemplates",
  drop column if exists "canAccessDocGeneration",
  drop column if exists "canAccessLeads",
  drop column if exists "canAccessProdEnv",
  drop column if exists "canAccessTestEnv";

commit;
