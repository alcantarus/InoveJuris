-- ============================================================================
-- Grants de leitura das colunas de estado da MFA (07/12/2026)
--
-- A tabela users usa GRANT por coluna. As colunas novas não herdaram o grant e
-- a tela de Organização recebia 403 (42501) ao listar os usuários.
--
-- SOMENTE estado (mfa_required/mfa_enabled). mfa_secret NUNCA é concedido ao
-- navegador - fica restrito a service_role.
-- ============================================================================

grant select (mfa_required, mfa_enabled) on public.users to authenticated;
