-- FORWARD — Item 4 / Fase D: permissoes granulares da homologacao
-- Data: 29/11/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: cria demo_permissions (12 funcoes), helper
--   private.user_demo_permission() e 3 RPCs (alvos, leitura e gravacao).
-- O que NAO muda: nenhuma linha de user_organizations, nenhuma policy de
--   dominio, nenhuma permissao de producao, nenhuma linha de audit_logs.
-- Regra de ouro: admin so altera permissoes de usuarios que compartilham uma
--   ORGANIZACAO DE PRODUCAO onde ele e admin. Nunca ve outros prospectos.
-- O catalogo e fixo (p1..p12). Nao existe perfil "basico/avancado" pronto:
--   o admin escolhe funcao por funcao.
-- Para desfazer: ROLLBACK-DEMO-PERMISSIONS-20261129.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare
  v_demo integer;
begin
  select count(*) into v_demo from public.organizations where is_demo = true;
  if v_demo <> 1 then
    raise exception 'Abortado: esperada exatamente 1 organizacao demo, encontradas %', v_demo;
  end if;
end
$guard$;

create table if not exists public.demo_permissions (
  user_id bigint not null references public.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  permission_key text not null,
  granted_by bigint references public.users(id),
  granted_at timestamptz not null default now(),
  primary key (user_id, organization_id, permission_key),
  constraint ck_demo_permission_key_20261129
    check (permission_key in (
      'p1','p2','p3','p4','p5','p6',
      'p7','p8','p9','p10','p11','p12'
    ))
);

create index if not exists idx_demo_permissions_user_20261129
  on public.demo_permissions (user_id);
create index if not exists idx_demo_permissions_org_user_20261129
  on public.demo_permissions (organization_id, user_id);

alter table public.demo_permissions enable row level security;
revoke all on table public.demo_permissions from anon, authenticated;
grant select on table public.demo_permissions to authenticated;

drop policy if exists "usuarios leem suas permissoes demo" on public.demo_permissions;
create policy "usuarios leem suas permissoes demo"
on public.demo_permissions for select to authenticated
using (
  user_id = public._rls_user_id()
  or exists (
    select 1 from public.user_organizations uo
    join public.organizations o on o.id = uo.organization_id
    where uo.user_id = public._rls_user_id()
      and uo.is_active
      and uo.role_key = 'admin'
      and o.is_demo = false
  )
);

-- Helper para uso futuro nas policies de dominio: dentro da homologacao,
-- uma acao so e permitida se a permissao correspondente estiver concedida.
create or replace function private.user_demo_permission(p_key text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.demo_permissions dp
      join public.organizations o on o.id = dp.organization_id
     where dp.user_id = public._rls_user_id()
       and dp.permission_key = p_key
       and o.is_demo = true
  );
$$;

revoke all on function private.user_demo_permission(text) from public;
grant execute on function private.user_demo_permission(text) to authenticated;

-- 1. Alvos que o admin pode gerenciar (equipe de suas empresas de producao)
create or replace function public.app_demo_targets(p_session_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_demo uuid;
  v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select id into v_demo from public.organizations where is_demo = true limit 1;

  if not v_super and not exists (
    select 1
      from public.user_organizations uo
      join public.organizations o on o.id = uo.organization_id
     where uo.user_id = v_caller
       and uo.is_active
       and uo.role_key = 'admin'
       and o.is_demo = false
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'user_id', u.id,
             'name', u.name,
             'email', u.email,
             'permissions', coalesce((
               select jsonb_agg(dp.permission_key order by dp.permission_key)
                 from public.demo_permissions dp
                where dp.user_id = u.id and dp.organization_id = v_demo
             ), '[]'::jsonb)
           ) order by u.name
         )
    into v_result
    from public.users u
   where v_super
      or exists (
        select 1
          from public.user_organizations uo
          join public.organizations o on o.id = uo.organization_id
         where uo.user_id = u.id
           and uo.is_active
           and o.is_demo = false
           and uo.organization_id in (
             select uo2.organization_id
               from public.user_organizations uo2
               join public.organizations o2 on o2.id = uo2.organization_id
              where uo2.user_id = v_caller
                and uo2.is_active
                and uo2.role_key = 'admin'
                and o2.is_demo = false
           )
      );

  return jsonb_build_object(
    'success', true,
    'organization_id', v_demo,
    'targets', coalesce(v_result, '[]'::jsonb)
  );
