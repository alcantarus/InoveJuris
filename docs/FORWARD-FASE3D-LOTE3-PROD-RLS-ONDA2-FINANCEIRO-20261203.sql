-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 2 Financeiro — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: policies AS RESTRICTIVE CRUD em installments, payments
--   — ESCOPADAS a environment='production'. Test NÃO afetado.
--
-- O que muda: 6 policies RESTRICTIVE (3 por tabela).
-- O que NÃO muda: P0, policies de test, dados, grants, funções.
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-RLS-ONDA2-FINANCEIRO-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda2_fin_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda2_fin_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('installments', 'payments')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda2_fin_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$
begin
  if exists (
    select 1 from pg_policies
     where schemaname='public'
       and policyname in (
         'L3 prod crud installments select','L3 prod crud installments insert','L3 prod crud installments update',
         'L3 prod crud payments select','L3 prod crud payments insert','L3 prod crud payments update'
       )
  ) then
    raise exception 'Abortado: policies L3 prod onda 2 financeiro já existem. Rode o ROLLBACK antes de reaplicar.';
  end if;
end
$guard$;

-- =========================
-- INSTALLMENTS (receivables.*)
-- =========================
create policy "L3 prod crud installments select"
  on public.installments
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.read')
  );

create policy "L3 prod crud installments insert"
  on public.installments
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.create')
  );

create policy "L3 prod crud installments update"
  on public.installments
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.update')
  );

-- =========================
-- PAYMENTS (receivables.*)
-- =========================
create policy "L3 prod crud payments select"
  on public.payments
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.read')
  );

create policy "L3 prod crud payments insert"
  on public.payments
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.create')
    or public.user_can('receivables.update')
  );

create policy "L3 prod crud payments update"
  on public.payments
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.update')
  );

notify pgrst, 'reload schema';

commit;
