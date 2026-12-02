-- FORWARD — Fase 3D Lote 2 Piloto RLS restritiva FINANCEIRO (TEST/HOMOLOGAÇÃO) — 02/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Objetivo: policies AS RESTRICTIVE CRUD nas tabelas piloto financeiras
--   installments, payments — ESCOPADAS a environment='test'.
--   Produção NÃO é afetada.
--
-- O que muda: 6 policies RESTRICTIVE (3 por tabela: SELECT/INSERT/UPDATE).
--   DELETE omitido: não existe chave receivables.delete no catálogo CRUD atual.
-- O que NÃO muda: P0, D demo existentes, dados, grants, funções, produção.
-- Para desfazer: ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-FINANCEIRO-TEST-20261202.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote2_piloto_rls_fin_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote2_piloto_rls_fin_20261202 (tabela, policyname, cmd, definicao)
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
  and p.tablename in ('installments', 'payments')
  and not exists (
    select 1 from public.backup_fase3d_lote2_piloto_rls_fin_20261202 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$
begin
  if exists (
    select 1 from pg_policies
     where schemaname='public'
       and policyname in (
         'L2 test crud installments select','L2 test crud installments insert','L2 test crud installments update',
         'L2 test crud payments select','L2 test crud payments insert','L2 test crud payments update'
       )
  ) then
    raise exception 'Abortado: policies L2 financeiro já existem. Rode o ROLLBACK antes de reaplicar.';
  end if;
end
$guard$;

-- =========================
-- INSTALLMENTS (receivables.*)
-- =========================
create policy "L2 test crud installments select"
  on public.installments
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.read')
  );

create policy "L2 test crud installments insert"
  on public.installments
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.create')
  );

create policy "L2 test crud installments update"
  on public.installments
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.update')
  )
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.update')
  );

-- =========================
-- PAYMENTS (receivables.*)
-- =========================
create policy "L2 test crud payments select"
  on public.payments
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.read')
  );

create policy "L2 test crud payments insert"
  on public.payments
  as restrictive
  for insert
  to public
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.create')
    or public.user_can('receivables.update')
  );

create policy "L2 test crud payments update"
  on public.payments
  as restrictive
  for update
  to public
  using (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.update')
  )
  with check (
    coalesce(environment, 'production') <> 'test'
    or public.user_can('receivables.update')
  );

notify pgrst, 'reload schema';

commit;
