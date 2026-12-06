-- ============================================================================
-- ROLLBACK - Convites de membros persistidos - 06/12/2026
--
-- Remove apenas as funções e a tabela criadas pela migração
-- supabase/migrations/20261206120000_member_invites.sql.
-- ATENÇÃO: a tabela guarda convites reais; só a remova se aceitar perder os dados.
-- ============================================================================

drop function if exists public.app_accept_member_invite(uuid, text);
drop function if exists public.app_preview_member_invite(text);
drop function if exists public.app_delete_member_invite(uuid, uuid);
drop function if exists public.app_revoke_member_invite(uuid, uuid);
drop function if exists public.app_resend_member_invite(uuid, uuid, text);
drop function if exists public.app_list_member_invites(uuid, uuid);
drop function if exists public.app_create_member_invite(uuid, text, text, text, uuid, text, text, int);

-- Mantenha a tabela se quiser preservar os convites; descomente para apagar:
-- drop table if exists public.member_invites;
