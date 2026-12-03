-- FORWARD — Fase 3D Lote 3: RLS desenho próprio PRODUÇÃO - organizations — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- organizations é tabela GLOBAL (sem coluna environment). Desenho próprio:
--   - SELECT: superadmin OU organização da claim (organization_id) OU is_demo=true.
--     Mantém preflight JWT (lib/jwt.ts lê organizations?select=id&limit=1 com token).
--   - INSERT/UPDATE/DELETE: somente superadmin via RLS direta.
--     Escritas reais do app passam por RPCs SECURITY DEFINER/service_role (bypass RLS).
--
-- Diagnóstico 03/12/2026: RLS enabled, policy P0 somente leitura (PERMISSIVE SELECT
-- _rls_can_access(NULL) para anon,authenticated); anon_select=false, auth_select=true.
-- Este FORWARD adiciona GRANT SELECT para anon,authenticated (necessário ao preflight).
--
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_organizations_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_organizations_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename = 'organizations'
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_organizations_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

-- Preflight JWT usa apikey anon + Bearer token; garantir SELECT para anon/authenticated.
grant select on public.organizations to anon, authenticated;

-- Remover policy antiga
drop policy if exists "P0 somente leitura" on public.organizations;

-- SELECT: própria org (claim), ou demo, ou superadmin
create policy "L3 prod organizations select" on public.organizations
  as permissive for select to anon, authenticated
  using (
    public._rls_is_superadmin()
    or coalesce(is_demo, false) = true
    or id::text = coalesce(public._rls_claims()->>'organization_id', '')
  );

-- Escrita direta bloqueada para anon/authenticated (service_role bypassa RLS; RPCs SECURITY DEFINER ok)
create policy "L3 prod organizations insert" on public.organizations
  as restrictive for insert to anon, authenticated
  with check (public._rls_is_superadmin());

create policy "L3 prod organizations update" on public.organizations
  as restrictive for update to anon, authenticated
  using (public._rls_is_superadmin())
  with check (public._rls_is_superadmin());

create policy "L3 prod organizations delete" on public.organizations
  as restrictive for delete to anon, authenticated
  using (public._rls_is_superadmin());

notify pgrst, 'reload schema';

commit;