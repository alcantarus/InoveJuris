-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6G (Notifications/Onboarding tokens) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud notifications select" on public.notifications;
drop policy if exists "L3 prod crud notifications insert" on public.notifications;
drop policy if exists "L3 prod crud notifications update" on public.notifications;
drop policy if exists "L3 prod crud notifications delete" on public.notifications;
drop policy if exists "L3 prod crud client_onboarding_tokens select" on public.client_onboarding_tokens;
drop policy if exists "L3 prod crud client_onboarding_tokens insert" on public.client_onboarding_tokens;
drop policy if exists "L3 prod crud client_onboarding_tokens update" on public.client_onboarding_tokens;
drop policy if exists "L3 prod crud client_onboarding_tokens delete" on public.client_onboarding_tokens;

notify pgrst, 'reload schema';
commit;
