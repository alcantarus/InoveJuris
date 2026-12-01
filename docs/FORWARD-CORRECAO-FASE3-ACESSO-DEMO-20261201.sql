-- FORWARD — Correcao Fase 3: acesso demo padrao para viewers (01/12/2026)
-- PREPARADO, NAO EXECUTADO. Executar no SQL Editor do Supabase.
--
-- Decisao confirmada pelo usuario:
--   - Aplicar o conjunto CRUD efetivo da Demonstração (28 slugs) para:
--       Jullya (anderson123@gmail.com), Heitor (heitor@gmail.com), Demonstração (demo@demo.com)
--   - Marcos Macêdo (marcos@gmail.com) MANTEM como está (sem alterar overrides).
--   - Superadmins (is_superadmin=true) NAO sao afetados.
--   - Apenas org demo: InoveJuris Demonstração (cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd).
--
-- O que muda: user_permission_overrides na demo para os 3 usuarios alvo.
-- O que NAO muda: Marcos, superadmins, producao, policies, demo_permissions,
--   role_id/role_key, outras orgs.
--
-- Backup: public.backup_correcao_fase3_acesso_demo_20261201 (overrides da demo
--   no momento da execucao; so insere se vazio).
-- Rollback: ROLLBACK-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql

begin;

do $guard$
declare v_demo uuid; v_n int;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  if v_demo is null then raise exception 'Abortado: organizacao demo nao encontrada.'; end if;
  if v_demo <> 'cf4c416b-f28b-4c1e-b4dc-a5f723f09ecd'::uuid then
    raise exception 'Abortado: org demo inesperada: %', v_demo;
  end if;
  select count(*) into v_n
    from public.users u
    join public.user_organizations uo on uo.user_id=u.id and uo.organization_id=v_demo and uo.is_active
   where lower(u.email) in ('demo@demo.com','heitor@gmail.com','anderson123@gmail.com');
  if v_n <> 3 then
    raise exception 'Abortado: esperava 3 usuarios alvo ativos na demo, encontrei %.', v_n;
  end if;
end
$guard$;

-- Backup integral dos overrides da demo (nao sobrescreve backup existente)
create table if not exists public.backup_correcao_fase3_acesso_demo_20261201
  (like public.user_permission_overrides);

do $bkp$
declare v_demo uuid;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  if not exists (select 1 from public.backup_correcao_fase3_acesso_demo_20261201) then
    insert into public.backup_correcao_fase3_acesso_demo_20261201
    select * from public.user_permission_overrides where organization_id = v_demo;
  end if;
end
$bkp$;

do $apply$
declare
  v_demo uuid;
  v_expected text[] := array[
    'calendario.create','calendario.read','calendario.update',
    'clients.create','clients.delete','clients.read','clients.update',
    'dashboard.read',
    'documents.create','documents.delete','documents.read','documents.update',
    'lawyers.create','lawyers.delete','lawyers.read','lawyers.update',
    'leads.create','leads.read','leads.update',
    'processes.create','processes.delete','processes.read','processes.update',
    'publicacoes.create','publicacoes.read','publicacoes.update',
    'reports.create','reports.read'
  ]::text[];
  v_target record;
  v_role text[];
  v_key text;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;

  -- valida slugs
  foreach v_key in array v_expected loop
    if not exists (select 1 from public.permissions where slug = v_key) then
      raise exception 'Abortado: permissao desconhecida: %', v_key;
    end if;
  end loop;

  for v_target in
    select distinct u.id, u.email, u.name
      from public.users u
      join public.user_organizations uo on uo.user_id=u.id and uo.organization_id=v_demo and uo.is_active
     where lower(u.email) in ('demo@demo.com','heitor@gmail.com','anderson123@gmail.com')
       and not coalesce(u.is_superadmin,false)
  loop
    select coalesce(array_agg(distinct p.slug), '{}'::text[])
      into v_role
      from public.user_organizations uo
      join public.role_permissions rp on rp.role_id = uo.role_id
      join public.permissions p on p.id = rp.permission_id
     where uo.user_id = v_target.id
       and uo.organization_id = v_demo
       and uo.is_active;

    delete from public.user_permission_overrides
     where user_id = v_target.id and organization_id = v_demo;

    insert into public.user_permission_overrides
      (user_id, organization_id, permission_slug, allow, reason)
    select v_target.id, v_demo, k, true, 'correcao fase 3 acesso demo padrao 20261201'
      from unnest(v_expected) k
    union all
    select v_target.id, v_demo, k, false, 'correcao fase 3 acesso demo padrao 20261201'
      from unnest(v_role) k
     where not (k = any(v_expected));
  end loop;
end
$apply$;

notify pgrst, 'reload schema';

commit;