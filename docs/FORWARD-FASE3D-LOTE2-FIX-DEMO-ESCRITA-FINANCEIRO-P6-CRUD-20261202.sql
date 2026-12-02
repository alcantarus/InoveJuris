-- FORWARD — Fase 3D Lote 2 Fix: D demo escrita financeiro p6 aceita CRUD novo — 02/12/2026
-- Alinha D demo escrita financeiro (financial_transactions) legado p6 com cashflow.create/update/delete.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote2_fix_demo_escrita_p6_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote2_fix_demo_escrita_p6_20261202 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object('schemaname',p.schemaname,'tablename',p.tablename,'policyname',p.policyname,'permissive',p.permissive,'roles',p.roles,'cmd',p.cmd,'qual',p.qual,'with_check',p.with_check)::text
from pg_policies p
where p.schemaname='public' and p.tablename='financial_transactions'
  and p.policyname in ('D demo escrita financeiro insert','D demo escrita financeiro update','D demo escrita financeiro delete')
  and not exists (select 1 from public.backup_fase3d_lote2_fix_demo_escrita_p6_20261202 b where b.tabela=p.tablename and b.policyname=p.policyname and b.cmd=p.cmd);

drop policy if exists "D demo escrita financeiro insert" on public.financial_transactions;
create policy "D demo escrita financeiro insert" on public.financial_transactions as restrictive for insert to public
  with check (public._rls_demo_allowed('p6') or public.user_can('cashflow.create'));

drop policy if exists "D demo escrita financeiro update" on public.financial_transactions;
create policy "D demo escrita financeiro update" on public.financial_transactions as restrictive for update to public
  using (public._rls_demo_allowed('p6') or public.user_can('cashflow.update'))
  with check (public._rls_demo_allowed('p6') or public.user_can('cashflow.update'));

drop policy if exists "D demo escrita financeiro delete" on public.financial_transactions;
create policy "D demo escrita financeiro delete" on public.financial_transactions as restrictive for delete to public
  using (public._rls_demo_allowed('p6') or public.user_can('cashflow.delete'));

notify pgrst, 'reload schema';
commit;
