-- ROLLBACK — Item 4 / Fase C: gestao de membros
-- Remove somente as 4 RPCs criadas pelo FORWARD.
-- Nao altera user_organizations nem audit_logs.
-- O backup de user_organizations da Fase 1 e preservado.

begin;

drop function if exists public.app_org_remove_member(uuid, bigint);
drop function if exists public.app_org_update_member_role(uuid, bigint, text);
drop function if exists public.app_org_invite_member(uuid, text, text);
drop function if exists public.app_org_members(uuid);

commit;
