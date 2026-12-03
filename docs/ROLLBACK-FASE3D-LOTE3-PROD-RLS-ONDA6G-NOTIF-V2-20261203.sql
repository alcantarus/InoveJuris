-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6G v2 (Notifications) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud notifications select" on public.notifications;
drop policy if exists "L3 prod crud notifications insert" on public.notifications;
drop policy if exists "L3 prod crud notifications update" on public.notifications;
drop policy if exists "L3 prod crud notifications delete" on public.notifications;

notify pgrst, 'reload schema';

commit;
