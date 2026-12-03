-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6H (Auth sensível) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud login_attempts select" on public.login_attempts;
drop policy if exists "L3 prod crud login_attempts insert" on public.login_attempts;
drop policy if exists "L3 prod crud login_attempts update" on public.login_attempts;
drop policy if exists "L3 prod crud login_attempts delete" on public.login_attempts;
drop policy if exists "L3 prod crud trusted_devices select" on public.trusted_devices;
drop policy if exists "L3 prod crud trusted_devices insert" on public.trusted_devices;
drop policy if exists "L3 prod crud trusted_devices update" on public.trusted_devices;
drop policy if exists "L3 prod crud trusted_devices delete" on public.trusted_devices;
drop policy if exists "L3 prod crud user_sessions select" on public.user_sessions;
drop policy if exists "L3 prod crud user_sessions insert" on public.user_sessions;
drop policy if exists "L3 prod crud user_sessions update" on public.user_sessions;
drop policy if exists "L3 prod crud user_sessions delete" on public.user_sessions;

notify pgrst, 'reload schema';
commit;
