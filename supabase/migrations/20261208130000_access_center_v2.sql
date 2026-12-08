-- ============================================================================
-- Central de Acessos v2  (08/12/2026)
--
-- Objetivo: trilha de auditoria de ACESSOS imutavel e a prova de adulteracao,
-- multiambiente (production/test) e multiempresa, sem depender do frontend.
--
-- Como funciona:
--   * public.access_events e append-only e encadeada por hash (sha256):
--     cada evento guarda prev_hash + event_hash. Alterar/apagar um evento
--     quebra a cadeia e app_verify_access_chain() aponta o ponto exato.
--   * Triggers em user_sessions, login_attempts, trusted_devices e audit_logs
--     geram os eventos direto no banco. Qualquer caminho de codigo (atual ou
--     futuro) que crie/encerre sessao ou tente login e registrado.
--   * Localizacao/browser vem dos headers da requisicao (PostgREST expoe
--     request.headers): x-vercel-ip-city/region/country e user-agent.
--   * app_get_access_center() le tudo com audit.read, com escopo por empresa
--     (superadmin ve todas) e filtro de ambiente OPCIONAL - e o que permite
--     ver acessos de homologacao e producao na mesma tela.
--
-- Idempotente: pode ser aplicada em producao e em homologacao.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0) Compatibilidade entre bases + criptografia
-- ----------------------------------------------------------------------------
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Colunas usadas pelo módulo, garantidas nas duas bases (no-op se já existem).
alter table if exists public.user_sessions
  add column if not exists organization_id uuid,
  add column if not exists location text;
alter table if exists public.login_attempts
  add column if not exists environment text;
alter table if exists public.trusted_devices
  add column if not exists environment text,
  add column if not exists location text;

-- ----------------------------------------------------------------------------
-- 1) Tabela append-only
-- ----------------------------------------------------------------------------
create table if not exists public.access_events (
  id                bigint generated always as identity primary key,
  occurred_at       timestamptz not null default now(),
  event_type        text not null,
  outcome           text not null default 'success',
  severity          text not null default 'info',
  user_id           bigint,
  user_name         text,
  user_email        text,
  organization_id   uuid,
  organization_name text,
  environment       text,
  session_id        uuid,
  ip_address        text,
  user_agent        text,
  location          text,
  reason            text,
  metadata          jsonb not null default '{}'::jsonb,
  prev_hash         text,
  event_hash        text
);

create index if not exists idx_access_events_occurred
  on public.access_events (occurred_at desc);
create index if not exists idx_access_events_type_time
  on public.access_events (event_type, occurred_at desc);
create index if not exists idx_access_events_user_time
  on public.access_events (user_id, occurred_at desc);
create index if not exists idx_access_events_env_time
  on public.access_events (environment, occurred_at desc);
create index if not exists idx_access_events_org_time
  on public.access_events (organization_id, occurred_at desc);
create index if not exists idx_access_events_session_type_time
  on public.access_events (session_id, event_type, occurred_at desc);

alter table public.access_events enable row level security;
-- Sem policies: anon/authenticated nao acessam a tabela direto. A leitura e
-- feita somente pelas RPCs SECURITY DEFINER abaixo.
revoke all on table public.access_events from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) Imutabilidade (UPDATE sempre bloqueado; DELETE so na rotina de retencao)
-- ----------------------------------------------------------------------------
create or replace function public._access_events_guard()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'access_events e append-only: UPDATE nao permitido';
  end if;

  if tg_op = 'DELETE'
     and coalesce(current_setting('inove.access_prune', true), '') <> 'on' then
    raise exception 'access_events: DELETE somente pela rotina de retencao';
  end if;

  return old;
end;
$$;

drop trigger if exists access_events_guard on public.access_events;
create trigger access_events_guard
  before update or delete on public.access_events
  for each row execute function public._access_events_guard();

