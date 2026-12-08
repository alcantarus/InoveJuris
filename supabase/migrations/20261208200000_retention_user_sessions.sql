-- ============================================================================
-- Retenção de user_sessions (08/12/2026)
--
-- Terceiro alvo da Central de Retenção. Diferente dos logs, user_sessions é
-- dado OPERACIONAL: a linha mantém o usuário autenticado. Regra de segurança:
--   * NUNCA apaga sessão que ainda autentica (logout nulo, heartbeat < 20 min
--     e login < 12 h);
--   * só apaga o que já está encerrado/expirado E mais antigo que a retenção;
--   * escopo por empresa/ambiente igual aos outros alvos;
--   * o expurgo é registrado em access_events (retention_purged).
--
-- Idempotente. Depende de 20261208130000_access_center_v2.sql e
-- 20261208160000_retention_center.sql.
-- ============================================================================

create or replace function public.app_retention_preview(
  p_session_id uuid,
  p_target text,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_days int default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_is_super boolean;
  v_scope uuid[];
  v_org uuid;
  v_env text;
  v_total bigint := 0;
  v_oldest timestamptz;
  v_newest timestamptz;
  v_dataset_total bigint := 0;
  v_dataset_oldest timestamptz;
  v_dataset_newest timestamptz;
  v_cutoff timestamptz;
  v_from timestamptz := p_from;
  v_to timestamptz := least(coalesce(p_to, now()), now());
  v_days int := greatest(coalesce(p_days, 365), case when p_target = 'sessions' then 30 else 90 end);
begin
  v_payload := public._access_require_reader(p_session_id);
  v_is_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_scope := public._access_org_scope((v_payload->>'id')::bigint, v_is_super);

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id;

  if p_target = 'audit' then
    if v_from is null then
      v_from := '-infinity'::timestamptz;
    end if;

    select count(*), min(performed_at), max(performed_at)
      into v_total, v_oldest, v_newest
      from public.audit_logs
     where performed_at >= v_from
       and performed_at <= v_to
       and (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

    select count(*), min(performed_at), max(performed_at)
      into v_dataset_total, v_dataset_oldest, v_dataset_newest
      from public.audit_logs
     where (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

  elsif p_target = 'access' then
    v_cutoff := now() - make_interval(days => v_days);

    select count(*), min(occurred_at), max(occurred_at)
      into v_total, v_oldest, v_newest
      from public.access_events
     where occurred_at < v_cutoff
       and (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

    select count(*), min(occurred_at), max(occurred_at)
      into v_dataset_total, v_dataset_oldest, v_dataset_newest
      from public.access_events
     where (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);

  elsif p_target = 'sessions' then
    v_cutoff := now() - make_interval(days => v_days);

    select count(*), min(last_seen_at), max(last_seen_at)
      into v_total, v_oldest, v_newest
      from public.user_sessions us
     where us.last_seen_at < v_cutoff
       and (us.logout_at is not null
            or us.last_seen_at < now() - interval '20 minutes'
            or us.login_at < now() - interval '12 hours')
       and (v_is_super or us.organization_id = any(v_scope))
       and (v_is_super or us.environment = v_env);

    select count(*), min(last_seen_at), max(last_seen_at)
      into v_dataset_total, v_dataset_oldest, v_dataset_newest
      from public.user_sessions us
     where (v_is_super or us.organization_id = any(v_scope))
       and (v_is_super or us.environment = v_env);

  else
    raise exception 'Alvo inválido';
  end if;

  return jsonb_build_object(
    'target', p_target,
    'total', v_total,
    'oldest', v_oldest,
    'newest', v_newest,
    'dataset_total', v_dataset_total,
    'dataset_oldest', v_dataset_oldest,
    'dataset_newest', v_dataset_newest,
    'from', v_from,
    'to', v_to,
    'cutoff', v_cutoff,
    'days', case when p_target in ('access', 'sessions') then v_days else null end,
    'all_organizations', v_is_super,
    'environment', case when v_is_super then null else v_env end,
    'can_purge', v_is_super or coalesce(public.user_can_for((v_payload->>'id')::bigint, v_org, 'audit.delete'), false)
  );
end;
$$;

create or replace function public.app_retention_purge(
  p_session_id uuid,
  p_target text,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_days int default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_is_super boolean;
  v_scope uuid[];
  v_org uuid;
  v_env text;
  v_deleted int := 0;
  v_cutoff timestamptz;
  v_from timestamptz := p_from;
  v_to timestamptz := least(coalesce(p_to, now()), now());
  v_days int := greatest(coalesce(p_days, 365), case when p_target = 'sessions' then 30 else 90 end);
  v_actor public.users%rowtype;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    raise exception 'Acesso negado';
  end if;

  v_is_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_scope := public._access_org_scope((v_payload->>'id')::bigint, v_is_super);

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id;

  if not v_is_super
     and not coalesce(public.user_can_for((v_payload->>'id')::bigint, v_org, 'audit.delete'), false) then
    raise exception 'Acesso negado';
  end if;

  if p_target = 'audit' then
    if p_from is null then
      v_from := '-infinity'::timestamptz;
    end if;
    if v_from > v_to then
      raise exception 'Período inválido';
    end if;

    delete from public.audit_logs
     where performed_at >= v_from
       and performed_at <= v_to
       and (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);
    get diagnostics v_deleted = row_count;

  elsif p_target = 'access' then
    v_cutoff := now() - make_interval(days => v_days);

    perform set_config('inove.access_prune', 'on', true);

    delete from public.access_events
     where occurred_at < v_cutoff
       and (v_is_super or organization_id = any(v_scope))
       and (v_is_super or environment = v_env);
    get diagnostics v_deleted = row_count;

    perform set_config('inove.access_prune', 'off', true);

  elsif p_target = 'sessions' then
    v_cutoff := now() - make_interval(days => v_days);

    delete from public.user_sessions us
     where us.last_seen_at < v_cutoff
       and (us.logout_at is not null
            or us.last_seen_at < now() - interval '20 minutes'
            or us.login_at < now() - interval '12 hours')
       and (v_is_super or us.organization_id = any(v_scope))
       and (v_is_super or us.environment = v_env);
    get diagnostics v_deleted = row_count;

  else
    raise exception 'Alvo inválido';
  end if;

  select * into v_actor from public.users where id = (v_payload->>'id')::bigint;

  insert into public.access_events (
    event_type, outcome, severity, user_id, user_name, user_email,
    organization_id, environment, metadata
  ) values (
    'retention_purged', 'success', 'warning',
    v_actor.id, v_actor.name, v_actor.email,
    v_org, v_env,
    jsonb_build_object(
      'target', p_target,
      'deleted', v_deleted,
      'from', v_from,
      'to', v_to,
      'cutoff', v_cutoff,
      'days', case when p_target in ('access', 'sessions') then v_days else null end,
      'executed_by', v_actor.email
    )
  );

  return jsonb_build_object(
    'success', true,
    'target', p_target,
    'deleted', v_deleted,
    'from', v_from,
    'to', v_to,
    'cutoff', v_cutoff
  );
end;
$$;

notify pgrst, 'reload schema';
