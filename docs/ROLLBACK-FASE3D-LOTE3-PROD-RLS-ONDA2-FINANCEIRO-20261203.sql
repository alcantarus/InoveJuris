-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 2 Financeiro — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L3 prod crud installments select" on public.installments;
drop policy if exists "L3 prod crud installments insert" on public.installments;
drop policy if exists "L3 prod crud installments update" on public.installments;

drop policy if exists "L3 prod crud payments select" on public.payments;
drop policy if exists "L3 prod crud payments insert" on public.payments;
drop policy if exists "L3 prod crud payments update" on public.payments;

notify pgrst, 'reload schema';

commit;
