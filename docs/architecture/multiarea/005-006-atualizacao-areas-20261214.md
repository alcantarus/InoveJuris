# Atualização das áreas Criminal e Correspondência Jurídica

Em 14/12/2026, por decisão do responsável, o catálogo `penal`/`Penal` passou a `criminal`/`Criminal`. As áreas `law_areas.id` 23 (`test`) e 24 (`production`) tiveram apenas o nome alterado para `Criminal`. Os IDs, vínculos, organizações, ambientes e estados `is_enabled` foram preservados. O trigger `lac_identity_immutable_trg` foi desabilitado apenas durante a transação da alteração de código e foi reabilitado antes do commit.

“Correspondência Jurídica” (`correspondencia_juridica`) foi desativada no catálogo. A área 21 já estava desabilitada e permaneceu assim. O produto de produção vinculado à área 21 e o histórico foram preservados. Não houve exclusão física.

Ambas as operações foram ensaiadas com `ROLLBACK` e depois aplicadas em transações separadas. Os arquivos `005-...sql` e `006-...sql` registram as operações para auditoria; **não executar novamente no banco atual**. Eles estão em `docs/`, fora de `supabase/migrations`, para não serem reaplicados automaticamente por uma ferramenta de migrations.
