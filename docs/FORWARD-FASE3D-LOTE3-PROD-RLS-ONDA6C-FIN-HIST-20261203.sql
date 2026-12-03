-- FORWARD — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6C (Financeiro histórico/comissões) — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Onda 6C:
--   - commission_payments: select permite portal do indicador (token) OU indicators.read/receivables.read;
--     escrita mapeada para indicators.update/receivables.update (conservador).
--   - installment_history: mapeado para receivables.* (histórico de parcelas).
--
-- ATENÇÃO: commission_payments possui P0 portal indicador (permissiva). A policy
-- RESTRICTIVE de select inclui bypass por indicator_id = _rls_portal_indicator_id().
--
-- Escopo: environment='production'. Test NÃO afetado.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_onda6c_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_onda6c_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('commission_payments', 'installment_history')
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_onda6c_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $guard$ begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and policyname in (
        'L3 prod crud commission_payments select','L3 prod crud commission_payments insert','L3 prod crud commission_payments update','L3 prod crud commission_payments delete',
        'L3 prod crud installment_history select','L3 prod crud installment_history insert','L3 prod crud installment_history update','L3 prod crud installment_history delete'
      )
  ) then
    raise exception 'Abortado: policies L3 prod Onda 6C já existem. Rode ROLLBACK antes de reaplicar.';
  end if;
end $guard$;

-- commission_payments (indicadores/recebíveis + portal indicador)
create policy "L3 prod crud commission_payments select" on public.commission_payments as restrictive for select to public
  using (
    coalesce(environment, 'production') <> 'production'
    or indicator_id = (select public._rls_portal_indicator_id())
    or public.user_can('indicators.read')
    or public.user_can('receivables.read')
  );
create policy "L3 prod crud commission_payments insert" on public.commission_payments as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('indicators.update')
    or public.user_can('receivables.update')
  );
create policy "L3 prod crud commission_payments update" on public.commission_payments as restrictive for update to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('indicators.update')
    or public.user_can('receivables.update')
  )
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('indicators.update')
    or public.user_can('receivables.update')
  );
create policy "L3 prod crud commission_payments delete" on public.commission_payments as restrictive for delete to public
  using (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('indicators.update')
    or public.user_can('receivables.update')
  );

-- installment_history (receivables.*)
create policy "L3 prod crud installment_history select" on public.installment_history as restrictive for select to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('receivables.read'));
create policy "L3 prod crud installment_history insert" on public.installment_history as restrictive for insert to public
  with check (
    coalesce(environment, 'production') <> 'production'
    or public.user_can('receivables.create')
    or public.user_can('receivables.update')
  );
create policy "L3 prod crud installment_history update" on public.installment_history as restrictive for update to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('receivables.update'))
  with check (coalesce(environment, 'production') <> 'production' or public.user_can('receivables.update'));
create policy "L3 prod crud installment_history delete" on public.installment_history as restrictive for delete to public
  using (coalesce(environment, 'production') <> 'production' or public.user_can('receivables.update') or public.user_can('receivables.delete'));

notify pgrst, 'reload schema';

commit;
