-- FORWARD — Fase 3D Lote 2 RLS 4B (Administração/TEST) — 02/12/2026
-- Onda 4B: users, system_settings e audit_logs.
-- Escopo: environment='test' apenas. Produção continua intocada (flags até Lote 3).
-- NOTA: organizations NÃO entra neste lote — é catálogo global e não possui coluna
--       environment (confirmado em 26/11 e novamente em 02/12 pelo erro 42703).
--       Fica para o Lote 3, junto com o switch de produção.
-- PREPARADO, NÃO EXECUTADO.
begin;

-- 1) Backup das policies atuais das tabelas do lote.
create table if not exists public.backup_fase3d_lote2_rls_4b_test_20261202 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);
insert into public.backup_fase3d_lote2_rls_4b_test_20261202 (tabela, policyname, cmd, definicao)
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
  and p.tablename in ('users', 'system_settings', 'audit_logs')
  and not exists (
    select 1
    from public.backup_fase3d_lote2_rls_4b_test_20261202 b
    where b.tabela = p.tablename
      and b.policyname = p.policyname
      and b.cmd = p.cmd
  );

-- 2) Guarda de reaplicação.
do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L2 test crud users select','L2 test crud users insert',
        'L2 test crud users update','L2 test crud users delete',
        'L2 test crud system_settings select','L2 test crud system_settings insert',
        'L2 test crud system_settings update','L2 test crud system_settings delete',
        'L2 test crud audit_logs select','L2 test crud audit_logs delete'
      )
  ) then
    raise exception 'Abortado: policies L2 4B já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- 3) users (users.read/create/update/delete)
create policy "L2 test crud users select" on public.users as restrictive for select to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('users.read'));
create policy "L2 test crud users insert" on public.users as restrictive for insert to public
with check (coalesce(environment, 'production') <> 'test' or public.user_can('users.create'));
create policy "L2 test crud users update" on public.users as restrictive for update to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('users.update'))
with check (coalesce(environment, 'production') <> 'test' or public.user_can('users.update'));
create policy "L2 test crud users delete" on public.users as restrictive for delete to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('users.delete'));

-- 4) system_settings (leitura settings.read; escrita settings.update)
create policy "L2 test crud system_settings select" on public.system_settings as restrictive for select to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('settings.read'));
create policy "L2 test crud system_settings insert" on public.system_settings as restrictive for insert to public
with check (coalesce(environment, 'production') <> 'test' or public.user_can('settings.update'));
create policy "L2 test crud system_settings update" on public.system_settings as restrictive for update to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('settings.update'))
with check (coalesce(environment, 'production') <> 'test' or public.user_can('settings.update'));
create policy "L2 test crud system_settings delete" on public.system_settings as restrictive for delete to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('settings.update'));

-- 5) audit_logs (leitura/limpeza audit.read; INSERT intocado de propósito)
create policy "L2 test crud audit_logs select" on public.audit_logs as restrictive for select to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('audit.read'));
create policy "L2 test crud audit_logs delete" on public.audit_logs as restrictive for delete to public
using (coalesce(environment, 'production') <> 'test' or public.user_can('audit.read'));

notify pgrst, 'reload schema';
commit;
