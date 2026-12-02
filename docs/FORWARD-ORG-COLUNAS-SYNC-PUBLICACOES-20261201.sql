-- FORWARD: organization_id em publications, process_sync_log, publication_sync_log
-- Data: 2026-12-01
-- Base: VERIFY-MEDICAO-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql
-- Regras: banco único; environment production/test; não remove P0; policies novas AS RESTRICTIVE;
--         service_role bypassa RLS; organization_id não aceito do cliente sem validação (backfill DB);
--         agente não executa SQL.
--
-- Medição (2026-12-01):
--   publications: total 63, backfill_via_process 25, sem_processo 38, process_sem_org 0, env prod 62/test 1
--   process_sync_log: total 4, backfill_via_process 4, env prod 4
--   publication_sync_log: total 34, backfill_via_process_number 9, process_number_null 24, sem_match 1, env prod 32/test 2
--   policies atuais: apenas "P0 sessao" PERMISSIVE ALL (anon,authenticated) nas 3 tabelas.
--   uniques: publications(source,external_id,environment), process_sync_log(process_id,environment).

begin;

do $guard$
declare
  v_demo uuid;
  v_prod_orgs int;
begin
  if to_regprocedure('public._rls_organization_id()') is null then
    raise exception 'Abortado: _rls_organization_id() ausente.';
  end if;
  if to_regprocedure('public._rls_can_access(text)') is null then
    raise exception 'Abortado: _rls_can_access(text) ausente.';
  end if;
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  if v_demo is null then
    raise exception 'Abortado: organização demo não encontrada.';
  end if;
  select count(*) into v_prod_orgs
    from public.organizations
   where coalesce(is_demo,false)=false;
  if v_prod_orgs < 1 then
    raise exception 'Abortado: nenhuma organização de produção encontrada.';
  end if;
end $guard$;

-- 1) Colunas + FKs + índices
alter table public.process_sync_log add column if not exists organization_id uuid;
alter table public.publication_sync_log add column if not exists organization_id uuid;
alter table public.publications add column if not exists organization_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'process_sync_log_organization_id_fkey') then
    alter table public.process_sync_log
      add constraint process_sync_log_organization_id_fkey
      foreign key (organization_id) references public.organizations(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'publication_sync_log_organization_id_fkey') then
    alter table public.publication_sync_log
      add constraint publication_sync_log_organization_id_fkey
      foreign key (organization_id) references public.organizations(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'publications_organization_id_fkey') then
    alter table public.publications
      add constraint publications_organization_id_fkey
      foreign key (organization_id) references public.organizations(id) on delete set null;
  end if;
end $$;

create index if not exists process_sync_log_org_env_idx
  on public.process_sync_log (organization_id, environment);
create index if not exists publication_sync_log_org_env_idx
  on public.publication_sync_log (organization_id, environment, started_at desc);
create index if not exists publications_org_env_idx
  on public.publications (organization_id, environment, publication_date desc);

-- 2) Backfill determinístico

-- 2A) process_sync_log via processes
update public.process_sync_log psl
   set organization_id = p.organization_id
  from public.processes p
 where psl.organization_id is null
   and p.id = psl.process_id
   and p.organization_id is not null;

-- 2B) publications via processes
update public.publications pub
   set organization_id = p.organization_id
  from public.processes p
 where pub.organization_id is null
   and pub.process_id is not null
   and p.id = pub.process_id
   and p.organization_id is not null;

-- 2C) publication_sync_log via process_number -> processes.number
update public.publication_sync_log psl
   set organization_id = p.organization_id
  from public.processes p
 where psl.organization_id is null
   and psl.process_number is not null
   and btrim(psl.process_number) <> ''
   and regexp_replace(p.number::text, '\D', '', 'g') = regexp_replace(psl.process_number::text, '\D', '', 'g')
   and p.organization_id is not null
   and p.environment = psl.environment;

-- 2D) fallback conservador por environment, somente quando não ambíguo
do $env$
declare
  v_demo uuid;
  v_prod uuid;
  v_prod_count int;
