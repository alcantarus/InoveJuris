-- FORWARD — Fase 3D Lote 2 Piloto RLS restritiva CASHFLOW (TEST/HOMOLOGAÇÃO) — 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: policies AS RESTRICTIVE CRUD em financial_transactions, bank_accounts,
--   financial_categories — ESCOPADAS a environment='test'. Produção NÃO afetada.
-- Depende de: cashflow.create/update/delete existirem no catálogo (FORWARD-CASHFLOW-CRUD-KEYS-20261202).
--
-- O que muda: 9 policies RESTRICTIVE (3 tabelas x select/insert/update). DELETE coberto onde aplicável.
-- O que NÃO muda: P0, D demo existentes, dados, grants, funções, produção.
-- Para desfazer: ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-CASHFLOW-TEST-20261202.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote2_piloto_rls_cashflow_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote2_piloto_rls_cashflow_20261202 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object('schemaname',p.schemaname,'tablename',p.tablename,'policyname',p.policyname,'permissive',p.permissive,'roles',p.roles,'cmd',p.cmd,'qual',p.qual,'with_check',p.with_check)::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('financial_transactions','bank_accounts','financial_categories')
  and not exists (
    select 1 from public.backup_fase3d_lote2_piloto_rls_cashflow_20261202 b
     where b.tabela=p.tablename and b.policyname=p.policyname and b.cmd=p.cmd
  );

do $guard$
begin
  if exists (
    select 1 from pg_policies where schemaname='public' and policyname in (
      'L2 test crud fin_tx select','L2 test crud fin_tx insert','L2 test crud fin_tx update','L2 test crud fin_tx delete',
      'L2 test crud bank_accounts select','L2 test crud bank_accounts insert','L2 test crud bank_accounts update','L2 test crud bank_accounts delete',
      'L2 test crud fin_cat select','L2 test crud fin_cat insert','L2 test crud fin_cat update','L2 test crud fin_cat delete'
    )
  ) then raise exception 'Abortado: policies L2 cashflow já existem. Rode ROLLBACK antes de reaplicar.'; end if;
end $guard$;

-- financial_transactions
create policy "L2 test crud fin_tx select" on public.financial_transactions as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.read'));
create policy "L2 test crud fin_tx insert" on public.financial_transactions as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.create'));
create policy "L2 test crud fin_tx update" on public.financial_transactions as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.update'));
create policy "L2 test crud fin_tx delete" on public.financial_transactions as restrictive for delete to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.delete'));

-- bank_accounts
create policy "L2 test crud bank_accounts select" on public.bank_accounts as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.read'));
create policy "L2 test crud bank_accounts insert" on public.bank_accounts as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.create'));
create policy "L2 test crud bank_accounts update" on public.bank_accounts as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.update'));
create policy "L2 test crud bank_accounts delete" on public.bank_accounts as restrictive for delete to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.delete'));

-- financial_categories
create policy "L2 test crud fin_cat select" on public.financial_categories as restrictive for select to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.read'));
create policy "L2 test crud fin_cat insert" on public.financial_categories as restrictive for insert to public
with check (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.create'));
create policy "L2 test crud fin_cat update" on public.financial_categories as restrictive for update to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.update'))
with check (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.update'));
create policy "L2 test crud fin_cat delete" on public.financial_categories as restrictive for delete to public
using (coalesce(environment,'production') <> 'test' or public.user_can('cashflow.delete'));

notify pgrst, 'reload schema';
commit;
