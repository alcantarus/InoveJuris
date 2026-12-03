-- ROLLBACK — Hotfix Onda 6G notifications — 03/12/2026
-- Restaura comparação anterior (user_id = _rls_user_id()).
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud notifications select" on public.notifications;
drop policy if exists "L3 prod crud notifications insert" on public.notifications;
drop policy if exists "L3 prod crud notifications update" on public.notifications;
drop policy if exists "L3 prod crud notifications delete" on public.notifications;

create policy "L3 prod crud notifications select" on public.notifications as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or user_id::text = public._rls_user_id()::text or public._rls_is_superadmin());
create policy "L3 prod crud notifications insert" on public.notifications as restrictive for insert to public
  with check (coalesce(environment, 'production') <> 'production' or user_id::text = public._rls_user_id()::text or public._rls_is_superadmin());
create policy "L3 prod crud notifications update" on public.notifications as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or user_id::text = public._rls_user_id()::text or public._rls_is_superadmin())
  with check (coalesce(environment, 'production') <> 'production' or user_id::text = public._rls_user_id()::text or public._rls_is_superadmin());
create policy "L3 prod crud notifications delete" on public.notifications as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or user_id::text = public._rls_user_id()::text or public._rls_is_superadmin());

notify pgrst, 'reload schema';
commit;
