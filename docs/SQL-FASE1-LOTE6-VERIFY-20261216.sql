-- FASE 1 LOTE 6 — VERIFY (somente leitura). Identidade, sistema e auditoria (parcial e conservador).
-- Rode ANTES e DEPOIS do FORWARD e guarde a saida (inclui NOTICEs de contagem).
-- Nenhum dado pessoal: so estrutura, policies, grants e contagens agregadas.

-- 1) Existencia, RLS, colunas organization_id/environment
select c.relname as tabela, c.relkind, c.relrowsecurity as rls_habilitada,
  exists(select 1 from information_schema.columns i where i.table_schema='public' and i.table_name=c.relname and i.column_name='organization_id') as tem_organization_id,
  exists(select 1 from information_schema.columns i where i.table_schema='public' and i.table_name=c.relname and i.column_name='environment') as tem_environment
from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
where ns.nspname='public' and c.relname in ('audit_logs','system_settings','backup_logs','login_attempts','trusted_devices','member_invites','user_organizations','organization_member_area_access','organization_member_area_grants','roles','role_permissions','user_roles','organizations','permissions','permission_aliases','geo_cache','users','user_sessions','client_onboarding_tokens','indicator_tokens') order by c.relname;

-- 2) Policies atuais
select tablename, policyname, cmd, permissive, roles, qual, with_check
from pg_policies where schemaname='public' and tablename in ('audit_logs','system_settings','backup_logs','login_attempts','trusted_devices','member_invites','user_organizations','organization_member_area_access','organization_member_area_grants','roles','role_permissions','user_roles','organizations','permissions','permission_aliases','geo_cache','users','user_sessions','client_onboarding_tokens','indicator_tokens')
order by tablename, policyname;

-- 3) Grants de anon/authenticated (esperado depois: anon=0, salvo excecao documentada)
select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privilegios
from information_schema.role_table_grants
where table_schema='public' and grantee in ('anon','authenticated') and table_name in ('audit_logs','system_settings','backup_logs','login_attempts','trusted_devices','member_invites','user_organizations','organization_member_area_access','organization_member_area_grants','roles','role_permissions','user_roles','organizations','permissions','permission_aliases','geo_cache','users','user_sessions','client_onboarding_tokens','indicator_tokens')
group by table_name, grantee order by table_name, grantee;

-- 4) FKs reais (confirma colunas de backfill antes do FORWARD)
select cl.relname as tabela, con.conname, pg_get_constraintdef(con.oid) as definicao
from pg_constraint con join pg_class cl on cl.oid=con.conrelid
where con.contype='f' and con.connamespace='public'::regnamespace
  and cl.relname in ('audit_logs','system_settings','backup_logs','login_attempts','trusted_devices','member_invites','user_organizations','organization_member_area_access','organization_member_area_grants','roles','role_permissions','user_roles','organizations','permissions','permission_aliases','geo_cache','users','user_sessions','client_onboarding_tokens','indicator_tokens')
order by 1,2;

-- 5) Contagens por environment+organization e linhas sem organizacao (NOTICE)
do $$
declare r record; r2 record; v_n bigint; v_sem bigint; v_tem_env boolean;
begin
  for r in select unnest(array['audit_logs','system_settings','backup_logs','login_attempts','trusted_devices','member_invites','user_organizations','organization_member_area_access','organization_member_area_grants','roles','role_permissions','user_roles','organizations','permissions','permission_aliases','geo_cache','users','user_sessions','client_onboarding_tokens','indicator_tokens']) as t loop
    if to_regclass('public.'||r.t) is null then
      raise notice '%: TABELA AUSENTE', r.t; continue;
    end if;
    if exists(select 1 from information_schema.columns where table_schema='public' and table_name=r.t and column_name='organization_id') then
      execute format('select count(*) from public.%I where organization_id is null', r.t) into v_sem;
      raise notice '%: sem_organization_id=%', r.t, v_sem;
      v_tem_env := exists(select 1 from information_schema.columns where table_schema='public' and table_name=r.t and column_name='environment');
      if v_tem_env then
        for r2 in execute format(
          'select environment::text as env, organization_id as org, count(*) as n from public.%I group by 1,2 order by 1,2', r.t)
        loop raise notice '%: env=% org=% n=%', r.t, coalesce(r2.env::text,'(null)'), coalesce(r2.org::text,'NULL'), r2.n; end loop;
      else
        for r2 in execute format(
          'select organization_id as org, count(*) as n from public.%I group by 1 order by 1', r.t)
        loop raise notice '%: (sem environment) org=% n=%', r.t, coalesce(r2.org::text,'NULL'), r2.n; end loop;
      end if;
    else
      execute format('select count(*) from public.%I', r.t) into v_n;
      raise notice '%: SEM coluna organization_id, total=%', r.t, v_n;
    end if;
  end loop;
end $$;

-- 6) Helpers e slugs usados neste lote (definicao versionavel + existencia)
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
  pg_get_functiondef(p.oid) as definicao
from pg_proc p where p.pronamespace='public'::regnamespace
  and p.proname in ('_tenant_claim_organization_id','_rls_environment','_rls_can_access','user_can','user_can_for')
order by p.proname;
select slug from public.permissions where slug in ('audit.read','dashboard.read','invite.create','members.manage','settings.read','settings.update','users.read') order by slug;
-- esperado: 7 linhas (audit.read, dashboard.read, invite.create, members.manage, settings.read, settings.update, users.read). Slug faltante = FORWARD aborta.
