-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6G (Notifications/Onboarding tokens) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6G (desenho próprio, conservador):
--   - notifications: escopo por usuário próprio (user_id = _rls_user_id) ou superadmin.
--     Inserção também permitida para service role (bypassa RLS) e superadmin; usuários
--     autenticados normais normalmente não inserem notificações diretamente no app.
--   - client_onboarding_tokens: preserva bypass por token (_rls_access_token) para leitura;
--     gestão administrativa por clients.update/settings.update.
--
-- ATENÇÃO: confirmar que notifications.user_id e _rls_user_id() são comparáveis (uuid).
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6g_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6g_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('notifications', 'client_onboarding_tokens')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6g_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud notifications select','L3 prod crud notifications insert','L3 prod crud notifications update','L3 prod crud notifications delete',
        'L3 prod crud client_onboarding_tokens select','L3 prod crud client_onboarding_tokens insert','L3 prod crud client_onboarding_tokens update','L3 prod crud client_onboarding_tokens delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6G já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- notifications (pessoal por user_id)
create policy "L3 prod crud notifications select" on public.notifications as restrictive for select to public
  using (
    coalesce(environment, 'production') <> 'production'
    or user_id::text = public._rls_user_id()::text
    or public._rls_is_superadmin()
  );
create policy "L3 prod crud notifications insert" on public.notifications as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or user_id::text = public._rls_user_id()::text
    or public._rls_is_superadmin()
  );
create policy "L3 prod crud notifications update" on public.notifications as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or user_id::text = public._rls_user_id()::text
    or public._rls_is_superadmin()
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or user_id::text = public._rls_user_id()::text
    or public._rls_is_superadmin()
  );
create policy "L3 prod crud notifications delete" on public.notifications as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or user_id::text = public._rls_user_id()::text
    or public._rls_is_superadmin()
  );

-- client_onboarding_tokens (token bypass + admin)
create policy "L3 prod crud client_onboarding_tokens select" on public.client_onboarding_tokens as restrictive for select to public
  using (
    coalesce(environment, 'production') <> 'production'
    or token = public._rls_access_token()
    or public.user_can('clients.read')
    or public.user_can('clients.update')
    or public.user_can('settings.update')
  );
create policy "L3 prod crud client_onboarding_tokens insert" on public.client_onboarding_tokens as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('clients.update')
    or public.user_can('settings.update')
  );
create policy "L3 prod crud client_onboarding_tokens update" on public.client_onboarding_tokens as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or token = public._rls_access_token()
    or public.user_can('clients.update')
    or public.user_can('settings.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or token = public._rls_access_token()
    or public.user_can('clients.update')
    or public.user_can('settings.update')
  );
create policy "L3 prod crud client_onboarding_tokens delete" on public.client_onboarding_tokens as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('clients.update')
    or public.user_can('settings.update')
  );

notify pgrst, 'reload schema';

commit;
