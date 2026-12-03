-- FORWARD — Hotfix2 Fase 3D Lote 3: portal indicador contracts/commission_payments — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Problema: hotfix anterior recriou P0 portal indicador em contracts/commission_payments
-- com _rls_can_access(environment) AND indicator_id=..., mas _rls_can_access exige
-- sessão de painel válida (_rls_session_valid), que retorna false para anon/portal.
-- Resultado: portal público continua sem ver contratos/comissões.
--
-- Correção: recria as duas policies PERMISSIVE SELECT usando apenas o escopo de portal
-- indicator_id = (select public._rls_portal_indicator_id()), no mesmo padrão do
-- lote 10 / clients.P0 portal indicador (acesso por token). Usuários autenticados
-- continuam cobertos por P0 sessao.
--
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-HOTFIX2-PORTAL-CONTRATOS-COMISSOES-RLS-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_hotfix2_portal_ctr_cp_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_hotfix2_portal_ctr_cp_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in ('contracts', 'commission_payments')
  and p.policyname = 'P0 portal indicador'
  and p.cmd = 'SELECT'
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_hotfix2_portal_ctr_cp_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

drop policy if exists "P0 portal indicador" on public.contracts;
create policy "P0 portal indicador"
  on public.contracts
  as permissive
  for select
  to anon, authenticated
  using (
    indicator_id = (select public._rls_portal_indicator_id())
  );

drop policy if exists "P0 portal indicador" on public.commission_payments;
create policy "P0 portal indicador"
  on public.commission_payments
  as permissive
  for select
  to anon, authenticated
  using (
    indicator_id = (select public._rls_portal_indicator_id())
  );

notify pgrst, 'reload schema';

commit;
