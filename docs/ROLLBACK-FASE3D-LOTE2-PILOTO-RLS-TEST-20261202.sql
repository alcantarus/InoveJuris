-- ROLLBACK — Fase 3D Lote 2 Piloto RLS restritiva (TEST) — 02/12/2026
-- Remove apenas as 12 policies criadas pelo FORWARD deste lote.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L2 test crud clients select" on public.clients;
drop policy if exists "L2 test crud clients insert" on public.clients;
drop policy if exists "L2 test crud clients update" on public.clients;
drop policy if exists "L2 test crud clients delete" on public.clients;

drop policy if exists "L2 test crud contracts select" on public.contracts;
drop policy if exists "L2 test crud contracts insert" on public.contracts;
drop policy if exists "L2 test crud contracts update" on public.contracts;
drop policy if exists "L2 test crud contracts delete" on public.contracts;

drop policy if exists "L2 test crud processes select" on public.processes;
drop policy if exists "L2 test crud processes insert" on public.processes;
drop policy if exists "L2 test crud processes update" on public.processes;
drop policy if exists "L2 test crud processes delete" on public.processes;

notify pgrst, 'reload schema';

commit;