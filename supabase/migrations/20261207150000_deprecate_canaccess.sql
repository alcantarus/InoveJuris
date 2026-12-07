-- ============================================================================
-- Depreciação das flags canAccess* (07/12/2026)
--
-- O acesso a ambiente deixa de vir de `users."canAccessProdEnv/TestEnv"` e passa
-- a ser derivado dos vínculos ativos em `user_organizations` x `organizations.is_demo`
-- (organização demo = homologação). As demais flags canAccess* saem do payload do
-- usuário: permissões são decididas exclusivamente pelo CRUD (`user_can_for`).
--
-- As COLUNAS da tabela users são mantidas nesta etapa: as policies de RLS ainda
-- as utilizam. A remoção das colunas é uma etapa destrutiva separada.
-- ============================================================================

create or replace function public._auth_user_payload(
  p_user public.users,
  p_session_id uuid default null
)
returns jsonb
language sql
stable
set search_path to 'public', 'extensions'
as $function$
  select jsonb_build_object(
    'id', p_user.id,
    'name', p_user.name,
    'email', p_user.email,
    'role_name', null,
    'is_superadmin', coalesce(p_user.is_superadmin, false),
    'organization_id', to_jsonb(p_user) ->> 'organization_id',
    'environments',
      case
        when coalesce(p_user.is_superadmin, false) then '["production","test"]'::jsonb
        else coalesce((
          select jsonb_agg(distinct case when o.is_demo then 'test' else 'production' end)
            from public.user_organizations uo
            join public.organizations o on o.id = uo.organization_id
           where uo.user_id = p_user.id
             and uo.is_active
        ), '[]'::jsonb)
      end,
    'expiration_date', p_user.expiration_date,
    'selectedEnv', null,
    'sessionId', p_session_id
  );
$function$;

create or replace function public.app_switch_environment(
  p_session_id uuid,
  p_environment text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_payload jsonb;
  v_user public.users%rowtype;
begin
  v_payload := public._auth_session_payload(p_session_id, null);

  if v_payload is null or p_environment not in ('production', 'test') then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  select * into v_user from public.users where id = (v_payload->>'id')::bigint;

  if not coalesce(v_user.is_superadmin, false) and not exists (
    select 1
      from public.user_organizations uo
      join public.organizations o on o.id = uo.organization_id
     where uo.user_id = v_user.id
       and uo.is_active
       and (case when o.is_demo then 'test' else 'production' end) = p_environment
  ) then
    return jsonb_build_object(
      'success', false,
      'error', 'Você não tem permissão para acessar este ambiente.'
    );
  end if;

  update public.user_sessions
     set environment = p_environment,
         last_seen_at = now()
   where id = p_session_id;

  return jsonb_build_object('success', true);
end;
$function$;
