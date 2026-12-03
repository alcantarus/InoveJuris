-- FORWARD — Hotfix Fase 3D Lote 3: policies portal indicador contracts/commission_payments — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Problema: as policies PERMISSIVE "P0 portal indicador" em contracts e
-- commission_payments estão com qual de sessão (_rls_can_access/jwt env), sem
-- o escopo indicator_id = _rls_portal_indicator_id(). Isso impede o portal
-- público do indicador (anon, token) de ler contratos/comissões, fazendo a view
-- vw_portal_commission_details retornar 0 linhas (valores zerados, sem lista).
--
-- Correção: recria apenas essas duas policies PERMISSIVE SELECT com o escopo
-- portal correto, preservando _rls_can_access(environment).
-- Não altera policies RESTRICTIVE L3, nem outras policies/tabelas.
--
-- Para desfazer: ROLLBACK-FASE3D-LOTE3-PROD-HOTFIX-PORTAL-CONTRATOS-COMISSOES-RLS-20261203.sql
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_hotfix_portal_ctr_cp_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_hotfix_portal_ctr_cp_20261203 (tabela, policyname, cmd, definicao)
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
    select 1 from public.backup_fase3d_lote3_prod_hotfix_portal_ctr_cp_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

-- contracts
drop policy if exists "P0 portal indicador" on public.contracts;
create policy "P0 portal indicador"
  on public.contracts
  as permissive
  for select
  to anon, authenticated
  using (
    public._rls_can_access(environment)
    and indicator_id = (select public._rls_portal_indicator_id())
  );

-- commission_payments
drop policy if exists "P0 portal indicador" on public.commission_payments;
create policy "P0 portal indicador"
  on public.commission_payments
  as permissive
  for select
  to anon, authenticated
  using (
    public._rls_can_access(environment)
    and indicator_id = (select public._rls_portal_indicator_id())
  );

notify pgrst, 'reload schema';

commit;
