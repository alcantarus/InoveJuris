-- ROLLBACK — Fase 3D Lote 2 RLS 4B (Administração/TEST) — 02/12/2026
-- Cobertura: users, system_settings, audit_logs (10 policies).
-- organizations não entrou no 4B (catálogo global, sem coluna environment).
begin;
drop policy if exists "L2 test crud users select" on public.users;
drop policy if exists "L2 test crud users insert" on public.users;
drop policy if exists "L2 test crud users update" on public.users;
drop policy if exists "L2 test crud users delete" on public.users;
drop policy if exists "L2 test crud system_settings select" on public.system_settings;
drop policy if exists "L2 test crud system_settings insert" on public.system_settings;
drop policy if exists "L2 test crud system_settings update" on public.system_settings;
drop policy if exists "L2 test crud system_settings delete" on public.system_settings;
drop policy if exists "L2 test crud audit_logs select" on public.audit_logs;
drop policy if exists "L2 test crud audit_logs delete" on public.audit_logs;
notify pgrst, 'reload schema';
commit;
