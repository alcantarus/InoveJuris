-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6H (Auth sensível) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6H (desenho conservador):
--   - login_attempts, trusted_devices, user_sessions
--   - Leitura: superadmin ou settings.read (auditoria/admin). Escrita: superadmin.
--   - Rotas server-side usam service_role (bypassa RLS) para fluxos de auth.
--
-- ATENÇÃO: validar login/sessão/dispositivos confiáveis após aplicar.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6h_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6h_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('login_attempts', 'trusted_devices', 'user_sessions')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6h_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud login_attempts select','L3 prod crud login_attempts insert','L3 prod crud login_attempts update','L3 prod crud login_attempts delete',
        'L3 prod crud trusted_devices select','L3 prod crud trusted_devices insert','L3 prod crud trusted_devices update','L3 prod crud trusted_devices delete',
        'L3 prod crud user_sessions select','L3 prod crud user_sessions insert','L3 prod crud user_sessions update','L3 prod crud user_sessions delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6H já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- login_attempts
create policy "L3 prod crud login_attempts select" on public.login_attempts as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin() or public.user_can('settings.read'));
create policy "L3 prod crud login_attempts insert" on public.login_attempts as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());
create policy "L3 prod crud login_attempts update" on public.login_attempts as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin())
  with check (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());
create policy "L3 prod crud login_attempts delete" on public.login_attempts as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());

-- trusted_devices
create policy "L3 prod crud trusted_devices select" on public.trusted_devices as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin() or public.user_can('settings.read'));
create policy "L3 prod crud trusted_devices insert" on public.trusted_devices as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());
create policy "L3 prod crud trusted_devices update" on public.trusted_devices as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin())
  with check (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());
create policy "L3 prod crud trusted_devices delete" on public.trusted_devices as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());

-- user_sessions
create policy "L3 prod crud user_sessions select" on public.user_sessions as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin() or public.user_can('settings.read'));
create policy "L3 prod crud user_sessions insert" on public.user_sessions as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());
create policy "L3 prod crud user_sessions update" on public.user_sessions as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin())
  with check (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());
create policy "L3 prod crud user_sessions delete" on public.user_sessions as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public._rls_is_superadmin());

notify pgrst, 'reload schema';

commit;
