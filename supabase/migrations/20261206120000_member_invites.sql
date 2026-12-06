-- ============================================================================
-- Convites de membros persistidos no banco (06/12/2026)
--
-- Substitui a fila local (localStorage) da aba Organização > Convites por uma
-- tabela real `member_invites`, com link de aceite público /convite/<token>.
--
-- Regras:
--  * A tabela não é acessível direto pelo navegador (RLS sem policies); todo
--    acesso passa pelas RPCs SECURITY DEFINER app_* abaixo ou pelo servidor
--    com service_role.
--  * Criar/reenviar/revogar/excluir exige administrador da organização (ou
--    superadministrador); listar aceita também quem tem users.read.
--  * O aceite é feito pelo próprio convidado, logado, com o e-mail do convite.
--  * Token de uso único, validade de 7 dias (renovada no reenvio), revogável.
-- ============================================================================

create table if not exists public.member_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  environment text not null check (environment in ('production', 'test')),
  email text not null,
  profile_name text,
  role_key text not null check (role_key in ('admin', 'lawyer', 'assistant', 'viewer')),
  phone text,
  token text not null unique,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by bigint references public.users(id) on delete set null,
  accepted_by bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  last_sent_at timestamptz,
  last_sent_channel text
);

create index if not exists member_invites_org_status_idx
  on public.member_invites (organization_id, status);

-- Um único convite pendente por e-mail/organização.
create unique index if not exists member_invites_pending_unique
  on public.member_invites (organization_id, lower(email))
  where status = 'pending';

