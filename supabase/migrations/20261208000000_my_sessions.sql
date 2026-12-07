-- ============================================================================
-- Gestão de sessões do próprio usuário - 07/12/2026
--
-- Substitui o card decorativo (dados fixos, sem ações) da tela Segurança &
-- Acessos por operações reais em user_sessions:
--   app_my_sessions             -> lista as sessões ativas do usuário logado
--   app_terminate_my_session    -> encerra uma sessão sua (nunca a atual)
--   app_terminate_other_sessions-> encerra todas as outras sessões suas
-- ============================================================================

create or replace function public.app_my_sessions(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_user_id bigint;
  v_rows jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_user_id := (v_payload->>'id')::bigint;

  select coalesce(jsonb_agg(row_to_json(t) order by t.last_seen_at desc nulls last), '[]'::jsonb)
    into v_rows
    from (
      select s.id,
             s.ip_address,
             s.user_agent,
             s.login_at,
             s.last_seen_at,
             s.environment,
             s.organization_id,
             o.name as organization_name,
             (s.id = p_session_id) as is_current
        from public.user_sessions s
        left join public.organizations o on o.id = s.organization_id
       where s.user_id = v_user_id
         and s.logout_at is null
    ) t;

  return jsonb_build_object('success', true, 'sessions', v_rows);
end;
$function$;

create or replace function public.app_terminate_my_session(p_session_id uuid, p_target_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_user_id bigint;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  if p_target_session_id is null then
    return jsonb_build_object('success', false, 'error', 'Sessão alvo inválida.');
  end if;

  if p_target_session_id = p_session_id then
    return jsonb_build_object('success', false, 'error', 'A sessão atual não pode ser encerrada por aqui.');
  end if;

  v_user_id := (v_payload->>'id')::bigint;

  update public.user_sessions
     set logout_at = now(),
         last_seen_at = now()
   where id = p_target_session_id
     and user_id = v_user_id
     and logout_at is null;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Sessão não encontrada ou já encerrada.');
  end if;

  return jsonb_build_object('success', true);
end;
$function$;

create or replace function public.app_terminate_other_sessions(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_user_id bigint;
  v_count int := 0;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_user_id := (v_payload->>'id')::bigint;

  update public.user_sessions
     set logout_at = now(),
         last_seen_at = now()
   where user_id = v_user_id
     and logout_at is null
     and id <> p_session_id;

  get diagnostics v_count = row_count;

  return jsonb_build_object('success', true, 'count', v_count);
end;
$function$;

revoke all on function public.app_my_sessions(uuid) from public;
revoke all on function public.app_terminate_my_session(uuid, uuid) from public;
revoke all on function public.app_terminate_other_sessions(uuid) from public;

grant execute on function public.app_my_sessions(uuid) to authenticated, service_role;
grant execute on function public.app_terminate_my_session(uuid, uuid) to authenticated, service_role;
grant execute on function public.app_terminate_other_sessions(uuid) to authenticated, service_role;

revoke execute on function public.app_my_sessions(uuid) from anon;
revoke execute on function public.app_terminate_my_session(uuid, uuid) from anon;
revoke execute on function public.app_terminate_other_sessions(uuid) from anon;
