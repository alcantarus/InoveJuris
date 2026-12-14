# Códigos do catálogo ajustados

Em 14/12/2026, por autorização do responsável, os códigos de `public.legal_area_catalog` foram alterados de `direito_trabalho` para `trabalho` e de `direito_nautico` para `nautico`.

A alteração foi simulada com `ROLLBACK` e aplicada em transação única como `postgres`. O trigger de identidade foi desabilitado apenas dentro da transação e estava habilitado no pós-check. Os IDs, nomes (`Trabalho` e `Náutico`), estados e vínculos de `law_areas` foram preservados: um vínculo para cada item.

O arquivo `002-fundacao-multiarea-seed.sql` permanece como registro histórico do seed originalmente aplicado. O script `003-catalogo-codigos-trabalho-nautico.sql` registra a alteração posterior e não deve ser reaplicado no banco atual.
