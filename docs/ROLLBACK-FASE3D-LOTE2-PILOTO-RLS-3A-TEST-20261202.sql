-- ROLLBACK — Fase 3D Lote 2 Piloto RLS 3A (TEST) — 02/12/2026
begin;
drop policy if exists "L2 test crud deadlines select" on public.process_deadlines;
drop policy if exists "L2 test crud deadlines insert" on public.process_deadlines;
drop policy if exists "L2 test crud deadlines update" on public.process_deadlines;
drop policy if exists "L2 test crud publications select" on public.publications;
drop policy if exists "L2 test crud publications insert" on public.publications;
drop policy if exists "L2 test crud publications update" on public.publications;
notify pgrst,'reload schema';
commit;
