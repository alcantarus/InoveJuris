-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 4B (Admin) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 4B: users, system_settings, audit_logs.
-- Escopo: environment='production'. Test NÃO afetado.
-- organizations NÃO entra (catálogo global, sem coluna environment).
--
-- Diferença vs 4B test: audit_logs.delete usa audit.delete (chave granular 20261203),
-- não audit.read.
--
-- O que muda: 10 policies RESTRICTIVE.
-- O que NÃO muda: P0, policies de test, dados, grants, funções.
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-RLS-ONDA4B-ADMIN-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda4b_admin_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda4b_admin_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('users', 'system_settings', 'audit_logs')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda4b_admin_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud users select','L3 prod crud users insert',
        'L3 prod crud users update','L3 prod crud users delete',
        'L3 prod crud system_settings select','L3 prod crud system_settings insert',
        'L3 prod crud system_settings update','L3 prod crud system_settings delete',
        'L3 prod crud audit_logs select','L3 prod crud audit_logs delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod 4B admin já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- users (users.read/create/update/delete)
create policy "L3 prod crud users select" on public.users as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('users.read'));
create policy "L3 prod crud users insert" on public.users as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('users.create'));
create policy "L3 prod crud users update" on public.users as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('users.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('users.update'));
create policy "L3 prod crud users delete" on public.users as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('users.delete'));

-- system_settings (leitura settings.read; escrita settings.update)
create policy "L3 prod crud system_settings select" on public.system_settings as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.read'));
create policy "L3 prod crud system_settings insert" on public.system_settings as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud system_settings update" on public.system_settings as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));
create policy "L3 prod crud system_settings delete" on public.system_settings as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('settings.update'));

-- audit_logs (leitura audit.read; limpeza audit.delete; INSERT intocado de propósito)
create policy "L3 prod crud audit_logs select" on public.audit_logs as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('audit.read'));
create policy "L3 prod crud audit_logs delete" on public.audit_logs as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('audit.delete'));

notify pgrst, 'reload schema';

commit;