end;
$$;

-- 2. Permissoes do proprio usuario (para a UI saber o que esta liberado)
create or replace function public.app_my_demo_permissions(p_session_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_user bigint;
  v_demo uuid;
  v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_user := (v_payload->>'id')::bigint;
  select id into v_demo from public.organizations where is_demo = true limit 1;

  select jsonb_agg(dp.permission_key order by dp.permission_key)
    into v_result
    from public.demo_permissions dp
   where dp.user_id = v_user and dp.organization_id = v_demo;

  return jsonb_build_object(
    'success', true,
    'permissions', coalesce(v_result, '[]'::jsonb)
  );
end;
$$;

-- 3. Gravar permissoes (substitui o conjunto, com diff em auditoria)
create or replace function public.app_set_demo_permissions(
  p_session_id uuid,
  p_user_id bigint,
  p_keys text[]
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_caller bigint;
  v_super boolean;
  v_demo uuid;
  v_env text;
  v_antigos text[];
  v_novos text[];
  v_added text[];
  v_removed text[];
  v_key text;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success', false, 'error', 'Sessão inválida.');
  end if;

  v_caller := (v_payload->>'id')::bigint;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean, false);

  select organization_id, environment into v_demo, v_env
    from public.user_sessions
   where id = p_session_id and logout_at is null;

  -- A homologacao e sempre a organizacao demo, independente da org ativa.
  select id into v_demo from public.organizations where is_demo = true limit 1;

  v_novos := coalesce(p_keys, '{}'::text[]);

  -- Valida o catalogo (p1..p12) e remove duplicatas
  select coalesce(array_agg(distinct k), '{}'::text[])
    into v_novos
    from unnest(v_novos) as k
   where k in ('p1','p2','p3','p4','p5','p6','p7','p8','p9','p10','p11','p12');

  if not v_super and not exists (
    select 1
      from public.user_organizations uo
      join public.organizations o on o.id = uo.organization_id
     where uo.user_id = v_caller
       and uo.is_active
       and uo.role_key = 'admin'
       and o.is_demo = false
       and uo.organization_id in (
         select uo2.organization_id
           from public.user_organizations uo2
           join public.organizations o2 on o2.id = uo2.organization_id
          where uo2.user_id = p_user_id
            and uo2.is_active
            and o2.is_demo = false
       )
  ) then
    return jsonb_build_object('success', false, 'error', 'Acesso negado.');
  end if;

  select coalesce(array_agg(permission_key), '{}'::text[])
    into v_antigos
    from public.demo_permissions
   where user_id = p_user_id and organization_id = v_demo;

  select coalesce(array_agg(k), '{}'::text[])
    into v_added
    from unnest(v_novos) as k
   where not (k = any(v_antigos));

  select coalesce(array_agg(k), '{}'::text[])
    into v_removed
    from unnest(v_antigos) as k
   where not (k = any(v_novos));

  delete from public.demo_permissions
   where user_id = p_user_id and organization_id = v_demo
     and permission_key = any(v_removed);

  foreach v_key in array v_novos loop
    insert into public.demo_permissions (user_id, organization_id, permission_key, granted_by)
    values (p_user_id, v_demo, v_key, v_caller)
    on conflict (user_id, organization_id, permission_key) do nothing;
  end loop;

  insert into public.audit_logs (
    table_name, record_id, action, performed_by, environment,
    old_data, new_data, performed_at, organization_id
  )
  values (
    'demo_permissions', p_user_id::text, 'demo_permissions_changed', v_caller,
    coalesce(v_env, 'production'),
    jsonb_build_object('permissions', to_jsonb(v_antigos)),
    jsonb_build_object('permissions', to_jsonb(v_novos)),
    now(), v_demo
  );

  return jsonb_build_object(
    'success', true,
    'permissions', to_jsonb(v_novos),
    'added', to_jsonb(v_added),
    'removed', to_jsonb(v_removed)
  );
end;
$$;

revoke all on function public.app_demo_targets(uuid) from public;
revoke all on function public.app_my_demo_permissions(uuid) from public;
revoke all on function public.app_set_demo_permissions(uuid, bigint, text[]) from public;

grant execute on function public.app_demo_targets(uuid) to authenticated;
grant execute on function public.app_my_demo_permissions(uuid) to authenticated;
grant execute on function public.app_set_demo_permissions(uuid, bigint, text[]) to authenticated;

commit;
