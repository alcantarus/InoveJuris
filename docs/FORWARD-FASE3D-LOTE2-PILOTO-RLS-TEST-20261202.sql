-- FORWARD — Fase 3D Lote 2 Piloto RLS restritiva (TEST/HOMOLOGAÇÃO) — 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: adicionar policies AS RESTRICTIVE CRUD nas tabelas piloto
--   clients, contracts, processes — ESCOPADAS a environment='test'.
--   Produção NÃO é afetada (policy passa quando environment <> 'test').
--
-- O que muda:
--   - 12 policies RESTRICTIVE (4 por tabela: SELECT/INSERT/UPDATE/DELETE)
--   - Cada policy: em test exige public.user_can('<modulo>.<acao>');
--     fora de test retorna true (sem impacto em produção).
--   - Bypass de segurança para links públicos/portal/superadmin já coberto por
--     user_can (superadmin) e por escape de access token/portal.
--
-- O que NÃO muda: P0, D demo existentes, dados, grants, funções, produção.
-- Para desfazer: ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-TEST-20261202.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote2_piloto_rls_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

-- Backup: snapshot das policies atuais das tabelas piloto
insert into public.backup_fase3d_lote2_piloto_rls_20261202 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname,
         'tablename', p.tablename,
         'policyname', p.policyname,
         'permissive', p.permissive,
         'roles', p.roles,
         'cmd', p.cmd,
         'qual', p.qual,
         'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('clients', 'contracts', 'processes')
  and not exists (
    select 1 from public.backup_fase3d_lote2_piloto_rls_20261202 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

-- Guard: não criar se já existirem (idempotência segura)
do $guard$
begin
  if exists (
    select 1 from pg_policies
     where schemaname='public'
       and policyname in (
         'L2 test crud clients select','L2 test crud clients insert','L2 test crud clients update','L2 test crud clients delete',
         'L2 test crud contracts select','L2 test crud contracts insert','L2 test crud contracts update','L2 test crud contracts delete',
         'L2 test crud processes select','L2 test crud processes insert','L2 test crud processes update','L2 test crud processes delete'
       )
  ) then
    raise exception 'Abortado: policies L2 já existem. Rode o ROLLBACK antes de reaplicar.';
  end if;
end
$guard$;

-- =========================
-- CLIENTS
-- =========================
create policy "L2 test crud clients select"
  on public.clients
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public._rls_access_token() is not null
    or public._rls_portal_indicator_id() is not null
    or public.user_can('clients.read')
  );

create policy "L2 test crud clients insert"
  on public.clients
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'test'
    or public._rls_access_token() is not null
    or public.user_can('clients.create')
  );

create policy "L2 test crud clients update"
  on public.clients
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public._rls_access_token() is not null
    or public.user_can('clients.update')
  )
  with check (
    coalesce(environment, 'production') <> 'test'
    or public._rls_access_token() is not null
    or public.user_can('clients.update')
  );

create policy "L2 test crud clients delete"
  on public.clients
  as restrictive
  for delete
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('clients.delete')
  );

-- =========================
-- CONTRACTS
-- =========================
create policy "L2 test crud contracts select"
  on public.contracts
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public._rls_portal_indicator_id() is not null
    or public.user_can('contracts.read')
  );

create policy "L2 test crud contracts insert"
  on public.contracts
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('contracts.create')
  );

create policy "L2 test crud contracts update"
  on public.contracts
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('contracts.update')
  )
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('contracts.update')
  );

create policy "L2 test crud contracts delete"
  on public.contracts
  as restrictive
  for delete
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('contracts.delete')
  );

-- =========================
-- PROCESSES
-- =========================
create policy "L2 test crud processes select"
  on public.processes
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('processes.read')
  );

create policy "L2 test crud processes insert"
  on public.processes
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('processes.create')
  );

create policy "L2 test crud processes update"
  on public.processes
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('processes.update')
  )
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('processes.update')
  );

create policy "L2 test crud processes delete"
  on public.processes
  as restrictive
  for delete
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('processes.delete')
  );

notify pgrst, 'reload schema';

commit;