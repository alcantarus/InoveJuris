-- FORWARD — Fase 3D Lote 3: Fix conflito RLS lgpd_consents PRODUÇÃO — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Problema: policies RESTRICTIVE "lgpd_consents * none" (qual/with_check=false)
-- fazem AND com "L3 prod crud lgpd_consents *", bloqueando writes (e potencialmente
-- conflitando com select) para authenticated em produção.
-- Service_role bypassa RLS, mas clientes autenticados ficam bloqueados.
--
-- Ação: remove apenas as 4 policies "* none". Mantém "lgpd_consents select tenant"
-- e as 4 "L3 prod crud lgpd_consents *".
--
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_fix_lgpd_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_fix_lgpd_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename = 'lgpd_consents'
  and p.policyname in (
    'lgpd_consents delete none',
    'lgpd_consents insert none',
    'lgpd_consents select tenant',
    'lgpd_consents update none'
  )
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_fix_lgpd_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

drop policy if exists "lgpd_consents delete none" on public.lgpd_consents;
drop policy if exists "lgpd_consents insert none" on public.lgpd_consents;
drop policy if exists "lgpd_consents update none" on public.lgpd_consents;
-- Mantém "lgpd_consents select tenant" (RESTRICTIVE, não-false, defesa em profundidade).

notify pgrst, 'reload schema';

commit;