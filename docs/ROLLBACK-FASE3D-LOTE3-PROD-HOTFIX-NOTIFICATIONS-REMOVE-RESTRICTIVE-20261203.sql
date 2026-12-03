-- ROLLBACK — Remove L3 prod crud notifications restrictive (unblock) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud notifications select" on public.notifications;
drop policy if exists "L3 prod crud notifications insert" on public.notifications;
drop policy if exists "L3 prod crud notifications update" on public.notifications;
drop policy if exists "L3 prod crud notifications delete" on public.notifications;

notify pgrst, 'reload schema';

commit;
