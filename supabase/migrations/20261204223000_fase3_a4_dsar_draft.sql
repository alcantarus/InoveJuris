-- FORWARD — Passo 9.4: LGPD por tenant. 01/12/2026
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- Cria lgpd_consents + RPCs app_export_my_data, app_my_access_report, app_delete_my_data.
-- Regras: por organization_id+environment, purpose+version, auditoria, RLS AS RESTRICTIVE.
-- app_delete_my_data anonimiza dados pessoais; nao apaga dados com retencao legal.
-- Nao remove P0. service_role bypassa RLS; RPCs validam explicitamente.

begin;

create table if not exists public.lgpd_consents (
  id uuid primary key default gen_random_uuid(),
  user_id bigint not null references public.users(id),
  organization_id uuid not null references public.organizations(id),
  environment text not null default 'production' check (environment in ('production','test')),
  purpose text not null check (length(btrim(purpose)) > 0),
  version text not null check (length(btrim(version)) > 0),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint lgpd_consents_revoked_chk check (revoked_at is null or revoked_at >= granted_at)
);

create unique index if not exists uq_lgpd_consents_active
  on public.lgpd_consents (user_id, organization_id, environment, purpose, version)
  where revoked_at is null;

create index if not exists idx_lgpd_consents_user_org_env
  on public.lgpd_consents (user_id, organization_id, environment, granted_at desc);

alter table public.lgpd_consents enable row level security;

-- Leitura restritiva: proprio usuario no tenant, ou admin/superadmin da org.
drop policy if exists "lgpd_consents select tenant" on public.lgpd_consents;
create policy "lgpd_consents select tenant"
  on public.lgpd_consents
  as restrictive
  for select
  to authenticated
  using (
    public._rls_is_superadmin()
    or user_id = public._rls_user_id()
    or exists (
      select 1 from public.user_organizations uo
       where uo.user_id = public._rls_user_id()
         and uo.organization_id = lgpd_consents.organization_id
         and uo.is_active
         and uo.role_key = 'admin'
    )
  );

drop policy if exists "lgpd_consents insert none" on public.lgpd_consents;
create policy "lgpd_consents insert none"
  on public.lgpd_consents
  as restrictive
  for insert
  to authenticated
  with check (false);

drop policy if exists "lgpd_consents update none" on public.lgpd_consents;
create policy "lgpd_consents update none"
  on public.lgpd_consents
  as restrictive
  for update
  to authenticated
  using (false)
  with check (false);

drop policy if exists "lgpd_consents delete none" on public.lgpd_consents;
create policy "lgpd_consents delete none"
  on public.lgpd_consents
  as restrictive
  for delete
  to authenticated
  using (false);

-- Registra consentimento do proprio usuario no tenant/env da sessao
create or replace function public.app_lgpd_register_consent(
  p_session_id uuid,
  p_purpose text,
  p_version text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid bigint; v_org uuid; v_env text;
  v_purpose text := btrim(coalesce(p_purpose,''));
  v_version text := btrim(coalesce(p_version,''));
  v_id uuid;
begin
  select s.user_id, s.organization_id, s.environment
    into v_uid, v_org, v_env
    from public.user_sessions s
   where s.id = p_session_id and s.logout_at is null;
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;
  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Sessão sem organização.');
  end if;
  if v_purpose = '' or v_version = '' then
    return jsonb_build_object('success', false, 'error', 'purpose e version são obrigatórios.');
  end if;

  insert into public.lgpd_consents (user_id, organization_id, environment, purpose, version, granted_at)
  values (v_uid, v_org, coalesce(v_env,'production'), v_purpose, v_version, now())
  on conflict (user_id, organization_id, environment, purpose, version) where revoked_at is null
  do update set granted_at = excluded.granted_at
  returning id into v_id;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, organization_id, new_data, performed_at)
  values (
    'lgpd_consents', v_id::text, 'lgpd_consent_granted', v_uid,
    coalesce(v_env,'production'), v_org,
    jsonb_build_object('purpose', v_purpose, 'version', v_version),
    now()
  );

  return jsonb_build_object('success', true, 'id', v_id);
end;
$$;

-- Exporta dados do proprio usuario no tenant/env da sessao
create or replace function public.app_export_my_data(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid bigint; v_org uuid; v_env text;
  v_user jsonb; v_consents jsonb; v_memberships jsonb; v_sessions jsonb;
begin
  select s.user_id, s.organization_id, s.environment
    into v_uid, v_org, v_env
    from public.user_sessions s
   where s.id = p_session_id and s.logout_at is null;
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  select to_jsonb(u) - 'password_hash' - 'reset_token' - 'reset_token_expires_at'
    into v_user
    from public.users u where u.id = v_uid;

  select coalesce(jsonb_agg(to_jsonb(c) order by c.granted_at desc), '[]'::jsonb)
    into v_consents
    from public.lgpd_consents c
   where c.user_id = v_uid and c.organization_id = v_org and c.environment = coalesce(v_env,'production');

  select coalesce(jsonb_agg(to_jsonb(uo) order by uo.created_at desc), '[]'::jsonb)
    into v_memberships
    from public.user_organizations uo
   where uo.user_id = v_uid and uo.organization_id = v_org;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'login_at', s.login_at, 'logout_at', s.logout_at,
           'ip_address', s.ip_address, 'user_agent', s.user_agent, 'environment', s.environment
         ) order by s.login_at desc), '[]'::jsonb)
    into v_sessions
    from public.user_sessions s
   where s.user_id = v_uid and s.organization_id = v_org and s.environment = coalesce(v_env,'production');

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, organization_id, new_data, performed_at)
  values (
    'users', v_uid::text, 'lgpd_export_requested', v_uid,
    coalesce(v_env,'production'), v_org,
    jsonb_build_object('scope', 'self'), now()
  );

  return jsonb_build_object(
    'success', true,
    'user', v_user,
    'consents', v_consents,
    'memberships', v_memberships,
    'sessions', v_sessions,
    'organization_id', v_org,
    'environment', coalesce(v_env,'production')
  );
