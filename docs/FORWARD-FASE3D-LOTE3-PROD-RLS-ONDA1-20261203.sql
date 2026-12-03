-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 1 — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: adicionar policies AS RESTRICTIVE CRUD nas tabelas piloto de
--   produção: clients, contracts, processes — ESCOPADAS a environment='production'.
--   Homologação (test) NÃO é afetada (policy passa quando environment <> 'production').
--
-- Pré-requisitos:
--   - PERMISSIONS_MODE=crud em produção (corte já executado) ou shadow/flags com
--     entendimento de que RLS AS RESTRICTIVE exigirá user_can() em prod.
--   - Matriz de perfis produção OK e paridade granular verificada.
--   - Service role bypassa RLS; rotas sensíveis já devem ter serverCan().
--
-- O que muda:
--   - 12 policies RESTRICTIVE (4 por tabela: SELECT/INSERT/UPDATE/DELETE)
--   - Em produção exige public.user_can('<modulo>.<acao>');
--     fora de produção retorna true (sem impacto em test).
--   - Bypasses de access token/portal preservados como no piloto test.
--
-- O que NÃO muda: P0, policies de test, dados, grants, funções.
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-RLS-ONDA1-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda1_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

-- Backup: snapshot das policies atuais das tabelas piloto
insert into public.backup_fase3d_lote3_prod_rls_onda1_20261203 (tabela, policyname, cmd, definicao)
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
    select 1 from public.backup_fase3d_lote3_prod_rls_onda1_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

-- Guard: não criar se já existirem (idempotência segura)
do $guard$
begin
  if exists (
    select 1 from pg_policies
     where schemaname='public'
       and policyname in (
         'L3 prod crud clients select','L3 prod crud clients insert','L3 prod crud clients update','L3 prod crud clients delete',
         'L3 prod crud contracts select','L3 prod crud contracts insert','L3 prod crud contracts update','L3 prod crud contracts delete',
         'L3 prod crud processes select','L3 prod crud processes insert','L3 prod crud processes update','L3 prod crud processes delete'
       )
  ) then
    raise exception 'Abortado: policies L3 prod onda 1 já existem. Rode o ROLLBACK antes de reaplicar.';
  end if;
end
$guard$;

-- =========================
-- CLIENTS
-- =========================
create policy "L3 prod crud clients select"
  on public.clients
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public._rls_access_token() is not null
    or public._rls_portal_indicator_id() is not null
    or public.user_can('clients.read')
  );

create policy "L3 prod crud clients insert"
  on public.clients
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public._rls_access_token() is not null
    or public.user_can('clients.create')
  );

create policy "L3 prod crud clients update"
  on public.clients
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public._rls_access_token() is not null
    or public.user_can('clients.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public._rls_access_token() is not null
    or public.user_can('clients.update')
  );

create policy "L3 prod crud clients delete"
  on public.clients
  as restrictive
  for delete
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('clients.delete')
  );

-- =========================
-- CONTRACTS
-- =========================
create policy "L3 prod crud contracts select"
  on public.contracts
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public._rls_portal_indicator_id() is not null
    or public.user_can('contracts.read')
  );

create policy "L3 prod crud contracts insert"
  on public.contracts
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('contracts.create')
  );

create policy "L3 prod crud contracts update"
  on public.contracts
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('contracts.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('contracts.update')
  );

create policy "L3 prod crud contracts delete"
  on public.contracts
  as restrictive
  for delete
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('contracts.delete')
  );

-- =========================
-- PROCESSES
-- =========================
create policy "L3 prod crud processes select"
  on public.processes
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('processes.read')
  );

create policy "L3 prod crud processes insert"
  on public.processes
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('processes.create')
  );

create policy "L3 prod crud processes update"
  on public.processes
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('processes.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('processes.update')
  );

create policy "L3 prod crud processes delete"
  on public.processes
  as restrictive
  for delete
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('processes.delete')
  );

notify pgrst, 'reload schema';

commit;