begin
  select id into v_demo from public.organizations where is_demo order by created_at limit 1;
  select count(*) into v_prod_count from public.organizations where coalesce(is_demo,false)=false;
  if v_prod_count = 1 then
    select id into v_prod from public.organizations where coalesce(is_demo,false)=false limit 1;
  else
    v_prod := null; -- ambíguo: não backfillar produção sem fonte determinística
  end if;

  -- test -> demo (determinístico)
  update public.publications set organization_id = v_demo
   where organization_id is null and environment = 'test' and v_demo is not null;
  update public.process_sync_log set organization_id = v_demo
   where organization_id is null and environment = 'test' and v_demo is not null;
  update public.publication_sync_log set organization_id = v_demo
   where organization_id is null and environment = 'test' and v_demo is not null;

  -- production -> única org não-demo, somente se não ambíguo
  if v_prod is not null then
    update public.publications set organization_id = v_prod
     where organization_id is null and environment = 'production';
    update public.process_sync_log set organization_id = v_prod
     where organization_id is null and environment = 'production';
    update public.publication_sync_log set organization_id = v_prod
     where organization_id is null and environment = 'production';
  end if;
end $env$;

-- 3) NOT NULL apenas quando seguro (process_sync_log ficou 100% backfillável na medição)
do $nn$
begin
  if not exists (select 1 from public.process_sync_log where organization_id is null) then
    alter table public.process_sync_log alter column organization_id set not null;
  else
    raise notice 'process_sync_log ainda tem organization_id NULL; NOT NULL não aplicado.';
  end if;
end $nn$;

-- publications/publication_sync_log: manter NULL se houver legado sem fonte determinística.
-- Não forçar NOT NULL aqui para evitar quebra; VERIFY reportará.

-- 4) RLS AS RESTRICTIVE (mantém P0). Padrão: service_role bypassa RLS; anon/authenticated seguem org/env.
-- P0 atual já exige _rls_can_access + environment claim. Adicionamos org.
-- Para linhas legadas com organization_id NULL (se restarem), permitimos apenas superadmin.
-- Isso preserva isolamento; service_role (jobs/backend) continua enxergando por bypass.

drop policy if exists "R org process_sync_log" on public.process_sync_log;
create policy "R org process_sync_log"
  on public.process_sync_log
  as restrictive
  for select
  to anon, authenticated
  using (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  );

drop policy if exists "W org process_sync_log" on public.process_sync_log;
create policy "W org process_sync_log"
  on public.process_sync_log
  as restrictive
  for all
  to anon, authenticated
  using (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  )
  with check (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  );

drop policy if exists "R org publication_sync_log" on public.publication_sync_log;
create policy "R org publication_sync_log"
  on public.publication_sync_log
  as restrictive
  for select
  to anon, authenticated
  using (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  );

drop policy if exists "W org publication_sync_log" on public.publication_sync_log;
create policy "W org publication_sync_log"
  on public.publication_sync_log
  as restrictive
  for all
  to anon, authenticated
  using (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  )
  with check (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  );

drop policy if exists "R org publications" on public.publications;
create policy "R org publications"
  on public.publications
  as restrictive
  for select
  to anon, authenticated
  using (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  );

drop policy if exists "W org publications" on public.publications;
create policy "W org publications"
  on public.publications
  as restrictive
  for all
  to anon, authenticated
  using (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  )
  with check (
    organization_id = public._rls_organization_id()
    or public._rls_is_superadmin()
  );

-- 5) Grants: não ampliar. P0/policies já controlam anon/authenticated; service_role mantém acesso.
revoke all on public.process_sync_log from anon;
revoke all on public.publication_sync_log from anon;
revoke all on public.publications from anon;
-- authenticated mantém grants existentes via P0/grants prévios; não remover implicitamente.
grant select, insert, update, delete on public.process_sync_log to authenticated;
grant select, insert, update, delete on public.publication_sync_log to authenticated;
grant select, insert, update, delete on public.publications to authenticated;
grant all on public.process_sync_log to service_role;
grant all on public.publication_sync_log to service_role;
grant all on public.publications to service_role;

notify pgrst, 'reload schema';

commit;
