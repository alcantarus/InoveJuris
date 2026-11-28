-- ============================================================================
-- OBSOLETO — NÃO EXECUTAR
-- 28/11/2026
--
-- Como a exclusão deve ser feita pela Storage API, o rollback também é pela
-- Storage API: reenviar os dois arquivos baixados antes da exclusão.
-- A tabela de backup guarda metadados, não os bytes dos arquivos.
--
-- Ver docs/GUIA-EXCLUSAO-ORFAOS-STORAGE-20261128.md
-- ============================================================================

select 'OBSOLETO: rollback é reenvio dos arquivos pela Storage API' as situacao;
