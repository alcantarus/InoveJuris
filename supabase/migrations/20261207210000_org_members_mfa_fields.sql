-- app_org_members passa a devolver o estado de MFA dos membros (07/12/2026).
CREATE OR REPLACE FUNCTION public.app_org_members(p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_payload jsonb;
  v_org uuid;
  v_user_id bigint;
  v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_user_id := (v_payload->>'id')::bigint;

  select organization_id into v_org
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null then
    return jsonb_build_object('success', false, 'error', 'Organização ativa não encontrada.');
  end if;

  if not exists (
    select 1 from public.user_organizations
     where user_id = v_user_id and organization_id = v_org and is_active
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'user_id', u.id,
             'name', u.name,
             'email', u.email,
             'role_key', coalesce(uo.role_key, 'viewer'),
             'is_active', uo.is_active,
             'mfa_required', coalesce(u.mfa_required, false),
             'mfa_enabled', coalesce(u.mfa_enabled, false),
             'invited_by', uo.invited_by
           ) order by u.name
         )
    into v_result
    from public.user_organizations uo
    join public.users u on u.id = uo.user_id
   where uo.organization_id = v_org;

  return jsonb_build_object(
    'success', true,
    'organization_id', v_org,
    'members', coalesce(v_result, '[]'::jsonb)
  );
end;
$function$;