-- ----------------------------------------------------------------------------
-- 3) Cadeia de hash
-- ----------------------------------------------------------------------------
create or replace function public._access_event_canonical(
  p_prev       text,
  p_id         bigint,
  p_occurred   timestamptz,
  p_type       text,
  p_outcome    text,
  p_user_id    bigint,
  p_session_id uuid,
  p_environment text,
  p_ip         text,
  p_user_agent text,
  p_reason     text,
  p_metadata   jsonb
)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select concat_ws('|',
    p_prev,
    p_id::text,
    to_char(p_occurred at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
    p_type,
    p_outcome,
    coalesce(p_user_id::text, ''),
    coalesce(p_session_id::text, ''),
    coalesce(p_environment, ''),
    coalesce(p_ip, ''),
    coalesce(p_user_agent, ''),
    coalesce(p_reason, ''),
    coalesce(p_metadata::text, '{}')
  );
$$;

create or replace function public._access_events_chain()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_prev text;
begin
  -- Serializa insercoes concorrentes para a cadeia nao bifurcar.
  perform pg_advisory_xact_lock(hashtext('public.access_events.chain'));

  select event_hash into v_prev
    from public.access_events
   order by id desc
   limit 1;

  new.prev_hash := coalesce(v_prev, 'genesis');
  new.event_hash := encode(
    extensions.digest(
      public._access_event_canonical(
        new.prev_hash, new.id, new.occurred_at, new.event_type, new.outcome,
        new.user_id, new.session_id, new.environment, new.ip_address,
        new.user_agent, new.reason, new.metadata
      ),
      'sha256'
    ),
    'hex'
  );

  return new;
end;
$$;

drop trigger if exists access_events_chain on public.access_events;
create trigger access_events_chain
  before insert on public.access_events
  for each row execute function public._access_events_chain();

-- ----------------------------------------------------------------------------
-- 4) Metadados da requisicao (IP/localizacao/browser) sem confiar no cliente
-- ----------------------------------------------------------------------------
create or replace function public._access_request_headers()
returns jsonb
language plpgsql
stable
as $$
declare
  v_raw text;
begin
  begin
    v_raw := current_setting('request.headers', true);
    if v_raw is null or v_raw = '' then
      return '{}'::jsonb;
    end if;
    return v_raw::jsonb;
  exception when others then
    return '{}'::jsonb;
  end;
end;
$$;

create or replace function public._access_location_from_headers(p_headers jsonb)
returns text
language sql
immutable
as $$
  select nullif(
    concat_ws(', ',
      nullif(p_headers->>'x-vercel-ip-city', ''),
      nullif(p_headers->>'x-vercel-ip-country-region', ''),
      nullif(p_headers->>'x-vercel-ip-country', '')
    ),
    ''
  );
$$;

-- ----------------------------------------------------------------------------
-- 5) Trigger de sessões -> eventos
-- ----------------------------------------------------------------------------
create or replace function public._access_events_from_session()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_session public.user_sessions%rowtype;
  v_user public.users%rowtype;
  v_org_id uuid;
  v_org_name text;
  v_old_org_name text;
  v_headers jsonb;
  v_event text;
  v_severity text := 'info';
  v_outcome text := 'success';
  v_reason text;
  v_meta jsonb := '{}'::jsonb;
  v_last_access timestamptz;
