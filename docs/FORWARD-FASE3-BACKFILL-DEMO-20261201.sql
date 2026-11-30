-- FORWARD — FASE 3, PARTE 2: backfill da HOMOLOGACAO. 01/12/2026
-- REGRA PERMANENTE: banco unico; production/test sao valores de environment.
--
-- Regra que este script grava, para CADA membro ativo da organizacao demo:
--     acesso efetivo  ==  aliases CRUD das 12 chaves concedidas (p1..p12)
--
-- Isso e o que a RLS da homologacao JA faz hoje (private.user_demo_permission).
-- O backfill coloca o CRUD no mesmo lugar, para a troca de helper nao mudar
-- nada. O menu passa a mostrar o que a RLS sempre liberou (corrige o bug).
--
-- O que muda: linhas em user_permission_overrides, SOMENTE na organizacao demo.
-- O que NAO muda: producao, flags, demo_permissions, policies, menus.
-- BACKUP: public.backup_fase3_overrides_20261201 (copia integral do estado atual).
-- Para desfazer: ROLLBACK-FASE3-BACKFILL-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

do $guard$
declare v integer;
begin
  select count(*) into v
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'user_permissions_for';
  if v <> 1 then
    raise exception 'Abortado: execute antes FORWARD-FASE3-HELPERS.';
  end if;
end
$guard$;

-- Backup integral dos overrides da demo (nunca sobrescreve um backup existente)
create table if not exists public.backup_fase3_overrides_20261201
  (like public.user_permission_overrides);

do $bkp$
declare v_demo uuid;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  if v_demo is null then raise exception 'Abortado: organizacao demo nao encontrada.'; end if;

  if not exists (select 1 from public.backup_fase3_overrides_20261201) then
    insert into public.backup_fase3_overrides_20261201
    select * from public.user_permission_overrides where organization_id = v_demo;
  end if;
end
$bkp$;

do $backfill$
declare
  v_demo uuid;
  v_pessoa record;
  v_desejado text[];
  v_role text[];
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;

  for v_pessoa in
    select distinct u.id, u.name
      from public.users u
      join public.user_organizations uo
        on uo.user_id = u.id
       and uo.organization_id = v_demo
       and uo.is_active
     order by u.name
  loop
    -- desejado: aliases das chaves legadas concedidas na demo
    select coalesce(array_agg(distinct a.new_slug), '{}'::text[])
      into v_desejado
      from public.demo_permissions dp
      join public.permission_aliases a on a.legacy_slug = dp.permission_key
     where dp.user_id = v_pessoa.id
       and dp.organization_id = v_demo;

    -- o que o perfil do vinculo concede (precisa ser negado se estiver fora)
    select coalesce(array_agg(distinct p.slug), '{}'::text[])
      into v_role
      from public.user_organizations uo
      join public.role_permissions rp on rp.role_id = uo.role_id
      join public.permissions p on p.id = rp.permission_id
     where uo.user_id = v_pessoa.id
       and uo.organization_id = v_demo
       and uo.is_active;

    delete from public.user_permission_overrides o
     where o.user_id = v_pessoa.id and o.organization_id = v_demo;

    insert into public.user_permission_overrides
      (user_id, organization_id, permission_slug, allow, reason)
    select v_pessoa.id, v_demo, k, true, 'backfill fase 3 (demo)'
      from unnest(v_desejado) k
    union all
    select v_pessoa.id, v_demo, k, false, 'backfill fase 3 (demo)'
      from unnest(v_role) k
     where not (k = any (v_desejado));
  end loop;
end
$backfill$;

notify pgrst, 'reload schema';

commit;
