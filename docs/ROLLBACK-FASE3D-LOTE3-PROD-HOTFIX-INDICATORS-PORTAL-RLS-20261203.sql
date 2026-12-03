-- ROLLBACK — Hotfix Fase 3D Lote 3: RLS indicators select portal produção — 03/12/2026
-- Restaura a policy SELECT de indicators para o estado da Onda 4A (sem bypass portal).
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

drop policy if exists "L3 prod crud indicators select" on public.indicators;

create policy "L3 prod crud indicators select"
  on public.indicators
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('indicators.read')
  );

notify pgrst, 'reload schema';

commit;
