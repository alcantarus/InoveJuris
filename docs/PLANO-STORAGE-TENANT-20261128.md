# Plano — Storage com path por tenant (28/11/2026)

> **PREPARADO, NÃO EXECUTADO, NÃO COMITADO.** Nenhum arquivo do Storage foi
> apagado. Nenhum SQL foi rodado pelo agente.

## 1. Diferença do F6b histórico

O **F6b de 18/11** tornou os 3 buckets privados e removeu 17 policies — isso já
está aplicado (`0 buckets públicos`, `0 policies`). Não reexecutar.

Esta etapa é a **nova:**
`organization_id/` no início do path de cada objeto, para separar arquivos por
tenant no mesmo bucket.

## 2. Estado medido

`VERIFY-PASSO-8-ESTADO-20261128.sql` mostrou:

- `buckets_publicos = 0` — F6b histórico OK;
- `objetos_sem_prefixo = 38` — paths ainda do formato antigo.

`VERIFY-STORAGE-TENANT-MAPEAMENTO-20261128.sql` foi rodado: dos 38 objetos sem
prefixo, **28 não têm referência**. O usuário confirmou que excluiu o template
de `test` e que os demais arquivos são de `production`.

**Decisão registrada em 28/11:** nenhum objeto do Storage será apagado.

- Em `marketing` e `client_documents`, órfãos vão para **produção** (usuário
  confirmou que o template excluído era de `test`, os demais são produção).
- Em `templates`, **não há fallback cego**: o usuário confirmou que
  `confissao-de-divida` é de `test` e `teste01`/`contrato` são de `production`.
  O `FORWARD` **aborta** se houver objeto sem referência nesse bucket, para não
  colocar um modelo de homologação na produção.
- O diagnóstico focado mostrou 5 objetos: 3 com modelo (`teste01`,
  `confissao-de-divida`, `Contrato`) e 2 órfãos (`clients.docx`, `clients1.docx`).
  O usuário autorizou **excluir somente esses dois órfãos** e, em 28/11,
  decidiu **não fazer download nem backup**. Como não há linha em
  `document_templates`, não existe referência a apagar. O `DELETE` por SQL é
  bloqueado por `storage.protect_delete()` (`42501`), então a exclusão é pela
  Storage API conforme `docs/GUIA-EXCLUSAO-ORFAOS-STORAGE-20261128.md`.
  `FORWARD/ROLLBACK-DELETE...` estão marcados como obsoletos.

## 3. Arquivos preparados

| Arquivo | Função |
|---|---|
| `VERIFY-STORAGE-TENANT-MAPEAMENTO-20261128.sql` | diagnóstico somente-leitura |
| `FORWARD-STORAGE-TENANT-PREFIXO-20261128.sql` | backup + gate + renomeação dos paths + atualização das referências |
| `VERIFY-STORAGE-TENANT-PREFIXO-20261128.sql` | conferência pós-migração |
| `ROLLBACK-STORAGE-TENANT-PREFIXO-20261128.sql` | remove o prefixo, sem apagar arquivos |

Backups criados no banco: `backup_storage_objects_tenant_20261128`,
`backup_client_doc_paths_tenant_20261128`,
`backup_doc_template_paths_tenant_20261128`,
`backup_birthday_paths_tenant_20261128`.

## 4. Código preparado (ainda não comitado)

- `lib/storage-server.ts`: helpers `hasOrganizationPrefix`,
  `withOrganizationPrefix`, `stripOrganizationPrefix`.
- `lib/storage-policy.ts`: valida que, se o path já tem org, ela é exatamente a
  da sessão; para `client_documents`, ignora o prefixo ao ler o `clientId`.
- `app/api/storage/upload/route.ts`, `signed-url/route.ts`, `remove/route.ts`:
  passam a prefixar o path com `ctx.organizationId` antes de acessar o Storage.

Validação local: `tsc` OK; `eslint` OK.

## 5. Ordem obrigatória

1. ~~Excluir os 2 órfãos pela Storage API e rodar
   `VERIFY-ORFAOS-STORAGE-20261128.sql`~~ — **concluído em 28/11**: ambos
   retornaram `200` com `removed: true`; `VERIFY` fechou com
   `orfaos_restantes = 0`, `objetos_templates = 3`, **OK**.
   `VERIFY-STORAGE-TENANT-MAPEAMENTO` rodado: `objetos_sem_prefixo = 36`,
   `sem_referencia = 27`, `buckets_publicos = 0`,
   `situacao = OK — órfãos vão para produção`.
   `VERIFY` reescrito para resposta única e rodado às 19:08:59Z:
   `templates_sem_referencia = 0`, `outros_sem_referencia = 27`,
   `buckets_publicos = 0`, **`situacao_forward = OK PARA FORWARD`**.
   `proxima_acao`: publicar código e rodar `FORWARD-STORAGE-TENANT-PREFIXO`.
2. Rodar `VERIFY-STORAGE-TENANT-MAPEAMENTO` e conferir as linhas `mapeamento`
   por bucket. `sem_referencia` em `templates` deve ser `0`; nos outros buckets
   é informativo.
3. **Publicar o código primeiro** (commit/deploy com pedido explícito).
4. ~~Rodar `FORWARD-STORAGE-TENANT-PREFIXO` no SQL Editor~~ — **executado em
   28/11**: `objetos_sem_prefixo = 0`, `backup_objetos = 36`,
   `buckets_publicos = 0`.
5. ~~Rodar `VERIFY-STORAGE-TENANT-PREFIXO`~~ — **concluído em 28/11**:
   `objetos (36)`, `client_documents (0)`, `document_templates (3)`,
   `birthday_templates (6)` e `buckets (3)` todos com `divergente = 0` e
   `situacao = OK`. Resumo em
   `docs/VERIFY-STORAGE-TENANT-PREFIXO-RESUMO-20261128.sql`.
6. Validar telas: cliente (upload/abrir documento), documentos (upload/download
   de DOCX), marketing (imagem do cartão), gerador de aniversário, IA sobre
   imagem e remoção de arquivos.
7. Se precisar voltar: `ROLLBACK-STORAGE-TENANT-PREFIXO` e/ou
   `ROLLBACK-DELETE-STORAGE-ORFAOS-TEMPLATES`.

Não rodar o `FORWARD` antes do deploy: o banco ficaria com paths prefixados e o
código antigo não saberia lê-los.

## 6. Restrições

- Nenhum `UPDATE`/`DELETE` em dado de negócio sem autorização explícita.
- Todo SQL em arquivo `docs/*.sql`, uma célula, com `environment` declarado.
- Sem credencial no chat; sem dumps ou linhas completas de prévia.
- Não comitar/publicar sem pedido explícito.
