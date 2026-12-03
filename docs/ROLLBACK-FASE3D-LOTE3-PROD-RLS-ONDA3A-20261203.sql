-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 3A — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud deadlines select" on public.process_deadlines;
drop policy if exists "L3 prod crud deadlines insert" on public.process_deadlines;
drop policy if exists "L3 prod crud deadlines update" on public.process_deadlines;
drop policy if exists "L3 prod crud deadlines delete" on public.process_deadlines;

drop policy if exists "L3 prod crud publications select" on public.publications;
drop policy if exists "L3 prod crud publications insert" on public.publications;
drop policy if exists "L3 prod crud publications update" on public.publications;

notify pgrst,'reload schema';
commit;
