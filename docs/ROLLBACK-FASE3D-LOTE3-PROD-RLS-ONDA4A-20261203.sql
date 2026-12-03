-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 4A — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud leads select" on public.leads;
drop policy if exists "L3 prod crud leads insert" on public.leads;
drop policy if exists "L3 prod crud leads update" on public.leads;
drop policy if exists "L3 prod crud products select" on public.products;
drop policy if exists "L3 prod crud products insert" on public.products;
drop policy if exists "L3 prod crud products update" on public.products;
drop policy if exists "L3 prod crud products delete" on public.products;
drop policy if exists "L3 prod crud product_diseases select" on public.product_diseases;
drop policy if exists "L3 prod crud product_diseases insert" on public.product_diseases;
drop policy if exists "L3 prod crud product_diseases update" on public.product_diseases;
drop policy if exists "L3 prod crud law_areas select" on public.law_areas;
drop policy if exists "L3 prod crud law_areas insert" on public.law_areas;
drop policy if exists "L3 prod crud law_areas update" on public.law_areas;
drop policy if exists "L3 prod crud diseases select" on public.diseases;
drop policy if exists "L3 prod crud diseases insert" on public.diseases;
drop policy if exists "L3 prod crud diseases update" on public.diseases;
drop policy if exists "L3 prod crud diseases delete" on public.diseases;
drop policy if exists "L3 prod crud indicators select" on public.indicators;
drop policy if exists "L3 prod crud indicators insert" on public.indicators;
drop policy if exists "L3 prod crud indicators update" on public.indicators;
drop policy if exists "L3 prod crud indicators delete" on public.indicators;
drop policy if exists "L3 prod crud indicator_tokens insert" on public.indicator_tokens;
drop policy if exists "L3 prod crud indicator_tokens update" on public.indicator_tokens;

notify pgrst,'reload schema';
commit;
