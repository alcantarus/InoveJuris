-- ============================================================================
-- FORWARD — backup_logs: ambiente, organizacao e autor no log de backup
-- Data: 01/12/2026
-- Ambiente declarado: production + test (banco unico)
--
-- Problema: `backup_logs` nao tem `environment`, `organization_id` nem
-- `actor_user_id`. O log fica global, sem como separar production/test nem
-- auditar qual organizacao executou o backup. `user_id` e uuid (legado) e nao
-- recebe o id numerico do usuario da sessao.
--
-- O que muda:
--   1. adiciona `environment` (production/test), com backfill pelo nome do
--      arquivo `backup_<ambiente>_...`;
--   2. adiciona `organization_id` (FK organizations) e `actor_user_id`
--      (FK users, bigint);
--   3. cria indice por ambiente/organizacao/data;
--   4. liga RLS e revoga acesso de anon/authenticated/PUBLIC;
--   5. mantem service_role, que e quem grava o log em /api/backup/generate.
--
-- O que NAO muda: nenhum dado de negocio, nenhuma policy p12 e nenhum
-- `user_id` existente. O campo `status` (success|error) permanece igual.
--
-- Para desfazer: ROLLBACK-BACKUP-LOGS-TENANT-20261201.sql
-- PREPARADO, NAO EXECUTADO. Aplicar somente no SQL Editor do Supabase.
-- ============================================================================

begin;

do $guard$
begin
  if to_regclass('public.backup_logs') is null then
    raise exception 'Abortado: public.backup_logs nao existe.';
  end if;

  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public'
       and table_name = 'backup_logs'
       and column_name = 'file_name'
  ) then
    raise exception 'Abortado: backup_logs.file_name nao existe; backfill nao e possivel.';
  end if;

  if to_regclass('public.organizations') is null then
    raise exception 'Abortado: public.organizations nao existe (FK organization_id).';
  end if;

  if to_regclass('public.users') is null then
    raise exception 'Abortado: public.users nao existe (FK actor_user_id).';
  end if;
end
$guard$;

-- 1. Colunas novas (nullable nesta etapa).
alter table public.backup_logs
  add column if not exists environment text,
  add column if not exists organization_id uuid,
  add column if not exists actor_user_id bigint;

-- 2. Backfill do ambiente pelo padrao do arquivo gerado pela aplicacao.
--    Linhas antigas desconhecidas caem em production (ambiente padrao
--    historico); nenhuma linha e apagada.
update public.backup_logs
   set environment = case
         when file_name ilike 'backup_test_%' then 'test'
         else 'production'
       end
 where environment is null;

alter table public.backup_logs
  alter column environment set default 'production';

alter table public.backup_logs
  alter column environment set not null;

-- 3. Constraints (adicionadas apenas se ainda nao existirem).
do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.backup_logs'::regclass
       and conname = 'backup_logs_environment_check'
  ) then
    alter table public.backup_logs
      add constraint backup_logs_environment_check
      check (environment in ('production', 'test'));
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.backup_logs'::regclass
       and conname = 'backup_logs_organization_id_fkey'
  ) then
    alter table public.backup_logs
      add constraint backup_logs_organization_id_fkey
      foreign key (organization_id)
      references public.organizations(id)
      on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.backup_logs'::regclass
       and conname = 'backup_logs_actor_user_id_fkey'
  ) then
    alter table public.backup_logs
      add constraint backup_logs_actor_user_id_fkey
      foreign key (actor_user_id)
      references public.users(id)
      on delete set null;
  end if;
end
$constraints$;

-- 4. Indice de consulta por ambiente/tenant.
create index if not exists idx_backup_logs_environment_org_created
  on public.backup_logs (environment, organization_id, created_at desc);

-- 5. RLS + lockdown. O log nao e lido pelo navegador; somente o servidor.
alter table public.backup_logs enable row level security;

revoke all on table public.backup_logs from PUBLIC;
revoke all on table public.backup_logs from anon;
revoke all on table public.backup_logs from authenticated;

grant select, insert, update, delete on table public.backup_logs to service_role;

notify pgrst, 'reload schema';

select current_database() as database,
       'production + test' as ambiente_declarado,
       now() as aplicado_em,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'backup_logs'
           and column_name in ('environment', 'organization_id', 'actor_user_id')) as colunas_novas,
       (select count(*) from pg_constraint
         where conrelid = 'public.backup_logs'::regclass
           and conname in (
             'backup_logs_environment_check',
             'backup_logs_organization_id_fkey',
             'backup_logs_actor_user_id_fkey'
           )) as constraints_novas,
       (select count(*) from pg_indexes
         where schemaname = 'public' and tablename = 'backup_logs'
           and indexname = 'idx_backup_logs_environment_org_created') as indice_criado,
       (select count(*) from public.backup_logs where environment is null) as linhas_sem_ambiente,
       case
         when (select count(*) from information_schema.columns
                where table_schema = 'public' and table_name = 'backup_logs'
                  and column_name in ('environment', 'organization_id', 'actor_user_id')) = 3
          and (select count(*) from public.backup_logs where environment is null) = 0
           then 'OK'
         else 'CONFERIR'
       end as situacao;

commit;
