-- FORWARD — Hotfix Onda 6G: notifications RLS user_id comparison — 03/12/2026
-- Problema: L3 prod crud notifications * usa _rls_user_id() (cast bigint de claims.sub).
-- Se sub não for bigint no JWT, a função pode falhar e causar 403.
-- Correção: compara user_id::text com claims.sub diretamente (sem cast bigint).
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
  );

create policy "L3 prod crud notifications insert" on public.notifications as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
  );

create policy "L3 prod crud notifications update" on public.notifications as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
  );

create policy "L3 prod crud notifications delete" on public.notifications as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or coalesce(user_id::text, '') = coalesce(public._rls_claims()->>'sub', '')
    or public._rls_is_superadmin()
  );

notify pgrst, 'reload schema';

commit;
