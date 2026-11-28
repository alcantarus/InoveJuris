-- ============================================================================
-- OBSOLETO — NÃO EXECUTAR
-- 28/11/2026
--
-- Este arquivo tentava `DELETE` direto em storage.objects e falha com:
--   42501: Direct deletion from storage tables is not allowed.
--          Use the Storage API instead.
-- Causa: trigger de proteção storage.protect_delete().
--
-- Use em seu lugar:
--   docs/GUIA-EXCLUSAO-ORFAOS-STORAGE-20261128.md
--   docs/BACKUP-ORFAOS-STORAGE-20261128.sql
--   docs/VERIFY-ORFAOS-STORAGE-20261128.sql
-- ============================================================================

select 'OBSOLETO: usar GUIA-EXCLUSAO-ORFAOS-STORAGE-20261128.md' as situacao;
