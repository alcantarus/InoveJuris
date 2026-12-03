-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6A (Operacional) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L3 prod crud lawyers select" on public.lawyers;
drop policy if exists "L3 prod crud lawyers insert" on public.lawyers;
drop policy if exists "L3 prod crud lawyers update" on public.lawyers;
drop policy if exists "L3 prod crud lawyers delete" on public.lawyers;
drop policy if exists "L3 prod crud tasks select" on public.tasks;
drop policy if exists "L3 prod crud tasks insert" on public.tasks;
drop policy if exists "L3 prod crud tasks update" on public.tasks;
drop policy if exists "L3 prod crud tasks delete" on public.tasks;
drop policy if exists "L3 prod crud kanban_boards select" on public.kanban_boards;
drop policy if exists "L3 prod crud kanban_boards insert" on public.kanban_boards;
drop policy if exists "L3 prod crud kanban_boards update" on public.kanban_boards;
drop policy if exists "L3 prod crud kanban_boards delete" on public.kanban_boards;
drop policy if exists "L3 prod crud kanban_columns select" on public.kanban_columns;
drop policy if exists "L3 prod crud kanban_columns insert" on public.kanban_columns;
drop policy if exists "L3 prod crud kanban_columns update" on public.kanban_columns;
drop policy if exists "L3 prod crud kanban_columns delete" on public.kanban_columns;

notify pgrst, 'reload schema';

commit;