begin
  if tg_op = 'DELETE' then
    v_session := old;
  else
    v_session := new;
  end if;

  if tg_op = 'INSERT' then
    v_event := 'login';
    v_meta := jsonb_build_object('source', 'user_sessions:INSERT', 'login_at', v_session.login_at);

  elsif tg_op = 'DELETE' then
    v_event := 'session_deleted';
    v_severity := 'warning';
    v_outcome := 'warning';
    v_reason := 'Sessao removida da base';
    v_meta := jsonb_build_object(
      'source', 'user_sessions:DELETE',
      'login_at', v_session.login_at,
      'last_seen_at', v_session.last_seen_at,
      'logout_at', v_session.logout_at
    );

  else -- UPDATE
    if new.logout_at is distinct from old.logout_at and new.logout_at is not null then
      v_event := 'logout';
      v_reason := 'Sessao encerrada';
      v_meta := jsonb_build_object('source', 'user_sessions:UPDATE', 'login_at', new.login_at);

    elsif new.environment is distinct from old.environment then
      v_event := 'environment_switch';
      v_meta := jsonb_build_object(
        'source', 'user_sessions:UPDATE',
        'from_environment', old.environment,
        'to_environment', new.environment
      );

    elsif new.organization_id is distinct from old.organization_id then
      v_event := 'organization_switch';
      select name into v_old_org_name from public.organizations where id = old.organization_id;
      v_meta := jsonb_build_object(
        'source', 'user_sessions:UPDATE',
        'from_organization_id', old.organization_id,
        'from_organization_name', v_old_org_name,
        'to_organization_id', new.organization_id
      );

    elsif new.last_seen_at is distinct from old.last_seen_at then
      -- Atividade: no maximo 1 evento a cada 30 min por sessao (heartbeat a
      -- cada 20s nao pode inundar a trilha), mas garante que um acesso de hoje
      -- apareca mesmo quando o login foi dias atras.
      select max(occurred_at) into v_last_access
        from public.access_events
       where session_id = new.id
         and event_type in ('login', 'session_access');

      if v_last_access is not null and v_last_access > now() - interval '30 minutes' then
        return new;
      end if;

      v_event := 'session_access';
      v_meta := jsonb_build_object(
        'source', 'user_sessions:UPDATE',
        'login_at', new.login_at,
        'last_seen_at', new.last_seen_at
      );

    else
      return new;
    end if;
  end if;

  select * into v_user from public.users where id = v_session.user_id;

  -- Sessão pode ainda não ter organização ativa (ela é gravada no switch);
  -- nesse caso usa a organização padrão do usuário para o escopo da leitura.
  v_org_id := coalesce(v_session.organization_id, v_user.organization_id);
  if v_org_id is not null then
    select name into v_org_name from public.organizations where id = v_org_id;
  end if;

  v_headers := public._access_request_headers();

  insert into public.access_events (
    event_type, outcome, severity, user_id, user_name, user_email,
    organization_id, organization_name, environment, session_id,
    ip_address, user_agent, location, reason, metadata
  ) values (
    v_event, v_outcome, v_severity,
    v_session.user_id,
    v_user.name,
    v_user.email,
    v_org_id,
    v_org_name,
    v_session.environment,
    v_session.id,
    v_session.ip_address,
    v_session.user_agent,
    public._access_location_from_headers(v_headers),
    v_reason,
    v_meta || jsonb_build_object(
      'raw_user_agent', v_headers->>'user-agent',
      'request_ip', split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)
    )
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists access_events_from_session on public.user_sessions;
create trigger access_events_from_session
  after insert or update or delete on public.user_sessions
  for each row execute function public._access_events_from_session();

-- ----------------------------------------------------------------------------
-- 6) Trigger de tentativas de login -> eventos
-- ----------------------------------------------------------------------------
create or replace function public._access_events_from_attempt()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.users%rowtype;
  v_headers jsonb;
  v_env text;
begin
  select * into v_user
    from public.users
   where lower(email) = lower(coalesce(new.email, ''))
   limit 1;

  v_headers := public._access_request_headers();
  v_env := to_jsonb(new)->>'environment';

  insert into public.access_events (
    event_type, outcome, severity, user_id, user_name, user_email,
    organization_id, environment, ip_address, user_agent, location,
    reason, metadata
  ) values (
    'login_failed', 'denied', 'warning',
    v_user.id,
    v_user.name,
    coalesce(v_user.email, new.email),
    v_user.organization_id,
    v_env,
    new.ip_address,
    new.user_agent,
    public._access_location_from_headers(v_headers),
    new.reason,
    jsonb_build_object(
      'source', 'login_attempts:INSERT',
      'attempted_at', new.attempted_at,
      'raw_user_agent', v_headers->>'user-agent',
      'request_ip', split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)
    )
  );

  return new;
end;
$$;

