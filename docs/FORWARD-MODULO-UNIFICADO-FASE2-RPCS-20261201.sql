-- FORWARD — Fase 2 (RPCs de apoio a UI unificada) — 01/12/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: 7 RPCs somente leitura/escrita de catalogo, todas com validacao
--   de sessao e permissao de admin da empresa ou superadmin.
-- O que NAO muda: policies, flags, tabelas de negocio. Nenhuma RPC antiga e
--   substituida. As telas atuais (/usuarios, Membros da Empresa) continuam.
-- Nota: organizations e gravada apenas com name/is_demo. CNPJ/cidade entram
--   numa migration futura, apos medicao das colunas reais.
-- Backup: public.backup_modulo_fase2_rpcs_20261201 (nomes das RPCs antigas).
-- Para desfazer: ROLLBACK-MODULO-UNIFICADO-FASE2-RPCS-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_modulo_fase2_rpcs_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  proname text not null
);

insert into public.backup_modulo_fase2_rpcs_20261201 (proname)
select p.proname
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname like 'app_unified_%'
  and not exists (select 1 from public.backup_modulo_fase2_rpcs_20261201 b where b.proname=p.proname);

-- 1) Empresas que o usuario pode ver
create or replace function public.app_unified_companies(p_session_id uuid)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_super boolean; v_uid bigint; v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean,false);
  v_uid := (v_payload->>'id')::bigint;

  select jsonb_agg(jsonb_build_object(
           'id',o.id,'name',o.name,'is_demo',o.is_demo,
           'members',(select count(*) from public.user_organizations uo
                       where uo.organization_id=o.id and uo.is_active)
         ) order by o.is_demo desc, o.name)
    into v_result
    from public.organizations o
   where v_super
      or exists (select 1 from public.user_organizations uo
                  where uo.organization_id=o.id and uo.user_id=v_uid and uo.is_active);

  return jsonb_build_object('success',true,'organizations',coalesce(v_result,'[]'::jsonb));
end $$;

-- 2) Criar/editar empresa (somente superadmin)
create or replace function public.app_unified_save_company(
  p_session_id uuid, p_id uuid, p_name text, p_is_demo boolean default false
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_name text := btrim(coalesce(p_name,'')); v_out uuid;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  if not coalesce((v_payload->>'is_superadmin')::boolean,false) then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;
  if v_name = '' then return jsonb_build_object('success',false,'error','Nome obrigatório.'); end if;

  if p_id is null then
    insert into public.organizations (name, is_demo) values (v_name, coalesce(p_is_demo,false))
    returning id into v_out;
  else
    update public.organizations set name=v_name, is_demo=coalesce(p_is_demo,is_demo)
     where id=p_id returning id into v_out;
    if v_out is null then return jsonb_build_object('success',false,'error','Empresa não encontrada.'); end if;
  end if;

  insert into public.audit_logs (table_name,record_id,action,performed_by,environment,new_data,performed_at)
  values ('organizations',v_out::text,case when p_id is null then 'create' else 'update' end,
          (v_payload->>'id')::bigint, public._rls_environment(),
          jsonb_build_object('name',v_name,'is_demo',p_is_demo), now());

  return jsonb_build_object('success',true,'id',v_out);
end $$;

-- 3) Perfis (roles) com suas chaves
create or replace function public.app_unified_profiles(p_session_id uuid)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare v_payload jsonb; v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  select jsonb_agg(jsonb_build_object(
           'id',r.id,'name',r.name,'description',r.description,'environment',r.environment,
           'keys',coalesce((select jsonb_agg(p.slug order by p.slug)
                              from public.role_permissions rp
                              join public.permissions p on p.id=rp.permission_id
                             where rp.role_id=r.id),'[]'::jsonb)
         ) order by r.environment, r.name)
    into v_result from public.roles r;
  return jsonb_build_object('success',true,'profiles',coalesce(v_result,'[]'::jsonb));
end $$;

-- 4) Criar/editar perfil (nao permite alterar 'Administrador')
create or replace function public.app_unified_save_profile(
  p_session_id uuid, p_id bigint, p_name text, p_description text,
  p_environment text, p_keys text[]
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_out bigint; v_name text := btrim(coalesce(p_name,''));
  v_keys text[] := coalesce(p_keys,'{}'::text[]);
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  if not coalesce((v_payload->>'is_superadmin')::boolean,false) then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;
  if v_name = '' then return jsonb_build_object('success',false,'error','Nome obrigatório.'); end if;

  if p_id is null then
    insert into public.roles (name,description,environment)
    values (v_name, coalesce(p_description,''), coalesce(p_environment,'production'))
    returning id into v_out;
  else
    if exists (select 1 from public.roles where id=p_id and lower(name)='administrador') then
      return jsonb_build_object('success',false,'error','O perfil Administrador não pode ser alterado.');
    end if;
    update public.roles set name=v_name, description=coalesce(p_description,description),
           environment=coalesce(p_environment,environment)
     where id=p_id returning id into v_out;
    if v_out is null then return jsonb_build_object('success',false,'error','Perfil não encontrado.'); end if;
    delete from public.role_permissions where role_id=v_out;
  end if;

  insert into public.role_permissions (role_id,permission_id)
  select v_out, p.id from public.permissions p where p.slug = any(v_keys)
  on conflict do nothing;

  return jsonb_build_object('success',true,'id',v_out,'keys',v_keys);
end $$;

-- 5) Membros de uma empresa com permissoes efetivas (admin da empresa)
create or replace function public.app_unified_access(p_session_id uuid, p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_super boolean; v_uid bigint; v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean,false);
  v_uid := (v_payload->>'id')::bigint;
  if not v_super and not exists (
      select 1 from public.user_organizations
       where user_id=v_uid and organization_id=p_organization_id
         and is_active and role_key='admin') then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;

  select jsonb_agg(jsonb_build_object(
           'user_id',u.id,'name',u.name,'email',u.email,
           'role_key',coalesce(uo.role_key,'viewer'),
           'profile',(select r.name from public.roles r where r.id=uo.role_id),
           'role_id',uo.role_id,
           'keys',coalesce((
             select jsonb_agg(p.slug order by p.slug)
               from public.role_permissions rp join public.permissions p on p.id=rp.permission_id
              where rp.role_id=uo.role_id),'[]'::jsonb),
           'overrides',coalesce((
             select jsonb_agg(jsonb_build_object('key',o.permission_slug,'allow',o.allow))
               from public.user_permission_overrides o
              where o.user_id=u.id and o.organization_id=p_organization_id),'[]'::jsonb)
         ) order by u.name)
    into v_result
    from public.user_organizations uo
    join public.users u on u.id=uo.user_id
   where uo.organization_id=p_organization_id and uo.is_active;

  return jsonb_build_object('success',true,'members',coalesce(v_result,'[]'::jsonb));
