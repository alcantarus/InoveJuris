-- ROLLBACK — PERFIL DO VÍNCULO — 01/12/2026
-- Remove apenas a RPC criada pelo FORWARD-PERFIL-VINCULO.
-- Nao desfaz perfis ja gravados (role_id/role_key) nem auditoria.

begin;

drop function if exists public.app_unified_set_member_profile(uuid, bigint, uuid, bigint);

notify pgrst, 'reload schema';

commit;