drop trigger if exists access_events_from_attempt on public.login_attempts;
create trigger access_events_from_attempt
  after insert on public.login_attempts
  for each row execute function public._access_events_from_attempt();

-- ----------------------------------------------------------------------------
-- 7) Dispositivos confiáveis -> eventos
-- ----------------------------------------------------------------------------
create or replace function public._access_events_from_device()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row jsonb;
  v_user public.users%rowtype;
  v_headers jsonb;
  v_event text;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;

  select * into v_user from public.users where id = (v_row->>'user_id')::bigint;

  v_headers := public._access_request_headers();
  v_event := case when tg_op = 'DELETE' then 'device_revoked' else 'device_trusted' end;

  insert into public.access_events (
    event_type, outcome, severity, user_id, user_name, user_email,
    organization_id, environment, ip_address, user_agent, location, metadata
  ) values (
    v_event,
    'success',
    case when tg_op = 'DELETE' then 'warning' else 'info' end,
    v_user.id, v_user.name, v_user.email,
    v_user.organization_id,
    v_row->>'environment',
    v_row->>'ip_address',
    v_row->>'user_agent',
    coalesce(nullif(v_row->>'location', ''), public._access_location_from_headers(v_headers)),
    jsonb_build_object(
      'source', 'trusted_devices:' || tg_op,
      'device_id', v_row->>'id',
      'device_name', v_row->>'device_name'
    )
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists access_events_from_device on public.trusted_devices;
create trigger access_events_from_device
  after insert or delete on public.trusted_devices
  for each row execute function public._access_events_from_device();

-- ----------------------------------------------------------------------------
-- 8) Impersonação (audit_logs.action = 'impersonate') -> evento crítico
-- ----------------------------------------------------------------------------
create or replace function public._access_events_from_audit()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.users%rowtype;
  v_target public.users%rowtype;
  v_target_id bigint;
begin
  if coalesce(new.action, '') <> 'impersonate' then
    return new;
  end if;

  select * into v_admin from public.users where id = new.performed_by;

  begin
    v_target_id := coalesce((new.new_data->>'target_user_id')::bigint, new.record_id::bigint);
  exception when others then
    v_target_id := null;
  end;

  if v_target_id is not null then
    select * into v_target from public.users where id = v_target_id;
  end if;

  insert into public.access_events (
    event_type, outcome, severity, user_id, user_name, user_email,
    organization_id, environment, ip_address, user_agent, metadata
  ) values (
    'impersonation', 'success', 'critical',
    v_admin.id, v_admin.name, v_admin.email,
    v_admin.organization_id,
    new.environment,
    new.new_data->>'ip_address',
    new.new_data->>'user_agent',
    jsonb_build_object(
      'source', 'audit_logs:impersonate',
      'target_user_id', v_target_id,
      'target_user_name', v_target.name,
      'target_user_email', v_target.email
    )
  );

  return new;
end;
$$;

drop trigger if exists access_events_from_audit on public.audit_logs;
create trigger access_events_from_audit
  after insert on public.audit_logs
  for each row execute function public._access_events_from_audit();

