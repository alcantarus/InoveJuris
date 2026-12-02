-- FORWARD — Ajuste L2/D demo fin_tx insert para recebimentos via receivables (20261202)
-- Motivo: recebimento (receivables.create/update) gera financial_transactions; L2/p6 exigiam cashflow.create.
begin;
create table if not exists public.backup_fix_fin_tx_receivables_20261202 (
  id bigserial primary key, capturado_em timestamptz not null default now(),
  tabela text, policyname text, cmd text, definicao text
);
insert into public.backup_fix_fin_tx_receivables_20261202 (tabela,policyname,cmd,definicao)
select p.tablename,p.policyname,p.cmd,
  jsonb_build_object('qual',p.qual,'with_check',p.with_check,'permissive',p.permissive,'roles',p.roles)::text
from pg_policies p
where p.schemaname='public' and p.tablename='financial_transactions'
  and p.policyname in ('L2 test crud fin_tx insert','D demo escrita financeiro insert')
  and not exists (select 1 from public.backup_fix_fin_tx_receivables_20261202 b where b.policyname=p.policyname and b.cmd=p.cmd);

drop policy if exists "L2 test crud fin_tx insert" on public.financial_transactions;
create policy "L2 test crud fin_tx insert" on public.financial_transactions as restrictive for insert to public
with check (
  coalesce(environment,'production') <> 'test'
  or public.user_can('cashflow.create')
  or public.user_can('receivables.create')
  or public.user_can('receivables.update')
);

drop policy if exists "D demo escrita financeiro insert" on public.financial_transactions;
create policy "D demo escrita financeiro insert" on public.financial_transactions as restrictive for insert to public
with check (
  public._rls_demo_allowed('p6')
  or public.user_can('cashflow.create')
  or public.user_can('receivables.create')
  or public.user_can('receivables.update')
);

notify pgrst,'reload schema';
commit;