end;
$$;

-- Relatorio de acesso do proprio usuario
create or replace function public.app_my_access_report(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid bigint; v_org uuid; v_env text;
  v_audit jsonb; v_sessions jsonb;
begin
  select s.user_id, s.organization_id, s.environment
    into v_uid, v_org, v_env
    from public.user_sessions s
   where s.id = p_session_id and s.logout_at is null;
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'performed_at', a.performed_at, 'action', a.action, 'table_name', a.table_name,
           'record_id', a.record_id, 'organization_id', a.organization_id, 'environment', a.environment
         ) order by a.performed_at desc), '[]'::jsonb)
    into v_audit
    from (
      select * from public.audit_logs a
       where a.performed_by = v_uid
         and (a.organization_id = v_org or a.organization_id is null)
       order by a.performed_at desc nulls last
       limit 200
    ) a;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id, 'login_at', s.login_at, 'logout_at', s.logout_at,
           'ip_address', s.ip_address, 'user_agent', s.user_agent
         ) order by s.login_at desc), '[]'::jsonb)
    into v_sessions
    from (
      select * from public.user_sessions s
       where s.user_id = v_uid and s.organization_id = v_org
       order by s.login_at desc nulls last
       limit 100
    ) s;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, organization_id, new_data, performed_at)
  values (
    'users', v_uid::text, 'lgpd_access_report_requested', v_uid,
    coalesce(v_env,'production'), v_org,
    jsonb_build_object('scope', 'self'), now()
  );

  return jsonb_build_object(
    'success', true,
    'organization_id', v_org,
    'environment', coalesce(v_env,'production'),
    'sessions', v_sessions,
    'audit', v_audit
  );
end;
$$;

-- Anonimiza dados pessoais do proprio usuario. Nao apaga dados com retencao legal.
create or replace function public.app_delete_my_data(p_session_id uuid, p_reason text default 'LGPD')
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid bigint; v_org uuid; v_env text;
  v_reason text := btrim(coalesce(p_reason,'LGPD'));
  v_email text;
  v_set text := '';
  v_col text;
  v_cols text[] := array['name','email','phone','avatar_url','cpf','rg','address','city','state','zip_code','birth_date','notes','photo_url','document','mobile'];
begin
  select s.user_id, s.organization_id, s.environment
    into v_uid, v_org, v_env
    from public.user_sessions s
   where s.id = p_session_id and s.logout_at is null;
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_email := 'anon+' || v_uid::text || '@anonymized.local';

  -- Anonimiza PII no cadastro do usuario apenas nas colunas existentes.
  -- Mantem ID/referencias para retencao legal/auditoria.
  foreach v_col in array v_cols loop
    if exists (
      select 1 from information_schema.columns
       where table_schema='public' and table_name='users' and column_name=v_col
    ) then
      if v_col = 'name' then
        v_set := v_set || format('%I = %L, ', v_col, 'Usuário anonimizado');
      elsif v_col = 'email' then
        v_set := v_set || format('%I = %L, ', v_col, v_email);
      else
        v_set := v_set || format('%I = NULL, ', v_col);
      end if;
    end if;
  end loop;

  if length(v_set) > 0 then
    v_set := left(v_set, length(v_set)-2);
    execute format('update public.users set %s where id = $1', v_set) using v_uid;
  end if;

  -- Revoga sessoes ativas
  update public.user_sessions
     set logout_at = coalesce(logout_at, now())
   where user_id = v_uid and logout_at is null;

  -- Revoga consentimentos ativos
  update public.lgpd_consents
     set revoked_at = coalesce(revoked_at, now())
   where user_id = v_uid and revoked_at is null;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, organization_id, new_data, performed_at)
  values (
    'users', v_uid::text, 'lgpd_delete_anonymized', v_uid,
    coalesce(v_env,'production'), v_org,
    jsonb_build_object('reason', v_reason, 'anonymized', true, 'legal_retention_preserved', true),
    now()
  );

  return jsonb_build_object('success', true, 'anonymized', true, 'legal_retention_preserved', true);
end;
$$;

revoke all on table public.lgpd_consents from public, anon;
grant select on table public.lgpd_consents to authenticated;

revoke all on function public.app_lgpd_register_consent(uuid, text, text) from public, anon;
revoke all on function public.app_export_my_data(uuid) from public, anon;
revoke all on function public.app_my_access_report(uuid) from public, anon;
revoke all on function public.app_delete_my_data(uuid, text) from public, anon;

grant execute on function public.app_lgpd_register_consent(uuid, text, text) to authenticated;
grant execute on function public.app_export_my_data(uuid) to authenticated;
grant execute on function public.app_my_access_report(uuid) to authenticated;
grant execute on function public.app_delete_my_data(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;