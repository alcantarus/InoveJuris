-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 1 — 03/12/2026
-- Remove apenas as 12 policies criadas pelo FORWARD deste lote.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L3 prod crud clients select" on public.clients;
drop policy if exists "L3 prod crud clients insert" on public.clients;
drop policy if exists "L3 prod crud clients update" on public.clients;
drop policy if exists "L3 prod crud clients delete" on public.clients;

drop policy if exists "L3 prod crud contracts select" on public.contracts;
drop policy if exists "L3 prod crud contracts insert" on public.contracts;
drop policy if exists "L3 prod crud contracts update" on public.contracts;
drop policy if exists "L3 prod crud contracts delete" on public.contracts;

drop policy if exists "L3 prod crud processes select" on public.processes;
drop policy if exists "L3 prod crud processes insert" on public.processes;
drop policy if exists "L3 prod crud processes update" on public.processes;
drop policy if exists "L3 prod crud processes delete" on public.processes;

notify pgrst, 'reload schema';

commit;
