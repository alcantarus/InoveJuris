-- FORWARD — Fase 3D Lote 2 Fix: D demo escrita aceita CRUD novo (FINANCEIRO) — 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: alinhar policies D demo escrita legadas (p5/p6) com CRUD novo
--   em installments (receivables.*) e payments (receivables.*), mesmo padrão do fix clients/contracts.
-- Não remove P0, não remove L2, não afeta produção.
--
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote2_fix_demo_escrita_fin_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote2_fix_demo_escrita_fin_20261202 (tabela, policyname, cmd, definicao)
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
  and (
    (p.tablename = 'installments' and p.policyname in ('D demo escrita parcelas insert','D demo escrita parcelas update','D demo escrita parcelas delete'))
    or (p.tablename = 'payments' and p.policyname in ('D demo escrita pagamentos insert','D demo escrita pagamentos update','D demo escrita pagamentos delete'))
  )
  and not exists (
    select 1 from public.backup_fase3d_lote2_fix_demo_escrita_fin_20261202 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

-- INSTALLMENTS (p5 legado OR receivables.*)
drop policy if exists "D demo escrita parcelas insert" on public.installments;
create policy "D demo escrita parcelas insert"
  on public.installments as restrictive for insert to public
  with check (public._rls_demo_allowed('p5') or public.user_can('receivables.create'));

drop policy if exists "D demo escrita parcelas update" on public.installments;
create policy "D demo escrita parcelas update"
  on public.installments as restrictive for update to public
  using (public._rls_demo_allowed('p5') or public.user_can('receivables.update'))
  with check (public._rls_demo_allowed('p5') or public.user_can('receivables.update'));

drop policy if exists "D demo escrita parcelas delete" on public.installments;
create policy "D demo escrita parcelas delete"
  on public.installments as restrictive for delete to public
  using (public._rls_demo_allowed('p5') or public.user_can('receivables.update'));

-- PAYMENTS (p6 legado OR receivables.*)
drop policy if exists "D demo escrita pagamentos insert" on public.payments;
create policy "D demo escrita pagamentos insert"
  on public.payments as restrictive for insert to public
  with check (public._rls_demo_allowed('p6') or public.user_can('receivables.create') or public.user_can('receivables.update'));

drop policy if exists "D demo escrita pagamentos update" on public.payments;
create policy "D demo escrita pagamentos update"
  on public.payments as restrictive for update to public
  using (public._rls_demo_allowed('p6') or public.user_can('receivables.update'))
  with check (public._rls_demo_allowed('p6') or public.user_can('receivables.update'));

drop policy if exists "D demo escrita pagamentos delete" on public.payments;
create policy "D demo escrita pagamentos delete"
  on public.payments as restrictive for delete to public
  using (public._rls_demo_allowed('p6') or public.user_can('receivables.update'));

notify pgrst, 'reload schema';

commit;