end $$;

-- 6) Salvar excecoes (allow/deny) por pessoa e empresa
create or replace function public.app_unified_set_access(
  p_session_id uuid, p_user_id bigint, p_organization_id uuid,
  p_allow text[], p_deny text[]
)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_super boolean; v_uid bigint; v_key text; v_n int := 0;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean,false);
  v_uid := (v_payload->>'id')::bigint;
  if not v_super and not exists (
      select 1 from public.user_organizations
       where user_id=v_uid and organization_id=p_organization_id
         and is_active and role_key='admin') then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;

  for v_key in select distinct unnest(coalesce(p_allow,'{}'::text[]) || coalesce(p_deny,'{}'::text[])) loop
    if not exists (select 1 from public.permissions where slug=v_key) then
      return jsonb_build_object('success',false,'error','Permissão desconhecida: '||v_key);
    end if;
  end loop;

  delete from public.user_permission_overrides o
   where o.user_id=p_user_id and o.organization_id=p_organization_id
     and o.permission_slug = any(coalesce(p_allow,'{}'::text[]) || coalesce(p_deny,'{}'::text[]));

  insert into public.user_permission_overrides (user_id,organization_id,permission_slug,allow,granted_by,reason)
  select p_user_id,p_organization_id,k,true,v_uid,'concedida pela UI unificada'
    from unnest(coalesce(p_allow,'{}'::text[])) k
  union all
  select p_user_id,p_organization_id,k,false,v_uid,'negada pela UI unificada'
    from unnest(coalesce(p_deny,'{}'::text[])) k;
  get diagnostics v_n = row_count;

  insert into public.audit_logs (table_name,record_id,action,performed_by,environment,new_data,performed_at)
  values ('user_permission_overrides',p_user_id::text,'access_overrides_saved',v_uid,
          public._rls_environment(),jsonb_build_object('organization_id',p_organization_id,
          'allow',p_allow,'deny',p_deny),now());

  return jsonb_build_object('success',true,'saved',v_n);
end $$;

-- 7) Prévia "ver como ele vê" — chaves efetivas
create or replace function public.app_unified_preview(p_session_id uuid,p_user_id bigint,p_organization_id uuid)
returns jsonb language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb; v_super boolean; v_uid bigint; v_role bigint; v_result jsonb;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then return jsonb_build_object('success',false,'error','Sessão inválida.'); end if;
  v_super := coalesce((v_payload->>'is_superadmin')::boolean,false);
  v_uid := (v_payload->>'id')::bigint;
  if not v_super and not exists (
      select 1 from public.user_organizations
       where user_id=v_uid and organization_id=p_organization_id
         and is_active and role_key='admin') then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;

  select uo.role_id into v_role from public.user_organizations uo
   where uo.user_id=p_user_id and uo.organization_id=p_organization_id and uo.is_active limit 1;

  select jsonb_agg(k order by k) into v_result from (
    select p.slug as k
      from public.role_permissions rp join public.permissions p on p.id=rp.permission_id
     where rp.role_id=v_role
    union
    select o.permission_slug as k
      from public.user_permission_overrides o
     where o.user_id=p_user_id and o.organization_id=p_organization_id
       and o.allow and (o.expires_at is null or o.expires_at>now())
    except
    select o.permission_slug as k
      from public.user_permission_overrides o
     where o.user_id=p_user_id and o.organization_id=p_organization_id
       and not o.allow
  ) x;

  return jsonb_build_object('success',true,'keys',coalesce(v_result,'[]'::jsonb));
end $$;

revoke all on function public.app_unified_companies(uuid) from public;
revoke all on function public.app_unified_save_company(uuid,uuid,text,boolean) from public;
revoke all on function public.app_unified_profiles(uuid) from public;
revoke all on function public.app_unified_save_profile(uuid,bigint,text,text,text,text[]) from public;
revoke all on function public.app_unified_access(uuid,uuid) from public;
revoke all on function public.app_unified_set_access(uuid,bigint,uuid,text[],text[]) from public;
revoke all on function public.app_unified_preview(uuid,bigint,uuid) from public;

grant execute on function public.app_unified_companies(uuid) to authenticated;
grant execute on function public.app_unified_save_company(uuid,uuid,text,boolean) to authenticated;
grant execute on function public.app_unified_profiles(uuid) to authenticated;
grant execute on function public.app_unified_save_profile(uuid,bigint,text,text,text,text[]) to authenticated;
grant execute on function public.app_unified_access(uuid,uuid) to authenticated;
grant execute on function public.app_unified_set_access(uuid,bigint,uuid,text[],text[]) to authenticated;
grant execute on function public.app_unified_preview(uuid,bigint,uuid) to authenticated;

commit;
