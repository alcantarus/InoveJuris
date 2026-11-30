-- FORWARD — vinculo direto de pessoa ja cadastrada a uma empresa (01/12/2026)
-- Motivo: "Adicionar membro" deve vincular com UM clique, sem exigir perfil e
--   permissoes. O ajuste fino pode ser feito depois em "Gerenciar".
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
-- O que muda: cria public.app_unified_link_member(session_id, user_id, org_id)
--   com validacao de admin/superadmin e role_id resolvido do catalogo.
--   Reativa vinculo inativo se existir; nao apaga nada.
-- O que NAO muda: nenhuma RPC existente, policy, flag ou dado de negocio.
-- Backup: public.backup_vinculo_direto_20261201 (registro da criacao).
-- Para desfazer: ROLLBACK-VINCULO-DIRETO-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_vinculo_direto_20261201 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  proname text not null
);

insert into public.backup_vinculo_direto_20261201 (proname)
select 'app_unified_link_member'
where not exists (select 1 from public.backup_vinculo_direto_20261201);

create or replace function public.app_unified_link_member(
  p_session_id uuid, p_user_id bigint, p_organization_id uuid
)
returns jsonb
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_payload jsonb;
  v_super boolean;
  v_caller bigint;
  v_org uuid;
  v_env text;
  v_is_demo boolean := false;
  v_role_id bigint;
  v_existe boolean;
begin
  v_payload := public._auth_session_payload(p_session_id, null);
  if v_payload is null then
    return jsonb_build_object('success',false,'error','Sessão inválida.');
  end if;

  v_super := coalesce((v_payload->>'is_superadmin')::boolean,false);
  v_caller := (v_payload->>'id')::bigint;

  select o.id,
         case when coalesce(o.is_demo,false) then 'test' else 'production' end,
         coalesce(o.is_demo,false)
    into v_org, v_env, v_is_demo
    from public.organizations o
   where o.id = p_organization_id;

  if v_org is null then
    return jsonb_build_object('success',false,'error','Empresa não encontrada.');
  end if;

  if not v_super and not exists (
    select 1 from public.user_organizations uo
     where uo.user_id=v_caller and uo.organization_id=v_org
       and uo.is_active and uo.role_key='admin'
  ) then
    return jsonb_build_object('success',false,'error','Acesso negado.');
  end if;

  if not exists (select 1 from public.users where id=p_user_id) then
    return jsonb_build_object('success',false,'error','Pessoa não encontrada.');
  end if;

  select id into v_role_id
    from public.roles
   where environment = v_env
     and lower(name) = lower(case when v_is_demo then 'Estagiário' else 'Advogado' end)
   order by case when organization_id = v_org then 0 else 1 end
   limit 1;

  if v_role_id is null then
    select id into v_role_id
      from public.roles
     where lower(name) in (lower('Administrador'),lower('Estagiário'),lower('Advogado'))
     order by case when environment = v_env then 0 else 1 end,
              case when organization_id = v_org then 0 else 1 end
     limit 1;
  end if;

  if v_role_id is null then
    return jsonb_build_object('success',false,'error','Perfil padrão não encontrado para o ambiente.');
  end if;

  select exists(select 1 from public.user_organizations
                 where user_id=p_user_id and organization_id=v_org) into v_existe;

  if v_existe then
    update public.user_organizations
       set is_active=true, role_id=v_role_id,
           role_key=coalesce(role_key, case when v_is_demo then 'viewer' else 'lawyer' end),
           invited_by=v_caller
     where user_id=p_user_id and organization_id=v_org and is_active=false;

    if not found then
      return jsonb_build_object('success',false,'error','Esta pessoa já é membro ativo desta empresa.');
    end if;
  else
    insert into public.user_organizations
      (user_id, organization_id, role_id, role_key, is_active, invited_by)
    values (
      p_user_id, v_org, v_role_id,
      case when v_is_demo then 'viewer' else 'lawyer' end,
      true, v_caller
    );
  end if;

  insert into public.audit_logs
    (table_name, record_id, action, performed_by, environment, new_data, performed_at)
  values (
    'user_organizations', p_user_id::text, 'member_linked', v_caller, v_env,
    jsonb_build_object('organization_id',v_org,'role_id',v_role_id), now()
  );

  return jsonb_build_object('success',true,'user_id',p_user_id,'organization_id',v_org);
end $$;

revoke all on function public.app_unified_link_member(uuid,bigint,uuid) from public;
grant execute on function public.app_unified_link_member(uuid,bigint,uuid) to authenticated;

commit;