alter table public.member_invites enable row level security;
-- Sem policies: anon/authenticated não leem nem gravam direto.
revoke all on table public.member_invites from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Criação
-- ---------------------------------------------------------------------------
create or replace function public.app_create_member_invite(
  p_session_id uuid,
  p_email text,
  p_role_key text,
  p_profile_name text,
  p_organization_id uuid,
  p_token text,
  p_phone text default null,
  p_expires_days int default 7
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_org uuid := p_organization_id;
  v_env text;
  v_org_name text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_role text := lower(btrim(coalesce(p_role_key, '')));
  v_profile text := btrim(coalesce(p_profile_name, ''));
  v_token text := btrim(coalesce(p_token, ''));
  v_id uuid;
  v_existing uuid;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if p_organization_id is not null then
    v_org := p_organization_id;
  end if;

  if v_org is null or v_role not in ('admin', 'lawyer', 'assistant', 'viewer') then
    return jsonb_build_object('success', false, 'error', 'Organização ou cargo inválido.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_org
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  if v_email = '' or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then
    return jsonb_build_object('success', false, 'error', 'E-mail inválido.');
  end if;

  if v_token = '' or length(v_token) < 32 then
    return jsonb_build_object('success', false, 'error', 'Token inválido.');
  end if;

  select name into v_org_name from public.organizations where id = v_org;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Organização não encontrada.');
  end if;

  select id into v_existing
    from public.member_invites
   where organization_id = v_org and lower(email) = v_email and status = 'pending'
   limit 1;

  if v_existing is not null then
    return jsonb_build_object(
      'success', false,
      'error', 'Já existe um convite pendente para este e-mail nesta organização.',
      'invite_id', v_existing
    );
  end if;

  insert into public.member_invites (
    organization_id, environment, email, profile_name, role_key, phone,
    token, status, invited_by, expires_at
  )
  values (
    v_org, v_env, v_email, v_profile, v_role, nullif(btrim(coalesce(p_phone, '')), ''),
    v_token, 'pending', v_caller,
    now() + make_interval(days => greatest(1, least(30, coalesce(p_expires_days, 7))))
  )
  returning id into v_id;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    new_data, performed_at, organization_id
  )
  values (
    'member_invites', v_id::text, 'invite_created', v_caller, v_env,
    jsonb_build_object(
      'organization_id', v_org, 'email', v_email,
      'role_key', v_role, 'profile_name', v_profile
    ),
    now(), v_org
  );

  return jsonb_build_object(
    'success', true,
    'invite_id', v_id,
    'token', v_token,
    'organization_name', v_org_name,
    'environment', v_env
  );
end;
$function$;

revoke all on function public.app_create_member_invite(uuid, text, text, text, uuid, text, text, int) from public;
grant execute on function public.app_create_member_invite(uuid, text, text, text, uuid, text, text, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Listagem (admin da organização, superadmin ou users.read)
-- ---------------------------------------------------------------------------
create or replace function public.app_list_member_invites(
  p_session_id uuid,
  p_organization_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_org uuid := p_organization_id;
  v_can_read boolean := false;
  v_rows jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  if v_org is null then
    select organization_id into v_org
      from public.user_sessions
     where id = p_session_id and logout_at is null;
  end if;

  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Organização não informada.');
  end if;

  v_can_read := v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_org
         and is_active and role_key = 'admin'
    )
    or coalesce(public.user_can_for(v_caller, v_org, 'users.read'), false);

  if not v_can_read then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select coalesce(jsonb_agg(row_to_json(t) order by t.created_at desc), '[]'::jsonb)
    into v_rows
    from (
      select
        i.id,
        i.email,
        i.profile_name,
        i.role_key,
        i.phone,
        i.token,
        i.status,
        case
          when i.status = 'pending' and i.expires_at < now() then 'expired'
          else i.status
        end as effective_status,
        i.organization_id,
        o.name as organization_name,
        i.environment,
        i.created_at,
        i.expires_at,
        i.accepted_at,
        i.revoked_at,
        i.last_sent_at,
        i.last_sent_channel,
        u.id as user_id,
        u.name as user_name
      from public.member_invites i
      join public.organizations o on o.id = i.organization_id
      left join public.users u on lower(u.email) = lower(i.email)
     where i.organization_id = v_org
    ) t;

  return jsonb_build_object('success', true, 'invites', v_rows);
end;
$function$;

revoke all on function public.app_list_member_invites(uuid, uuid) from public;
grant execute on function public.app_list_member_invites(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reenvio (renova token e validade)
-- ---------------------------------------------------------------------------
create or replace function public.app_resend_member_invite(
  p_session_id uuid,
  p_invite_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_inv public.member_invites%rowtype;
  v_token text := btrim(coalesce(p_token, ''));
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;
  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select * into v_inv from public.member_invites where id = p_invite_id;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Convite não encontrado.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_inv.organization_id
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  if v_inv.status = 'accepted' then
    return jsonb_build_object('success', false, 'error', 'Convite já aceito.');
  end if;

  if v_token = '' or length(v_token) < 32 then
    return jsonb_build_object('success', false, 'error', 'Token inválido.');
  end if;

  update public.member_invites
     set token = v_token,
         status = 'pending',
         expires_at = now() + interval '7 days',
         revoked_at = null
   where id = v_inv.id;

  return jsonb_build_object('success', true, 'invite_id', v_inv.id, 'token', v_token);
end;
$function$;

revoke all on function public.app_resend_member_invite(uuid, uuid, text) from public;
grant execute on function public.app_resend_member_invite(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Revogar / excluir
-- ---------------------------------------------------------------------------
create or replace function public.app_revoke_member_invite(
  p_session_id uuid,
  p_invite_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_inv public.member_invites%rowtype;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;
  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select * into v_inv from public.member_invites where id = p_invite_id;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Convite não encontrado.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_inv.organization_id
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  update public.member_invites
     set status = 'revoked', revoked_at = now()
   where id = v_inv.id;

  return jsonb_build_object('success', true);
end;
$function$;

revoke all on function public.app_revoke_member_invite(uuid, uuid) from public;
grant execute on function public.app_revoke_member_invite(uuid, uuid) to authenticated;

create or replace function public.app_delete_member_invite(
  p_session_id uuid,
  p_invite_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_inv public.member_invites%rowtype;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;
  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select * into v_inv from public.member_invites where id = p_invite_id;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Convite não encontrado.');
  end if;

  if not (
    v_super
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_inv.organization_id
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  delete from public.member_invites where id = v_inv.id;

  return jsonb_build_object('success', true);
end;
$function$;

revoke all on function public.app_delete_member_invite(uuid, uuid) from public;
grant execute on function public.app_delete_member_invite(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Prévia pública do convite (somente com o token do link, sem sessão)
-- ---------------------------------------------------------------------------
create or replace function public.app_preview_member_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_inv public.member_invites%rowtype;
  v_org_name text;
  v_status text;
  v_masked text;
begin
  select * into v_inv
    from public.member_invites
   where token = btrim(coalesce(p_token, ''))
   limit 1;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Convite não encontrado.');
  end if;

  v_status := case
    when v_inv.status = 'pending' and v_inv.expires_at < now() then 'expired'
    else v_inv.status
  end;

  select name into v_org_name from public.organizations where id = v_inv.organization_id;

  -- E-mail mascarado: d****@dominio.com
  v_masked := left(v_inv.email, 1) || '****' ||
    substring(v_inv.email from position('@' in v_inv.email));

  return jsonb_build_object(
    'success', true,
    'invite', jsonb_build_object(
      'email_masked', v_masked,
      'profile_name', v_inv.profile_name,
      'role_key', v_inv.role_key,
      'organization_name', coalesce(v_org_name, 'Organização'),
      'environment', v_inv.environment,
      'status', v_status,
      'expires_at', v_inv.expires_at
    )
  );
end;
$function$;

revoke all on function public.app_preview_member_invite(text) from public;
grant execute on function public.app_preview_member_invite(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Aceite pelo convidado (logado, com o e-mail do convite)
-- ---------------------------------------------------------------------------
create or replace function public.app_accept_member_invite(
  p_session_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_caller bigint;
  v_email text;
  v_inv public.member_invites%rowtype;
  v_role_id bigint;
  v_existe boolean;
  v_org_name text;
  v_fallback_profile text;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  select lower(email) into v_email from public.users where id = v_caller;
  if v_email is null then
    return jsonb_build_object('success', false, 'error', 'Usuário não encontrado.');
  end if;

  select * into v_inv
    from public.member_invites
   where token = btrim(coalesce(p_token, ''))
   limit 1;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Convite não encontrado.');
  end if;
  if v_inv.status = 'accepted' then
    return jsonb_build_object('success', false, 'error', 'Este convite já foi aceito.');
  end if;
  if v_inv.status = 'revoked' then
    return jsonb_build_object('success', false, 'error', 'Este convite foi revogado.');
  end if;
  if v_inv.expires_at < now() then
    return jsonb_build_object('success', false, 'error', 'Este convite expirou. Peça um novo ao administrador.');
  end if;
  if lower(v_inv.email) <> v_email then
    return jsonb_build_object('success', false, 'error', 'Este convite pertence a outro e-mail.');
  end if;

  v_fallback_profile := case v_inv.role_key
    when 'admin' then 'Administrador'
    when 'lawyer' then 'Advogado'
    when 'assistant' then 'Estagiário'
    when 'viewer' then 'Estagiário'
  end;

  select id into v_role_id
    from public.roles
   where environment = v_inv.environment
     and (
       lower(name) = lower(coalesce(v_inv.profile_name, ''))
       or lower(name) = lower(v_fallback_profile)
     )
   order by
     case when organization_id = v_inv.organization_id then 0 else 1 end,
     case when lower(name) = lower(coalesce(v_inv.profile_name, '')) then 0 else 1 end
   limit 1;

  if v_role_id is null then
    return jsonb_build_object('success', false, 'error', 'Perfil não encontrado para o ambiente. Contate o administrador.');
  end if;

  select exists(
    select 1 from public.user_organizations
     where user_id = v_caller and organization_id = v_inv.organization_id
  ) into v_existe;

  if v_existe then
    update public.user_organizations
       set is_active = true,
           role_key = v_inv.role_key,
           role_id = v_role_id,
           invited_by = coalesce(v_inv.invited_by, invited_by)
     where user_id = v_caller and organization_id = v_inv.organization_id
       and is_active = false;

    if not found then
      -- Já é membro ativo: só conclui o convite.
      update public.member_invites
         set status = 'accepted', accepted_at = now(), accepted_by = v_caller
       where id = v_inv.id;

      select name into v_org_name from public.organizations where id = v_inv.organization_id;
      return jsonb_build_object(
        'success', true, 'already_member', true,
        'organization_id', v_inv.organization_id,
        'organization_name', coalesce(v_org_name, 'Organização')
      );
    end if;
  else
    insert into public.user_organizations (user_id, organization_id, role_id, role_key, is_active, invited_by)
    values (v_caller, v_inv.organization_id, v_role_id, v_inv.role_key, true, v_inv.invited_by);
  end if;

  update public.member_invites
     set status = 'accepted', accepted_at = now(), accepted_by = v_caller
   where id = v_inv.id;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    new_data, performed_at, organization_id
  )
  values (
    'member_invites', v_inv.id::text, 'invite_accepted', v_caller, v_inv.environment,
    jsonb_build_object(
      'organization_id', v_inv.organization_id,
      'email', v_inv.email,
      'role_key', v_inv.role_key,
      'profile_name', v_inv.profile_name
    ),
    now(), v_inv.organization_id
  );

  select name into v_org_name from public.organizations where id = v_inv.organization_id;

  return jsonb_build_object(
    'success', true,
    'organization_id', v_inv.organization_id,
    'organization_name', coalesce(v_org_name, 'Organização'),
    'role_key', v_inv.role_key,
    'profile_name', v_inv.profile_name
  );
end;
$function$;

revoke all on function public.app_accept_member_invite(uuid, text) from public;
grant execute on function public.app_accept_member_invite(uuid, text) to authenticated, service_role;

-- O Supabase concede EXECUTE a anon por default privileges: remove das RPCs
-- internas. Somente a prévia pública pode rodar sem sessão.
revoke execute on function public.app_create_member_invite(uuid, text, text, text, uuid, text, text, int) from anon;
revoke execute on function public.app_list_member_invites(uuid, uuid) from anon;
revoke execute on function public.app_resend_member_invite(uuid, uuid, text) from anon;
revoke execute on function public.app_revoke_member_invite(uuid, uuid) from anon;
revoke execute on function public.app_delete_member_invite(uuid, uuid) from anon;
revoke execute on function public.app_accept_member_invite(uuid, text) from anon;