-- ----------------------------------------------------------------------------
-- 9) Autorização/escopo de leitura
-- ----------------------------------------------------------------------------
create or replace function public._access_require_reader(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_org uuid;
begin
  -- Valida a sessão sem prender a um ambiente: o painel é multiambiente.
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    raise exception 'Acesso negado';
  end if;

  select organization_id into v_org
    from public.user_sessions
   where id = p_session_id;

  if not coalesce((v_payload->>'is_superadmin')::boolean, false)
     and not coalesce(public.user_can_for((v_payload->>'id')::bigint, v_org, 'audit.read'), false) then
    raise exception 'Acesso negado';
  end if;

  return v_payload;
end;
$$;

create or replace function public._access_org_scope(p_user_id bigint, p_is_super boolean)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_is_super then null::uuid[]
    else coalesce((
      select array_agg(distinct organization_id)
        from public.user_organizations
       where user_id = p_user_id
         and is_active
         and organization_id is not null
    ), array[]::uuid[])
  end;
$$;

-- ----------------------------------------------------------------------------
-- 10) Leitura consolidada (RPC pública)
-- ----------------------------------------------------------------------------
create or replace function public.app_get_access_center(
  p_session_id uuid,
  p_environment text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_event_type text default null,
  p_search text default null,
  p_limit int default 100,
  p_offset int default 0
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
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_env text := case when p_environment in ('production', 'test') then p_environment else null end;
  v_events jsonb;
  v_total bigint;
  v_sessions jsonb;
  v_attempts jsonb;
  v_devices jsonb;
  v_totals jsonb;
  v_by_event jsonb;
  v_by_env jsonb;
  v_by_day jsonb;
begin
  v_payload := public._access_require_reader(p_session_id);
  v_is_super := coalesce((v_payload->>'is_superadmin')::boolean, false);
  v_scope := public._access_org_scope((v_payload->>'id')::bigint, v_is_super);

  -- Eventos (paginado)
  with filtered as (
    select e.*
      from public.access_events e
     where (v_env is null or e.environment = v_env)
       and (p_from is null or e.occurred_at >= p_from)
       and (p_to is null or e.occurred_at <= p_to)
       and (p_event_type is null or e.event_type = p_event_type)
       and (v_is_super or e.organization_id = any(v_scope))
       and (v_search is null
            or e.user_name ilike '%' || v_search || '%'
            or e.user_email ilike '%' || v_search || '%'
            or e.ip_address ilike '%' || v_search || '%'
            or e.location ilike '%' || v_search || '%'
            or e.event_type ilike '%' || v_search || '%'
            or e.reason ilike '%' || v_search || '%')
  )
  select count(*), coalesce(jsonb_agg(to_jsonb(x) order by x.occurred_at desc), '[]'::jsonb)
    into v_total, v_events
    from (
      select * from filtered
       order by occurred_at desc
       limit v_limit offset v_offset
    ) x;

  -- Sessões (ativas + recentes)
  select coalesce(jsonb_agg(to_jsonb(s) order by s.last_seen_at desc), '[]'::jsonb)
    into v_sessions
    from (
      select us.id, us.user_id, u.name as user_name, u.email as user_email,
             us.organization_id, o.name as organization_name,
             us.environment, us.ip_address, us.user_agent,
             us.login_at, us.last_seen_at, us.logout_at,
             (us.logout_at is null and us.last_seen_at > now() - interval '20 minutes') as is_active
        from public.user_sessions us
        left join public.users u on u.id = us.user_id
        left join public.organizations o on o.id = us.organization_id
       where (v_env is null or us.environment = v_env)
       and (v_is_super or us.organization_id = any(v_scope))
       order by us.last_seen_at desc
       limit 300
    ) s;

  -- Tentativas falhas
  select coalesce(jsonb_agg(to_jsonb(a) order by a.attempted_at desc), '[]'::jsonb)
    into v_attempts
    from (
      select la.id, la.email, la.ip_address, la.user_agent, la.reason,
             la.attempted_at, (to_jsonb(la)->>'environment') as environment
        from public.login_attempts la
       where (v_env is null or (to_jsonb(la)->>'environment') = v_env)
       order by la.attempted_at desc
       limit 300
    ) a;

  -- Dispositivos confiáveis
  select coalesce(jsonb_agg(to_jsonb(d) order by d.last_used_at desc), '[]'::jsonb)
    into v_devices
    from (
      select td.id, td.user_id, u.name as user_name, td.device_name,
             td.user_agent, td.ip_address, td.location, td.environment,
             td.trusted_at, td.last_used_at
        from public.trusted_devices td
        left join public.users u on u.id = td.user_id
       where (v_env is null or td.environment = v_env)
       order by td.last_used_at desc
       limit 300
    ) d;

  -- Totais e séries (respeitam ambiente/período/escopo, sem filtro de tipo)
  with base as (
    select e.* from public.access_events e
     where (v_env is null or e.environment = v_env)
       and (p_from is null or e.occurred_at >= p_from)
       and (p_to is null or e.occurred_at <= p_to)
       and (v_is_super or e.organization_id = any(v_scope))
  )
  select jsonb_build_object(
           'events', count(*),
           'today', count(*) filter (where occurred_at >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')),
           'logins', count(*) filter (where event_type = 'login'),
           'failed', count(*) filter (where event_type = 'login_failed'),
           'critical', count(*) filter (where severity = 'critical'),
           'unique_users', count(distinct user_id),
           'unique_ips', count(distinct ip_address)
         ),
         coalesce((select jsonb_agg(jsonb_build_object('event_type', event_type, 'count', n) order by n desc)
                     from (select event_type, count(*) n from base group by event_type) t), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('environment', coalesce(environment, 'desconhecido'), 'count', n))
                     from (select environment, count(*) n from base group by environment) t), '[]'::jsonb)
    into v_totals, v_by_event, v_by_env
    from base;

  with days as (
    select generate_series(
      (now() at time zone 'America/Sao_Paulo')::date - 13,
      (now() at time zone 'America/Sao_Paulo')::date,
      interval '1 day'
    )::date as day
  ),
  base as (
    select e.* from public.access_events e
     where (v_env is null or e.environment = v_env)
       and (v_is_super or e.organization_id = any(v_scope))
       and e.occurred_at >= now() - interval '14 days'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', d.day,
           'logins', (select count(*) from base b where b.event_type = 'login' and (b.occurred_at at time zone 'America/Sao_Paulo')::date = d.day),
           'failed', (select count(*) from base b where b.event_type = 'login_failed' and (b.occurred_at at time zone 'America/Sao_Paulo')::date = d.day),
           'accesses', (select count(*) from base b where b.event_type = 'session_access' and (b.occurred_at at time zone 'America/Sao_Paulo')::date = d.day)
         ) order by d.day), '[]'::jsonb)
    into v_by_day
    from days d;

  return jsonb_build_object(
    'generated_at', now(),
    'scope', jsonb_build_object(
      'all_environments', v_env is null,
      'environment', v_env,
      'all_organizations', v_is_super,
      'permission', 'audit.read'
    ),
    'totals', v_totals,
    'by_event', v_by_event,
    'by_environment', v_by_env,
    'by_day', v_by_day,
    'events', v_events,
    'events_total', v_total,
    'events_limit', v_limit,
    'events_offset', v_offset,
    'sessions', v_sessions,
    'attempts', v_attempts,
    'devices', v_devices
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 11) Verificação da cadeia (integridade)
-- ----------------------------------------------------------------------------
create or replace function public.app_verify_access_chain(
  p_session_id uuid,
  p_limit int default 5000
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_row public.access_events%rowtype;
  v_prev text;
  v_expected text;
  v_checked int := 0;
  v_broken bigint;
  v_first bigint;
  v_last bigint;
begin
  -- A verificação percorre a cadeia GLOBAL (contígua). O escopo por empresa
  -- vale para a leitura de dados, não para a integridade do encadeamento.
  v_payload := public._access_require_reader(p_session_id);

  for v_row in
    select * from public.access_events
     order by id
     limit least(greatest(coalesce(p_limit, 5000), 1), 20000)
  loop
    if v_prev is null then
      v_prev := coalesce(v_row.prev_hash, 'genesis');
      v_first := v_row.id;
    elsif v_row.prev_hash is distinct from v_prev then
      v_broken := v_row.id;
      exit;
    end if;

    v_expected := encode(
      extensions.digest(
        public._access_event_canonical(
          v_prev, v_row.id, v_row.occurred_at, v_row.event_type, v_row.outcome,
          v_row.user_id, v_row.session_id, v_row.environment, v_row.ip_address,
          v_row.user_agent, v_row.reason, v_row.metadata
        ),
        'sha256'
      ),
      'hex'
    );

    if v_row.event_hash is distinct from v_expected then
      v_broken := v_row.id;
      exit;
    end if;

    v_prev := v_row.event_hash;
    v_last := v_row.id;
    v_checked := v_checked + 1;
  end loop;

  return jsonb_build_object(
    'ok', v_broken is null,
    'checked', v_checked,
    'first_id', v_first,
    'last_id', v_last,
    'broken_at', v_broken,
    'algorithm', 'sha256 encadeado'
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 12) Retenção (LGPD) - guardada por permissão e pela flag interna
-- ----------------------------------------------------------------------------
create or replace function public.app_prune_access_events(
  p_session_id uuid,
  p_days int default 365
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_org uuid;
  v_is_super boolean;
  v_days int := greatest(coalesce(p_days, 365), 90);
  v_deleted int := 0;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    raise exception 'Acesso negado';
  end if;

  select organization_id into v_org from public.user_sessions where id = p_session_id;
  v_is_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  if not v_is_super
     and not coalesce(public.user_can_for((v_payload->>'id')::bigint, v_org, 'audit.delete'), false) then
    raise exception 'Acesso negado';
  end if;

  perform set_config('inove.access_prune', 'on', true);

  delete from public.access_events
   where occurred_at < now() - make_interval(days => v_days);
  get diagnostics v_deleted = row_count;

  perform set_config('inove.access_prune', 'off', true);

  return jsonb_build_object('success', true, 'deleted', v_deleted, 'days', v_days);
end;
$$;

-- ----------------------------------------------------------------------------
-- 13) Revogar dispositivo confiável
-- ----------------------------------------------------------------------------
create or replace function public.app_admin_revoke_device(
  p_session_id uuid,
  p_device_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_admin public.users%rowtype;
begin
  v_admin := public._auth_require_admin(p_session_id);

  -- Não permite revogar dispositivo de outra empresa quem não é superadmin.
  delete from public.trusted_devices td
   where td.id = p_device_id
     and (coalesce(v_admin.is_superadmin, false)
          or exists (
            select 1 from public.users u
             where u.id = td.user_id
               and u.organization_id = v_admin.organization_id
          ));

  return jsonb_build_object('success', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- 14) Permissões
-- ----------------------------------------------------------------------------
revoke all on function public.app_get_access_center(uuid, text, timestamptz, timestamptz, text, text, int, int) from public;
grant execute on function public.app_get_access_center(uuid, text, timestamptz, timestamptz, text, text, int, int) to anon, authenticated;

revoke all on function public.app_verify_access_chain(uuid, int) from public;
grant execute on function public.app_verify_access_chain(uuid, int) to anon, authenticated;

revoke all on function public.app_prune_access_events(uuid, int) from public;
grant execute on function public.app_prune_access_events(uuid, int) to anon, authenticated;

revoke all on function public.app_admin_revoke_device(uuid, uuid) from public;
grant execute on function public.app_admin_revoke_device(uuid, uuid) to anon, authenticated;

revoke all on function public._access_require_reader(uuid) from public;
revoke all on function public._access_org_scope(bigint, boolean) from public;
revoke all on function public._access_events_chain() from public;
revoke all on function public._access_events_guard() from public;
revoke all on function public._access_events_from_session() from public;
revoke all on function public._access_events_from_attempt() from public;
revoke all on function public._access_events_from_device() from public;
revoke all on function public._access_events_from_audit() from public;
revoke all on function public._access_request_headers() from public;
revoke all on function public._access_location_from_headers(jsonb) from public;
revoke all on function public._access_event_canonical(text, bigint, timestamptz, text, text, bigint, uuid, text, text, text, text, jsonb) from public;

-- ----------------------------------------------------------------------------
-- 15) Evento marco da instalação
-- ----------------------------------------------------------------------------
insert into public.access_events (event_type, outcome, severity, reason, metadata)
select 'module_installed', 'success', 'info', 'Central de Acessos v2 aplicada',
       jsonb_build_object('version', '2.0.0', 'installed_at', now())
where not exists (
  select 1 from public.access_events where event_type = 'module_installed'
);

-- Faz o PostgREST enxergar as novas RPCs imediatamente.
notify pgrst, 'reload schema';
