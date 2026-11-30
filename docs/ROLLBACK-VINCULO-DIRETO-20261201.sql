-- ROLLBACK — vinculo direto. Remove somente a RPC nova.
begin;
drop function if exists public.app_unified_link_member(uuid,bigint,uuid);
commit;
