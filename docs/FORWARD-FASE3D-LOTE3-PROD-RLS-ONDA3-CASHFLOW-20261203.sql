-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 3 Cashflow — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: policies AS RESTRICTIVE CRUD em financial_transactions,
--   bank_accounts, financial_categories — ESCOPADAS a environment='production'.
--
-- O que muda: 12 policies RESTRICTIVE (4 por tabela).
-- O que NÃO muda: P0, policies de test, dados, grants, funções.
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-RLS-ONDA3-CASHFLOW-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda3_cashflow_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda3_cashflow_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('financial_transactions', 'bank_accounts', 'financial_categories')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda3_cashflow_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$
begin
  if exists (
    select 1 from pg_policies where schemaname='public' and policyname in (
      'L3 prod crud fin_tx select','L3 prod crud fin_tx insert','L3 prod crud fin_tx update','L3 prod crud fin_tx delete',
      'L3 prod crud bank_accounts select','L3 prod crud bank_accounts insert','L3 prod crud bank_accounts update','L3 prod crud bank_accounts delete',
      'L3 prod crud fin_cat select','L3 prod crud fin_cat insert','L3 prod crud fin_cat update','L3 prod crud fin_cat delete'
    )
  ) then
    raise exception 'Abortado: policies L3 prod onda 3 cashflow já existem. Rode o ROLLBACK antes de reaplicar.';
  end if;
end
$guard$;

-- financial_transactions
create policy "L3 prod crud fin_tx select" on public.financial_transactions as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.read'));
create policy "L3 prod crud fin_tx insert" on public.financial_transactions as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.create'));
create policy "L3 prod crud fin_tx update" on public.financial_transactions as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.update'));
create policy "L3 prod crud fin_tx delete" on public.financial_transactions as restrictive for delete to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.delete'));

-- bank_accounts
create policy "L3 prod crud bank_accounts select" on public.bank_accounts as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.read'));
create policy "L3 prod crud bank_accounts insert" on public.bank_accounts as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.create'));
create policy "L3 prod crud bank_accounts update" on public.bank_accounts as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.update'));
create policy "L3 prod crud bank_accounts delete" on public.bank_accounts as restrictive for delete to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.delete'));

-- financial_categories
create policy "L3 prod crud fin_cat select" on public.financial_categories as restrictive for select to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.read'));
create policy "L3 prod crud fin_cat insert" on public.financial_categories as restrictive for insert to public
  with check (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.create'));
create policy "L3 prod crud fin_cat update" on public.financial_categories as restrictive for update to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.update'))
  with check (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.update'));
create policy "L3 prod crud fin_cat delete" on public.financial_categories as restrictive for delete to public
  using (coalesce(environment,'production') <> 'production' or public.user_can('cashflow.delete'));

notify pgrst, 'reload schema';

commit;
