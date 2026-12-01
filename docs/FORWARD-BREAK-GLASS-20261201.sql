-- FORWARD — Passo 9.3: Break-glass por tenant. 01/12/2026
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
-- Regra: superadmin + motivo obrigatorio + expiracao 15-30 min + auditoria + RLS AS RESTRICTIVE.
-- Nao remove P0. service_role bypassa RLS; RPCs validam explicitamente.

begin;

create table if not exists public.break_glass_audits (
  id uuid primary key default gen_random_uuid(),
  admin_user_id bigint not null references public.users(id),
  organization_id uuid not null references public.organizations(id),
  environment text not null default 'production' check (environment in ('production','test')),
  reason text not null check (length(btrim(reason)) > 0),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint break_glass_audits_window_chk check (
    expires_at > started_at
    and expires_at <= started_at + interval '30 minutes'
    and expires_at >= started_at + interval '15 minutes'
  ),
  constraint break_glass_audits_ended_chk check (ended_at is null or ended_at >= started_at)
);

create index if not exists idx_break_glass_audits_org_env_started
  on public.break_glass_audits (organization_id, environment, started_at desc);
create index if not exists idx_break_glass_audits_admin_started
  on public.break_glass_audits (admin_user_id, started_at desc);

alter table public.break_glass_audits enable row level security;

-- Leitura restritiva: superadmin ou admin ativo da org pode ver auditoria da org.
drop policy if exists "break_glass select tenant" on public.break_glass_audits;
create policy "break_glass select tenant"
  on public.break_glass_audits
  as restrictive
  for select
  to authenticated
  using (
    public._rls_is_superadmin()
    or exists (
      select 1 from public.user_organizations uo
       where uo.user_id = public._rls_user_id()
         and uo.organization_id = break_glass_audits.organization_id
         and uo.is_active
         and uo.role_key = 'admin'
    )
  );

-- Escrita direta bloqueada para authenticated; usar RPCs SECURITY DEFINER.
drop policy if exists "break_glass insert none" on public.break_glass_audits;
create policy "break_glass insert none"
  on public.break_glass_audits
  as restrictive
  for insert
  to authenticated
  with check (false);

drop policy if exists "break_glass update none" on public.break_glass_audits;
create policy "break_glass update none"
  on public.break_glass_audits
  as restrictive
  for update
  to authenticated
  using (false)
  with check (false);

drop policy if exists "break_glass delete none" on public.break_glass_audits;
create policy "break_glass delete none"
  on public.break_glass_audits
  as restrictive
  for delete
  to authenticated
  using (false);

create or replace function public.app_break_glass_open(
  p_session_id uuid,
  p_organization_id uuid,
  p_reason text,
  p_minutes integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid bigint;
  v_env text;
  v_is_superadmin boolean;
  v_reason text := btrim(coalesce(p_reason,''));
  v_started timestamptz := now();
  v_expires timestamptz;
  v_id uuid;
begin
  select s.user_id, s.environment into v_uid, v_env
    from public.user_sessions s
   where s.id = p_session_id and s.logout_at is null;
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  select coalesce(u.is_superadmin,false) into v_is_superadmin
    from public.users u where u.id = v_uid;
  if not v_is_superadmin then
    return jsonb_build_object('success', false, 'error', 'Apenas superadmin pode abrir break-glass.');
  end if;

  if p_organization_id is null or not exists (select 1 from public.organizations o where o.id = p_organization_id) then
    return jsonb_build_object('success', false, 'error', 'Organização inválida.');
  end if;

  if v_reason = '' then
    return jsonb_build_object('success', false, 'error', 'Motivo obrigatório.');
  end if;

  if p_minutes < 15 or p_minutes > 30 then
    return jsonb_build_object('success', false, 'error', 'Expiração deve ser entre 15 e 30 minutos.');
  end if;

  v_expires := v_started + make_interval(mins => p_minutes);

  insert into public.break_glass_audits
    (admin_user_id, organization_id, environment, reason, started_at, expires_at)
  values
    (v_uid, p_organization_id, coalesce(v_env,'production'), v_reason, v_started, v_expires)
  returning id into v_id;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, organization_id, new_data, performed_at)
  values (
    'break_glass_audits', v_id::text, 'break_glass_opened', v_uid,
    coalesce(v_env,'production'), p_organization_id,
    jsonb_build_object('reason', v_reason, 'started_at', v_started, 'expires_at', v_expires),
    now()
  );

  return jsonb_build_object('success', true, 'id', v_id, 'expires_at', v_expires);
end;
$$;

create or replace function public.app_break_glass_close(
  p_session_id uuid,
  p_audit_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid bigint;
  v_env text;
  v_is_superadmin boolean;
  v_row public.break_glass_audits%rowtype;
begin
  select s.user_id, s.environment into v_uid, v_env
    from public.user_sessions s
   where s.id = p_session_id and s.logout_at is null;
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  select coalesce(u.is_superadmin,false) into v_is_superadmin
    from public.users u where u.id = v_uid;
  if not v_is_superadmin then
    return jsonb_build_object('success', false, 'error', 'Apenas superadmin pode encerrar break-glass.');
  end if;

  select * into v_row from public.break_glass_audits where id = p_audit_id;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Registro não encontrado.');
  end if;
  if v_row.ended_at is not null then
    return jsonb_build_object('success', true, 'id', v_row.id, 'ended_at', v_row.ended_at, 'already_closed', true);
  end if;

  update public.break_glass_audits
     set ended_at = now()
   where id = p_audit_id
   returning * into v_row;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, organization_id, new_data, performed_at)
  values (
    'break_glass_audits', v_row.id::text, 'break_glass_closed', v_uid,
    coalesce(v_env, v_row.environment), v_row.organization_id,
    jsonb_build_object('ended_at', v_row.ended_at, 'expires_at', v_row.expires_at),
    now()
  );

  return jsonb_build_object('success', true, 'id', v_row.id, 'ended_at', v_row.ended_at);
end;
$$;

revoke all on table public.break_glass_audits from public, anon;
grant select on table public.break_glass_audits to authenticated;

revoke all on function public.app_break_glass_open(uuid, uuid, text, integer) from public, anon;
grant execute on function public.app_break_glass_open(uuid, uuid, text, integer) to authenticated;

revoke all on function public.app_break_glass_close(uuid, uuid) from public, anon;
grant execute on function public.app_break_glass_close(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;