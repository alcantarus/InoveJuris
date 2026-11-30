-- ROLLBACK — FASE 3, PARTE 1: remove as funcoes novas.
-- Nao mexe em dados, policies, flags nem nas tabelas de backup.
-- Rode DEPOIS dos rollbacks de RLS e BACKFILL (eles dependem destas funcoes).

begin;

drop function if exists public.app_unified_replace_access(uuid, bigint, uuid, text[]);
drop function if exists public.app_my_permissions(uuid);
drop function if exists public.user_alias_slugs(text);
drop function if exists public.user_permissions_for(bigint, uuid);
drop function if exists public.user_can_any_for(bigint, uuid, text[]);
drop function if exists public.user_can_for(bigint, uuid, text);

notify pgrst, 'reload schema';

commit;
