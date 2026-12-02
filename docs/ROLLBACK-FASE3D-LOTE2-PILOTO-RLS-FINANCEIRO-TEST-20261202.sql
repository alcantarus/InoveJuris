-- ROLLBACK — Fase 3D Lote 2 Piloto RLS restritiva FINANCEIRO (TEST) — 02/12/2026
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L2 test crud installments select" on public.installments;
drop policy if exists "L2 test crud installments insert" on public.installments;
drop policy if exists "L2 test crud installments update" on public.installments;

drop policy if exists "L2 test crud payments select" on public.payments;
drop policy if exists "L2 test crud payments insert" on public.payments;
drop policy if exists "L2 test crud payments update" on public.payments;

notify pgrst, 'reload schema';

commit;
