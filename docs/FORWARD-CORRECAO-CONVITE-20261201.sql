-- FORWARD — Item 4: corrige app_org_invite_member (01/12/2026)
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- Problema medido: INSERT em user_organizations omite role_id (NOT NULL) e
--   falha com SQLSTATE 23502, devolvendo 500 "Nao foi possivel convidar o membro".
-- O que muda: recria APENAS app_org_invite_member, resolvendo role_id a partir
--   do catalogo public.roles (nome do perfil + environment da sessao).
--   role_key permanece como identificador do vinculo; o acesso real continua
--   vindo das permissoes granulares, conforme decisao consolidada.
-- Mapeamento: admin->Administrador, lawyer->Advogado (fallback Estagiario em
--   test, onde nao existe perfil Advogado), assistant/viewer->Estagiario.
-- Catalogo medido em 01/12: production 1/Administrador, 2/Advogado,
--   28/Estagiario, 33/Secretaria; test 104/Administrador, 105/Estagiario.
-- Se nao houver perfil para o ambiente, a RPC retorna erro explicito em vez
--   de gravar role_id nulo. Nenhuma outra RPC e alterada.
-- Backup: public.backup_app_org_invite_member_20261201 (definicao antiga).
-- Para desfazer: ROLLBACK-CORRECAO-CONVITE-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_app_org_invite_member_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  definicao text not null
);

insert into public.backup_app_org_invite_member_20261201 (definicao)
select pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'app_org_invite_member'
  and not exists (select 1 from public.backup_app_org_invite_member_20261201);

do $guard$
declare
  v_qtd integer;
begin
  select count(*) into v_qtd
  from public.roles
  where lower(name) in ('administrador','advogado','estagiario');

  if v_qtd < 3 then
    raise exception
      'Abortado: esperados ao menos 3 perfis basicos no catalogo; encontrados %', v_qtd;
  end if;

  -- A homologacao nao tem perfil "Advogado" (so Administrador 104 e
  -- Estagiario 105). O fallback abaixo resolve lawyer -> Estagiario em test.
  if not exists (select 1 from public.roles
                 where lower(name) = lower('Advogado') and environment = 'test') then
    raise notice 'Sem perfil Advogado em test; lawyer usara Estagiario (perfil limitado).';
  end if;
end
$guard$;

create or replace function public.app_org_invite_member(
  p_session_id uuid,
  p_email text,
  p_role_key text
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_caller bigint;
  v_org uuid;
  v_env text;
  v_target bigint;
  v_existe boolean;
  v_role_id bigint;
  v_nome_perfil text;
  v_role text := lower(btrim(coalesce(p_role_key, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;

  select organization_id, environment into v_org, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  if v_org is null or v_role not in ('admin','lawyer','assistant','viewer') then
    return jsonb_build_object('success', false, 'error', 'Organização ou cargo inválido.');
  end if;

  if not (
    coalesce((v_payload->>'is_superadmin')::boolean, false)
    or exists (
      select 1 from public.user_organizations
       where user_id = v_caller and organization_id = v_org
         and is_active and role_key = 'admin'
    )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  v_nome_perfil := case v_role
    when 'admin' then 'Administrador'
    when 'lawyer' then 'Advogado'
    when 'assistant' then 'Estagiário'
    when 'viewer' then 'Estagiário'
  end;

  select id into v_role_id
    from public.roles
   where lower(name) = lower(v_nome_perfil)
     and environment = v_env
   order by case when organization_id = v_org then 0 else 1 end
   limit 1;

  -- Fallback: na homologacao nao existe perfil "Advogado". Como o handoff
  -- define role_key apenas como identificador do vinculo (acesso real vem das
  -- permissoes granulares), usa-se o perfil limitado Estagiario em test.
  if v_role_id is null and v_role = 'lawyer' then
    select id into v_role_id
      from public.roles
     where lower(name) = lower('Estagiário')
       and environment = v_env
     order by case when organization_id = v_org then 0 else 1 end
     limit 1;
  end if;

  if v_role_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'Perfil legado não encontrado para o ambiente. Contate o administrador.'
    );
  end if;

  select id into v_target from public.users where lower(email) = v_email;
  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'Usuário não encontrado. Cadastre-o em Usuários antes de convidar.'
    );
  end if;

  select exists(
    select 1 from public.user_organizations
     where user_id = v_target and organization_id = v_org
  ) into v_existe;

  if v_existe then
    update public.user_organizations
       set is_active = true,
           role_key = v_role,
           role_id = v_role_id,
           invited_by = v_caller
     where user_id = v_target and organization_id = v_org and is_active = false;

    if not found then
      return jsonb_build_object('success', false, 'error', 'Este usuário já é membro ativo.');
    end if;
  else
    insert into public.user_organizations (user_id, organization_id, role_id, role_key, is_active, invited_by)
    values (v_target, v_org, v_role_id, v_role, true, v_caller);
  end if;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    new_data, performed_at, organization_id
  )
  values (
    'user_organizations', v_target::text, 'member_invited', v_caller,
    v_env,
    jsonb_build_object(
      'organization_id', v_org, 'role_key', v_role,
      'role_id', v_role_id, 'email', v_email
    ),
    now(), v_org
  );

  return jsonb_build_object('success', true, 'user_id', v_target, 'role_key', v_role);
end;
$$;

revoke all on function public.app_org_invite_member(uuid, text, text) from public;
grant execute on function public.app_org_invite_member(uuid, text, text) to authenticated;

commit;
