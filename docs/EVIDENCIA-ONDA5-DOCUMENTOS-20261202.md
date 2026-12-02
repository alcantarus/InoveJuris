# Evidência — Onda 5 Documentos / 3B (02/12/2026)

## Escopo

Onda 5 da Fase 3D/Frente 5: fechar a **3B (Documentos)** — guards de UI (`useCan`/`BtnAcao`), autorização de storage no servidor (`serverCan`) e Lote 2 RLS piloto em `test` para **`document_templates`, `template_variables` e `client_documents`**.

> **Status desta entrega:** **SQL aplicado e verificado** em 02/12/2026 (`situacao=OK`, 12/12 policies restritivas, `escopadas_test=12`, `backup_rows=9`). **Código publicado** no commit `c42d151` (push em `main`; deploy Vercel success). Validação manual em Homologação pendente. Produção continua nas flags `canAccess*` até o Lote 3.

## Código (publicado)

| Arquivo | Entrega |
|---|---|
| `app/documentos/page.tsx` | Guards trocados de flags diretas para `useCan`: `doc_generation.create` (aba Geração), `doc_templates.read` (aba Gestão), `documents.create` (upload de modelo). Upload de modelo oculto/limitado sem permissão; “Gerar Documento” virou `BtnAcao slug="doc_generation.create"`. |
| `lib/storage-policy.ts` | Modos `read \| write \| delete`. Em produção mantém as flags atuais (`canAccessClients`, `canAccessDocTemplates`, `canAccessDocGeneration`, `canAccessSettings`). Em `test` usa `serverCan` com as chaves CRUD (`documents.read/create/update/delete`, `doc_templates.read`, `doc_generation.create`, `settings.read/update`). |
| `lib/permissions.ts` | Ponte de produção `ADMIN_WRITE_FLAG`: `documents.create/update/delete → canAccessDocuments` (até o Lote 3). Em `test` vale o CRUD granular. |
| `app/api/storage/remove/route.ts` | Passa a autorizar com modo `delete` (antes usava `write`). |

- **Leitura de modelos** (`document_templates`/`template_variables`): liberada por `documents.read` **ou** `doc_templates.read` **ou** `doc_generation.create` (UI + storage + RLS).
- **Escrita de modelos** e **documentos de cliente**: `documents.create/update/delete`.
- **Validação local:** `npx tsc --noEmit` exit 0; `npm run build` exit 0 (20/20 páginas).

## SQL aplicado e verificado (02/12/2026)

- `docs/FORWARD-FASE3D-LOTE2-RLS-5-DOCUMENTOS-TEST-20261202.sql`
- `docs/VERIFY-FASE3D-LOTE2-RLS-5-DOCUMENTOS-TEST-20261202.sql`
- `docs/ROLLBACK-FASE3D-LOTE2-RLS-5-DOCUMENTOS-TEST-20261202.sql`

### Cobertura (12 policies `AS RESTRICTIVE`, escopo `environment='test'`)

| Tabela | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `document_templates` | `documents.read` OU `doc_templates.read` OU `doc_generation.create` | `documents.create` | `documents.update` | `documents.delete` |
| `template_variables` | `documents.read` OU `doc_templates.read` OU `doc_generation.create` | `documents.create` | `documents.update` | `documents.delete` |
| `client_documents` | `documents.read` | `documents.create` | `documents.update` | `documents.delete` |

- Backup em `public.backup_fase3d_lote2_rls_5_documentos_test_20261202`.
- Guard aborta reaplicação se as policies já existirem.
- Produção intocada: predicado `coalesce(environment,'production') <> 'test'` libera linhas de produção sem exigir CRUD.
- **`client_documents` é dado sensível:** a leitura também exige `documents.read` em `test`; o storage valida o prefixo do cliente/tenant antes de assinar URL.

### Resultado do VERIFY (obtido em 02/12/2026)

```json
{
  "situacao": "OK",
  "policies_encontradas": 12,
  "restritivas": 12,
  "escopadas_test": 12,
  "backup_rows": 9
}
```

> O VERIFY também traz um diagnóstico de policies legadas `D demo documentos %` em `client_documents`. O retorno do SQL Editor exibiu apenas o agregado final; se essas policies existirem, são `RESTRICTIVE` e ficam `AND`adas com as novas (exigiriam o legado `p8`, que hoje aponta para `documents.read`). Validar no teste manual; se um perfil com `documents.create` sem `documents.read` for bloqueado, rodar a correção no mesmo padrão do `FIX-DEMO-ESCRITA-CRUD` (OR `user_can`).

## Checklist de validação manual (após deploy em Homologação)

1. **Positivo — modelo:** com `documents.read/create` e `doc_templates.read`, abrir `/documentos`, enviar um `.docx` de teste, salvar modelo e excluir o modelo (`documents.create/delete`).
2. **Positivo — geração:** com `doc_generation.create`, gerar documento a partir de um modelo existente e baixar o resultado.
3. **Positivo — documentos do cliente:** em `/clientes/[id]` → aba Documentos, enviar arquivo (`documents.create`), abrir via URL assinada (`documents.read`) e remover (se aplicável).
4. **Negativo — sem `documents.read`:** a lista de documentos/modelos deve ficar vazia ou a rota deve responder 403; `GET /api/storage/signed-url` deve responder 403.
5. **Negativo — sem `documents.create`:** botão “Adicionar Documento”/upload de modelo desabilitado; `POST /api/storage/upload` deve responder 403.
6. **Negativo — sem `documents.delete`:** botão de excluir modelo desabilitado; `POST /api/storage/remove` deve responder 403.
7. **Produção:** confirmar que operações em `environment='production'` continuam funcionando pelas flags `canAccess*` (o SQL não deve restringir produção).

## Publicação (02/12/2026)

- **Commit:** `c42d151` — `feat(fase3d): onda 5 documentos com guards e rls test` (11 arquivos).
- **Push:** `origin/main` (`54cb3df..c42d151`).
- **Deploy Vercel:** automático pelo push em `main`; GitHub Deployment `8234767991` (`Production`) com estado **success** — “Deployment has completed”.
- **Produção:** `https://inove-juris.vercel.app` respondendo (tela de login).
- **Não versionados:** `mockup-inovejuris-permissoes.html` (untracked) e `tsconfig.tsbuildinfo` (artefato de build).

## Pendências / riscos

- **Validação manual em Homologação** (itens acima), incluindo o perfil sem `documents.*`.
- **Produção:** continua nas flags `canAccess*` (sem SQL de produção). A ponte `documents.* → canAccessDocuments` reativa os botões do módulo Documentos; como o storage de modelos ainda exige `canAccessDocTemplates` e o de documentos de cliente exige `canAccessClients`, um perfil com `canAccessDocuments` sem a flag específica verá o botão, mas o servidor responderá **403** (fail-closed). Revisar no Lote 3.
- **Policies legadas p8:** se `D demo documentos %` existirem, ficam `AND`adas com as novas; validar no teste manual um perfil com `documents.create` sem `documents.read`.
