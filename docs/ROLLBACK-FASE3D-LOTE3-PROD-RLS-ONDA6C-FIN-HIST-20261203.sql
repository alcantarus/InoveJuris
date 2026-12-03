-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6C (Financeiro histórico/comissões) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud commission_payments select" on public.commission_payments;
drop policy if exists "L3 prod crud commission_payments insert" on public.commission_payments;
drop policy if exists "L3 prod crud commission_payments update" on public.commission_payments;
drop policy if exists "L3 prod crud commission_payments delete" on public.commission_payments;
drop policy if exists "L3 prod crud installment_history select" on public.installment_history;
drop policy if exists "L3 prod crud installment_history insert" on public.installment_history;
drop policy if exists "L3 prod crud installment_history update" on public.installment_history;
drop policy if exists "L3 prod crud installment_history delete" on public.installment_history;

notify pgrst, 'reload schema';
commit;
