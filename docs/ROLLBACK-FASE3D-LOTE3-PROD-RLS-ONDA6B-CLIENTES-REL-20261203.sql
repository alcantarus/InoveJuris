-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6B (Clientes relacionados) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud client_tags select" on public.client_tags;
drop policy if exists "L3 prod crud client_tags insert" on public.client_tags;
drop policy if exists "L3 prod crud client_tags update" on public.client_tags;
drop policy if exists "L3 prod crud client_tags delete" on public.client_tags;
drop policy if exists "L3 prod crud client_interactions select" on public.client_interactions;
drop policy if exists "L3 prod crud client_interactions insert" on public.client_interactions;
drop policy if exists "L3 prod crud client_interactions update" on public.client_interactions;
drop policy if exists "L3 prod crud client_interactions delete" on public.client_interactions;
drop policy if exists "L3 prod crud client_relationships select" on public.client_relationships;
drop policy if exists "L3 prod crud client_relationships insert" on public.client_relationships;
drop policy if exists "L3 prod crud client_relationships update" on public.client_relationships;
drop policy if exists "L3 prod crud client_relationships delete" on public.client_relationships;

notify pgrst, 'reload schema';
commit;
