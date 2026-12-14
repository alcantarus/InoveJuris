# Manifesto de aplicação — fundação multiarea (14/12/2026)

> **SQL já aplicado. NÃO executar novamente no banco atual.**
> Estes arquivos são registro histórico fiel do que foi executado no projeto
> Supabase `inovejuris` (`jlhxzqsgmudkbjkynqdl`, PostgreSQL 17.6). Eles **não**
> foram aplicados por `supabase db push` (o banco não possui o schema de
> histórico `supabase_migrations`). Reexecutar a estrutura falharia; reexecutar o
> seed hoje falharia de propósito nas guardas (ver “Alteração posterior 003”).

## Aplicação

- Data/hora: **2026-12-14**, 19:47:27Z–19:48:08Z (UTC), como usuário `postgres`.
- Migration estrutural: 4 transações independentes (PASSO 1..4), 146/102/208/70 ms,
  cada uma com pós-check de metadados.
- Seed + vínculo: uma transação única (65 ms), com guardas de fotografia e
  pós-check antes do `COMMIT`.
- Ator do catálogo/seed: `users.id = 2` (superadmin).

## Arquivos versionados × SQL executado

| Arquivo versionado | Origem executada | sha256 do corpo executado | Situação |
|---|---|---|---|
| `supabase/migrations/20261214194700_fundacao_multiarea_estrutura.sql` | `002-fundacao-multiarea-migration.sql.draft` | `22430747282a80622f9b637d17168c68e09c0667417044a09c45eea7388761a4` | idêntico ao executado (só cabeçalho de aviso acrescentado) |
| `supabase/migrations/20261214194800_fundacao_multiarea_seed_catalogo_e_vinculo.sql` | `002-fundacao-multiarea-seed.sql` | `35e39797ba09beeece66a302d8e2d63df3f4673e2d6b7bca48e2dabd43af9502` | idêntico ao executado (só cabeçalho de aviso) |
| `docs/architecture/multiarea/002-fundacao-multiarea-precheck.sql` | `002-fundacao-multiarea-precheck.sql` | (verificação, não foi usada para escrever) | read-only |
| `docs/architecture/multiarea/002-fundacao-multiarea-postcheck.sql` | `002-fundacao-multiarea-postcheck.sql` | `58670f5d6450f4255721fc77347f93661f4dd6fcc7c5b4af65ccf996f85ddde9` | idêntico; retrata o estado ANTES do seed |
| `docs/architecture/multiarea/002-fundacao-multiarea-seed-verificacao.sql` | `002-fundacao-multiarea-seed-verificacao.sql` | `0109db215a191b58e36dfd5dc7339d1fb35918d320a2622cc96ef62eadef4c92` | idêntico; HISTÓRICO (estado pré-003) |
| `supabase/migrations/20261214200400_catalogo_codigos_trabalho_nautico.sql` | `003-catalogo-codigos-trabalho-nautico.sql` | (registro reproduzível, não byte a byte) | NÃO reaplicar; ver 003 |
| `docs/architecture/multiarea/003-catalogo-codigos-trabalho-nautico.md` | `003-catalogo-codigos-trabalho-nautico.md` | — | documentação da alteração 003 |
| `docs/architecture/multiarea/003-catalogo-codigos-verificacao-atual.sql` | novo | — | verificação read-only do estado ATUAL |

Os arquivos `002-...-precheck.sql`, `002-...-postcheck.sql` e
`002-...-seed-verificacao.sql` são **históricos**: refletem o estado de
14/12/2026 antes da 003 e hoje podem acusar divergência (por exemplo, itens do
catálogo “fora da fotografia” porque os códigos passaram a `trabalho`/`nautico`).
A verificação do estado atual é `003-catalogo-codigos-verificacao-atual.sql` e
`scripts/multiarea/checar-drift-multiarea.cjs`.

O seed do catálogo e o vínculo das 17 áreas foram executados **juntos e
atomicamente**; por isso permanecem em um único arquivo versionado, em vez de
dois arquivos que não corresponderiam ao SQL real.

> Hashes de corpo: calculados sobre o conteúdo em LF. Com `core.autocrlf=true`
> o Git pode converter para CRLF no checkout, sem alterar o SQL.

## Estado vivo no momento da aplicação (evidência)

- `legal_area_catalog`: 12 itens `active`, `created_by/updated_by = 2`.
- `law_areas`: 17/17 vinculadas; 0 órfãos; 0 destino duplicado no escopo;
  0 itens fora da fotografia; nomes e escopos preservados.
- 9 tabelas transacionais vazias; `clients` 115 linhas (`all_areas`), `inssPassword`
  preservada; nenhuma mudança em `contracts`/`legal_contracts`/processos/documentos.
- ACL: `anon`/`authenticated` sem privilégios nas 9 tabelas; `service_role` só
  `SELECT` (8 tabelas; nenhum em `client_area_credentials`); catálogo com
  `SELECT` para `authenticated` e `service_role`; RPC só `service_role`;
  0 grants a `PUBLIC`.

## Alteração posterior 003 (autorizada pelo responsável)

Em **2026-12-14T20:04:26Z**, depois da aplicação 002, dois itens do catálogo
foram alterados no banco vivo com `updated_by = 2`:

| id | antes | depois |
|---|---|---|
| `5ebc20ef-8135-4a3b-baae-6220cdb9cd39` | `direito_trabalho` / “Direito do Trabalho” / ordem 60 | `trabalho` / “Trabalho” / ordem 60 |
| `db302393-23ae-409a-b270-70a3f62551fb` | `direito_nautico` / “Direito Náutico” / ordem 50 | `nautico` / “Náutico” / ordem 50 |

- A alteração foi autorizada pelo responsável, simulada com `ROLLBACK` e
  aplicada em transação única como `postgres`; nomes, IDs, estados e vínculos
  foram preservados e o trigger `lac_identity_immutable_trg` foi reabilitado
  antes do `COMMIT`. Registro reproduzível em
  `supabase/migrations/20261214200400_catalogo_codigos_trabalho_nautico.sql`.
- O trigger está habilitado agora; alterar `code` exige bypass explícito
  (desabilitação dentro da transação), como fez a 003.
- O SQL 002 permanece intacto porque documenta o estado da data em que foi
  aplicado. Reexecutar o seed 002 hoje falharia na guarda de nome normalizado.
- A checagem de drift (`scripts/multiarea/checar-drift-multiarea.cjs`) usa o
  estado vivo atual (pós-003) como expectativa.

## Como conferir sem escrever

```bash
# requer DATABASE_URL (por exemplo em .env.local) e npm ci
node scripts/multiarea/checar-drift-multiarea.cjs
# ou as verificações read-only em docs/architecture/multiarea/
```

O script compara apenas metadados e definições: objetos, colunas, índices,
constraints, triggers, RLS/policies, ACL, códigos do catálogo e vínculos das
áreas. Não lê dados de clientes, sessões, credenciais ou `inssPassword`.
