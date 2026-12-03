-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 4B (Admin) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L3 prod crud users select" on public.users;
drop policy if exists "L3 prod crud users insert" on public.users;
drop policy if exists "L3 prod crud users update" on public.users;
drop policy if exists "L3 prod crud users delete" on public.users;
drop policy if exists "L3 prod crud system_settings select" on public.system_settings;
drop policy if exists "L3 prod crud system_settings insert" on public.system_settings;
drop policy if exists "L3 prod crud system_settings update" on public.system_settings;
drop policy if exists "L3 prod crud system_settings delete" on public.system_settings;
drop policy if exists "L3 prod crud audit_logs select" on public.audit_logs;
drop policy if exists "L3 prod crud audit_logs delete" on public.audit_logs;

notify pgrst, 'reload schema';

commit;
