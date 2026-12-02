-- FORWARD — Fase 3D Lote 2 Fix: D demo escrita aceita CRUD novo (20261202)
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Diagnóstico (Etapa 6, Heitor/heitor@gmail.com, user 80, org demo test cf4c416b):
--   UPDATE em clients retornou 0 linhas sem erro. Causa: duas policies RESTRICTIVE
--   ANDadas no UPDATE de clients:
--     - L2 test crud clients update: exige user_can('clients.update') — Heitor TEM ✅
--     - D demo escrita clientes update: exige _rls_demo_allowed('p5') legado — Heitor NÃO TEM ❌
--   Resultado: bloqueio mesmo com permissão CRUD nova correta.
--
-- Objetivo: nas policies D demo escrita de clients/contracts, aceitar o CRUD novo
--   (user_can) como alternativa ao legado p5, preservando compatibilidade.
--   Não remove P0, não remove L2, não afeta produção (policies já são de demo/escrita).
--
-- O que muda: 6 policies RESTRICTIVE recriadas com OR user_can('<modulo>.<acao>').
-- O que NÃO muda: P0, L2, dados, grants, funções, leitura (p2), outras tabelas.
-- Para desfazer: ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote2_fix_demo_escrita_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote2_fix_demo_escrita_20261202 (tabela, policyname, cmd, definicao)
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
  and p.tablename in ('clients', 'contracts')
  and p.policyname in (
    'D demo escrita clientes insert',
    'D demo escrita clientes update',
    'D demo escrita clientes delete',
    'D demo escrita contratos insert',
    'D demo escrita contratos update',
    'D demo escrita contratos delete'
  )
  and not exists (
    select 1 from public.backup_fase3d_lote2_fix_demo_escrita_20261202 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

-- =========================
-- CLIENTS (legado p5 OR CRUD novo)
-- =========================
drop policy if exists "D demo escrita clientes insert" on public.clients;
create policy "D demo escrita clientes insert"
  on public.clients
  as restrictive
  for insert
  to public
  with check (public._rls_demo_allowed('p5') or public.user_can('clients.create'));

drop policy if exists "D demo escrita clientes update" on public.clients;
create policy "D demo escrita clientes update"
  on public.clients
  as restrictive
  for update
  to public
  using (public._rls_demo_allowed('p5') or public.user_can('clients.update'))
  with check (public._rls_demo_allowed('p5') or public.user_can('clients.update'));

drop policy if exists "D demo escrita clientes delete" on public.clients;
create policy "D demo escrita clientes delete"
  on public.clients
  as restrictive
  for delete
  to public
  using (public._rls_demo_allowed('p5') or public.user_can('clients.delete'));

-- =========================
-- CONTRACTS (legado p5 OR CRUD novo)
-- =========================
drop policy if exists "D demo escrita contratos insert" on public.contracts;
create policy "D demo escrita contratos insert"
  on public.contracts
  as restrictive
  for insert
  to public
  with check (public._rls_demo_allowed('p5') or public.user_can('contracts.create'));

drop policy if exists "D demo escrita contratos update" on public.contracts;
create policy "D demo escrita contratos update"
  on public.contracts
  as restrictive
  for update
  to public
  using (public._rls_demo_allowed('p5') or public.user_can('contracts.update'))
  with check (public._rls_demo_allowed('p5') or public.user_can('contracts.update'));

drop policy if exists "D demo escrita contratos delete" on public.contracts;
create policy "D demo escrita contratos delete"
  on public.contracts
  as restrictive
  for delete
  to public
  using (public._rls_demo_allowed('p5') or public.user_can('contracts.delete'));

notify pgrst, 'reload schema';

commit;
