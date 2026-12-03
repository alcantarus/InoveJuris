-- FORWARD — Hotfix2 Onda 6G: notifications RLS fallback — 03/12/2026
-- Problema: comparação por claims.sub não casou para o usuário em produção (403 persiste).
-- Hotfix2: mantém escopo por sub/superadmin e adiciona fallback por dashboard.read
-- para não bloquear usuários autenticados do painel enquanto o mapeamento de identidade
-- é revisado. Service role já bypassa RLS.
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud notifications select" on public.notifications;
drop policy if exists "L3 prod crud notifications insert" on public.notifications;
drop policy if exists "L3 prod crud notifications update" on public.notifications;
drop policy if exists "L3 prod crud notifications delete" on public.notifications;

create policy "L3 prod crud notifications select" on public.notifications as restrictive for select to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
    or public.user_can('dashboard.read')
  );

create policy "L3 prod crud notifications insert" on public.notifications as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
    or public.user_can('dashboard.read')
  );

create policy "L3 prod crud notifications update" on public.notifications as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
    or public.user_can('dashboard.read')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
    or public.user_can('dashboard.read')
  );

create policy "L3 prod crud notifications delete" on public.notifications as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
    or public.user_can('dashboard.read')
  );

notify pgrst, 'reload schema';

commit;
