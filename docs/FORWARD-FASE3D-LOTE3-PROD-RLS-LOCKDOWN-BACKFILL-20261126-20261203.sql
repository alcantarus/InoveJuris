-- FORWARD — Fase 3D Lote 3: Lock-down _backfill_lote*_20261126 PRODUÇÃO — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
-- Tabelas backup/artifact: deny-all para anon/authenticated. service_role bypassa RLS.
-- PREPARADO, NÃO EXECUTADO.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_lockdown_backfill_20261126_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_lockdown_backfill_20261126_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in (
    '_backfill_lote01_20261126','_backfill_lote02_20261126','_backfill_lote03_20261126',
    '_backfill_lote04_20261126','_backfill_lote05_20261126','_backfill_lote06_20261126'
  )
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_lockdown_backfill_20261126_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

do $lockdown$ declare
  t text;
  tbls text[] := array[
    '_backfill_lote01_20261126','_backfill_lote02_20261126','_backfill_lote03_20261126',
    '_backfill_lote04_20261126','_backfill_lote05_20261126','_backfill_lote06_20261126'
  ];
begin
  foreach t in array tbls loop
    if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
               where n.nspname='public' and c.relname=t and c.relkind in ('r','p')) then
      execute format('drop policy if exists "L3 prod lockdown %s select" on public.%I', t, t);
      execute format('drop policy if exists "L3 prod lockdown %s insert" on public.%I', t, t);
      execute format('drop policy if exists "L3 prod lockdown %s update" on public.%I', t, t);
      execute format('drop policy if exists "L3 prod lockdown %s delete" on public.%I', t, t);
      execute format('create policy "L3 prod lockdown %s select" on public.%I as restrictive for select to public using (false)', t, t);
      execute format('create policy "L3 prod lockdown %s insert" on public.%I as restrictive for insert to public with check (false)', t, t);
      execute format('create policy "L3 prod lockdown %s update" on public.%I as restrictive for update to public using (false) with check (false)', t, t);
      execute format('create policy "L3 prod lockdown %s delete" on public.%I as restrictive for delete to public using (false)', t, t);
    end if;
  end loop;
end $lockdown$;

notify pgrst, 'reload schema';

commit;