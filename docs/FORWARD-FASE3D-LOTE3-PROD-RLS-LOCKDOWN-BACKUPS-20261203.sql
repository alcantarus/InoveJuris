-- FORWARD — Fase 3D Lote 3: Lock-down de backups/artifacts PRODUÇÃO — 03/12/2026
-- REGRA PERMANENTE: banco único; production/test são valores de environment.
--
-- Tabelas de backup/artifact NÃO recebem CRUD de app. Bloqueio para anon/authenticated.
-- Apenas service_role (bypass RLS) e superadmin interno acessam.
-- PREPARADO, NÃO EXECUTADO. Aplicar somente no SQL Editor do Supabase.

begin;

create table if not exists public.backup_fase3d_lote3_prod_rls_lockdown_backups_20261203 (
  id bigserial primary key,
  capturado_em timestamptz not null default now(),
  tabela text not null,
  policyname text not null,
  cmd text not null,
  definicao text not null
);

insert into public.backup_fase3d_lote3_prod_rls_lockdown_backups_20261203 (tabela, policyname, cmd, definicao)
select p.tablename, p.policyname, p.cmd,
       jsonb_build_object(
         'schemaname', p.schemaname, 'tablename', p.tablename, 'policyname', p.policyname,
         'permissive', p.permissive, 'roles', p.roles, 'cmd', p.cmd,
         'qual', p.qual, 'with_check', p.with_check
       )::text
from pg_policies p
where p.schemaname = 'public'
  and p.tablename in (
    '_backfill_lote01', '_backfill_lote02', '_backfill_lote03', '_backfill_lote04', '_backfill_lote05', '_backfill_lote06',
    'backup_audit_logs_exclusao_20261128',
    'backup_dados_receivable_20261127',
    'backup_fase3d_lote3_aperto_delete_20261203',
    'backup_logs',
    'backup_session_timeout_20261129'
  )
  and not exists (
    select 1 from public.backup_fase3d_lote3_prod_rls_lockdown_backups_20261203 b
     where b.tabela = p.tablename and b.policyname = p.policyname and b.cmd = p.cmd
  );

-- Remove policies permissivas antigas se existirem nessas tabelas (ignora tabelas inexistentes)
do $cleanup$ begin
  drop policy if exists "Enable read access for all users" on public._backfill_lote01;
  drop policy if exists "Enable insert for authenticated users only" on public._backfill_lote01;
  drop policy if exists "Enable update for authenticated users only" on public._backfill_lote01;
  drop policy if exists "Enable delete for authenticated users only" on public._backfill_lote01;
  drop policy if exists "Enable read access for all users" on public._backfill_lote02;
  drop policy if exists "Enable insert for authenticated users only" on public._backfill_lote02;
  drop policy if exists "Enable update for authenticated users only" on public._backfill_lote02;
  drop policy if exists "Enable delete for authenticated users only" on public._backfill_lote02;
  drop policy if exists "Enable read access for all users" on public._backfill_lote03;
  drop policy if exists "Enable insert for authenticated users only" on public._backfill_lote03;
  drop policy if exists "Enable update for authenticated users only" on public._backfill_lote03;
  drop policy if exists "Enable delete for authenticated users only" on public._backfill_lote03;
  drop policy if exists "Enable read access for all users" on public._backfill_lote04;
  drop policy if exists "Enable insert for authenticated users only" on public._backfill_lote04;
  drop policy if exists "Enable update for authenticated users only" on public._backfill_lote04;
  drop policy if exists "Enable delete for authenticated users only" on public._backfill_lote04;
  drop policy if exists "Enable read access for all users" on public._backfill_lote05;
  drop policy if exists "Enable insert for authenticated users only" on public._backfill_lote05;
  drop policy if exists "Enable update for authenticated users only" on public._backfill_lote05;
  drop policy if exists "Enable delete for authenticated users only" on public._backfill_lote05;
  drop policy if exists "Enable read access for all users" on public._backfill_lote06;
  drop policy if exists "Enable insert for authenticated users only" on public._backfill_lote06;
  drop policy if exists "Enable update for authenticated users only" on public._backfill_lote06;
  drop policy if exists "Enable delete for authenticated users only" on public._backfill_lote06;
  drop policy if exists "Enable read access for all users" on public.backup_audit_logs_exclusao_20261128;
  drop policy if exists "Enable insert for authenticated users only" on public.backup_audit_logs_exclusao_20261128;
  drop policy if exists "Enable update for authenticated users only" on public.backup_audit_logs_exclusao_20261128;
  drop policy if exists "Enable delete for authenticated users only" on public.backup_audit_logs_exclusao_20261128;
  drop policy if exists "Enable read access for all users" on public.backup_dados_receivable_20261127;
  drop policy if exists "Enable insert for authenticated users only" on public.backup_dados_receivable_20261127;
  drop policy if exists "Enable update for authenticated users only" on public.backup_dados_receivable_20261127;
  drop policy if exists "Enable delete for authenticated users only" on public.backup_dados_receivable_20261127;
  drop policy if exists "Enable read access for all users" on public.backup_fase3d_lote3_aperto_delete_20261203;
  drop policy if exists "Enable insert for authenticated users only" on public.backup_fase3d_lote3_aperto_delete_20261203;
  drop policy if exists "Enable update for authenticated users only" on public.backup_fase3d_lote3_aperto_delete_20261203;
  drop policy if exists "Enable delete for authenticated users only" on public.backup_fase3d_lote3_aperto_delete_20261203;
  drop policy if exists "Enable read access for all users" on public.backup_logs;
  drop policy if exists "Enable insert for authenticated users only" on public.backup_logs;
  drop policy if exists "Enable update for authenticated users only" on public.backup_logs;
  drop policy if exists "Enable delete for authenticated users only" on public.backup_logs;
  drop policy if exists "Enable read access for all users" on public.backup_session_timeout_20261129;
  drop policy if exists "Enable insert for authenticated users only" on public.backup_session_timeout_20261129;
  drop policy if exists "Enable update for authenticated users only" on public.backup_session_timeout_20261129;
  drop policy if exists "Enable delete for authenticated users only" on public.backup_session_timeout_20261129;
exception when undefined_table then null;
end $cleanup$;

-- Bloqueio DENY (using/with check = false) SOMENTE para tabelas que EXISTEM
do $lockdown$ declare
  t text;
  tbls text[] := array[
    '_backfill_lote01','_backfill_lote02','_backfill_lote03','_backfill_lote04','_backfill_lote05','_backfill_lote06',
    'backup_audit_logs_exclusao_20261128',
    'backup_dados_receivable_20261127',
    'backup_fase3d_lote3_aperto_delete_20261203',
    'backup_logs',
    'backup_session_timeout_20261129'
  ];
begin
  foreach t in array tbls loop
    if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relname = t and c.relkind in ('r','p')) then
      execute format('create policy "L3 prod lockdown %s select" on public.%I as restrictive for select to public using (false)', t, t);
      execute format('create policy "L3 prod lockdown %s insert" on public.%I as restrictive for insert to public with check (false)', t, t);
      execute format('create policy "L3 prod lockdown %s update" on public.%I as restrictive for update to public using (false) with check (false)', t, t);
      execute format('create policy "L3 prod lockdown %s delete" on public.%I as restrictive for delete to public using (false)', t, t);
    end if;
  end loop;
end $lockdown$;

notify pgrst, 'reload schema';

commit;