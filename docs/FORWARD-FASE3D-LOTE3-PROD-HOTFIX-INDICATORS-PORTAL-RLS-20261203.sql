-- FORWARD — Hotfix Fase 3D Lote 3: RLS indicators select portal produção — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Problema: Onda 4A criou "L3 prod crud indicators select" como RESTRICTIVE
-- exigindo user_can('indicators.read') em produção. O portal público do indicador
-- (anon, token via _rls_portal_indicator_id) não tem user_can, então a policy
-- restritiva bloqueia o SELECT mesmo com a policy permissiva P0 portal existente.
-- Sintoma: portal do indicador não traz dados do indicador (nome/join).
--
-- Correção: recria apenas a policy SELECT de indicators incluindo bypass do
-- portal por id = _rls_portal_indicator_id(), mantendo user_can('indicators.read')
-- para usuários autenticados. Não altera insert/update/delete nem outras tabelas.
--
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-HOTFIX-INDICATORS-PORTAL-RLS-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_hotfix_indicators_portal_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_hotfix_indicators_portal_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename = 'indicators'
  and p.policyname = 'L3 prod crud indicators select'
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_hotfix_indicators_portal_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

drop policy if exists "L3 prod crud indicators select" on public.indicators;

create policy "L3 prod crud indicators select"
  on public.indicators
  as restrictive
  for select
  to public
  using (
    coalesce(environment, 'production') <> 'production'
    or id = (select public._rls_portal_indicator_id())
    or public.user_can('indicators.read')
  );

notify pgrst, 'reload schema';

commit;
