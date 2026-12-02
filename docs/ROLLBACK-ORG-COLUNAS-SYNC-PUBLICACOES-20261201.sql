-- ROLLBACK: organization_id em publications, process_sync_log, publication_sync_log
-- Data: 2026-12-01
-- Reverte FORWARD-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql
-- Não remove P0. Agente não executa SQL.

begin;

-- 1) Remover policies restritivas criadas pelo FORWARD
drop policy if exists "R org process_sync_log" on public.process_sync_log;
drop policy if exists "W org process_sync_log" on public.process_sync_log;
drop policy if exists "R org publication_sync_log" on public.publication_sync_log;
drop policy if exists "W org publication_sync_log" on public.publication_sync_log;
drop policy if exists "R org publications" on public.publications;
drop policy if exists "W org publications" on public.publications;

-- 2) Restaurar grants originais (compatíveis com migrações iniciais)
grant all on public.process_sync_log to anon, authenticated, service_role;
grant all on public.publication_sync_log to anon, authenticated, service_role;
grant all on public.publications to anon, authenticated, service_role;

-- 3) Índices
drop index if exists public.process_sync_log_org_env_idx;
drop index if exists public.publication_sync_log_org_env_idx;
drop index if exists public.publications_org_env_idx;

-- 4) FKs
alter table public.process_sync_log drop constraint if exists process_sync_log_organization_id_fkey;
alter table public.publication_sync_log drop constraint if exists publication_sync_log_organization_id_fkey;
alter table public.publications drop constraint if exists publications_organization_id_fkey;

-- 5) Colunas (remove dados de backfill)
alter table public.process_sync_log drop column if exists organization_id;
alter table public.publication_sync_log drop column if exists organization_id;
alter table public.publications drop column if exists organization_id;

notify pgrst, 'reload schema';

commit;
