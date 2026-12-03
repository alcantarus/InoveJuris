-- ROLLBACK — Fase 3D Lote 3: RLS restritiva PRODUÇÃO Onda 6E (Sync/LGPD) — 03/12/2026
-- PREPARADO, NÃO EXECUTADO.

begin;

drop policy if exists "L3 prod crud process_sync_log select" on public.process_sync_log;
drop policy if exists "L3 prod crud process_sync_log insert" on public.process_sync_log;
drop policy if exists "L3 prod crud process_sync_log update" on public.process_sync_log;
drop policy if exists "L3 prod crud process_sync_log delete" on public.process_sync_log;
drop policy if exists "L3 prod crud publication_sync_log select" on public.publication_sync_log;
drop policy if exists "L3 prod crud publication_sync_log insert" on public.publication_sync_log;
drop policy if exists "L3 prod crud publication_sync_log update" on public.publication_sync_log;
drop policy if exists "L3 prod crud publication_sync_log delete" on public.publication_sync_log;
drop policy if exists "L3 prod crud lgpd_consents select" on public.lgpd_consents;
drop policy if exists "L3 prod crud lgpd_consents insert" on public.lgpd_consents;
drop policy if exists "L3 prod crud lgpd_consents update" on public.lgpd_consents;
drop policy if exists "L3 prod crud lgpd_consents delete" on public.lgpd_consents;

notify pgrst, 'reload schema';
commit;
