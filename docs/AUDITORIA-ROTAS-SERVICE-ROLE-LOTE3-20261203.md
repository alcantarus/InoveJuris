# Auditoria estática — rotas `service_role` no Lote 3

**Data:** 03/12/2026  
**Status:** auditoria estática concluída; nenhuma rota foi executada ou alterada.  
**Objetivo:** verificar se rotas que usam `service_role` (e portanto ignoram RLS) possuem guarda de sessão/permissão antes do switch de produção para CRUD.

---

## 1. Método

Varredura estática de `app/api/**/route.ts` procurando:

- uso de `createServiceRoleClient` / cliente de service role;
- presença de `requireSessionContext`, `requireAdminContext`, `requireSuperadminContext`, `serverCan` ou `authorizeStoragePath`;
- métodos HTTP exportados;
- operações de escrita/leitura sensível.

O `service_role` **bypassa RLS**. Portanto, a proteção real dessas rotas depende do guard de aplicação, não das policies.

---

## 2. Resultado geral

**Nenhuma rota com `service_role` está totalmente sem guarda.**

Todas as rotas que usam `service_role` para ler ou gravar dados de tenant têm ao menos:

- sessão válida (`requireSessionContext`), ou
- permissão administrativa (`requireAdminContext`), ou
- superadmin (`requireSuperadminContext`), ou
- `serverCan(...)`, ou
- `authorizeStoragePath(...)` (que chama `requireSessionContext` + permissão).

---

## 3. Rotas com `service_role`

| Rota | Guarda atual | Escrita/leitura sensível | Avaliação |
|---|---|---|---|
| `app/api/ai/generate/route.ts` | `requireSessionContext()` + `serverCan(<kind>)` | Não grava dados de tenant; usa `service_role` só para validar sessão | OK. Cada `kind` exige a chave do módulo: `dashboard.read`, `tasks.read`, `leads.read`. |
| `app/api/auth/email/callback/route.ts` | `requireAdminContext('settings')` + `serverCan('settings.update')` | Grava credenciais/estado OAuth de e-mail | OK. Mutação exige `settings.update`. |
| `app/api/backup/generate/route.ts` | `requireAdminContext('settings')` + `serverCan('backup.create')` | Gera backup | OK. |
| `app/api/backup/restore/route.ts` | `requireSuperadminContext()` | Restaura backup | OK. |
| `app/api/db/status/route.ts` | `requireSessionContext()` | Status do banco | OK (somente leitura). |
| `app/api/djen-sync/route.ts` | `requireSessionContext()` + `serverCan('publicacoes.create')` | Captura e grava publicações | OK. Escrita alinhada ao catálogo/RLS de homologação. |
| `app/api/process-sync/route.ts` | `requireSessionContext()` + `serverCan('processes.update')` | Sincroniza processo | OK. Ponte `processes.update -> canAccessProcesses` em `flags`. |
| `app/api/processes/[id]/refresh-publications/route.ts` | `requireSessionContext()` + `serverCan('publicacoes.update')` | Atualiza publicações do processo | OK. Escrita alinhada ao catálogo/RLS de homologação. |
| `app/api/processes/[id]/timeline/route.ts` | `requireSessionContext()` + `serverCan('processes.read')` | Leitura de timeline | OK. |
| `app/api/settings/route.ts` | Sessão opcional; sem `serverCan` no GET | Lê configurações sanitizadas | Intencional para login/primeira carga; não retorna segredos crus (`smtp_config` é sanitizado). Manter sob observação. |
| `app/api/settings/audit/cleanup/route.ts` | `requireAdminContext('audit')` + `serverCan('audit.delete')` | Apaga `audit_logs` | OK. Exclusão separada da leitura (`audit.delete`). |
| `app/api/settings/rbac/route.ts` | `requireSuperadminContext()` | Altera perfis/permissões | OK. |
| `app/api/settings/smtp/test/route.ts` | `requireAdminContext('settings')` + `serverCan('settings.update')` | Testa SMTP | OK. |
| `app/api/settings/update/route.ts` | `requireAdminContext('settings')` + `serverCan('settings.update')` | Grava configurações | OK. |

---

## 4. Rotas de storage

`app/api/storage/upload`, `remove` e `signed-url` não importam `service_role` diretamente, mas usam `getStorageServiceClient()`.

As três passam por `authorizeStoragePath(bucket, path, mode)`, que:

1. chama `requireSessionContext()`;
2. valida permissão por bucket/modo;
3. valida o prefixo de organização e o cliente do ambiente.

**No switch do Lote 3**, `lib/storage-policy.ts` passa a usar o mesmo mapa CRUD já validado em homologação:

- `client_documents`: `documents.read/create/delete`;
- `templates`: `documents.read`, `doc_templates.read`, `doc_generation.create` (leitura); `documents.create/delete` (escrita);
- `marketing`: `settings.read/update`.

---

## 5. Decisões de alinhamento (03/12/2026)

Todas as ressalvas foram decididas e implementadas no patch local:

1. **`djen-sync`** → exige `publicacoes.create` (mesma chave do botão da UI).
2. **`refresh-publications`** → exige `publicacoes.update` (a rota escreve em `publications`).
3. **`settings/audit/cleanup`** → exige `audit.delete` (nova chave no catálogo).
4. **`auth/email/url` + `callback`** → exigem `settings.update` (o callback grava tokens em `system_settings`).
5. **`ai/generate`** → exige a chave do módulo por `kind`:
   - `dashboard_insight` → `dashboard.read`;
   - `task_subtasks` → `tasks.read`;
   - `lead_score` / `lead_insights` → `leads.read`.

Como `audit.delete` e `tasks.*` não existiam no catálogo, o lote inclui:

- `docs/FORWARD-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` — cria as 5 chaves e concede cada uma aos perfis que já possuem a chave de referência (`audit.read` / `dashboard.read`), em todos os ambientes, com tabela de backup para rollback;
- `docs/VERIFY-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` — prova catálogo, grants, paridade e matriz por perfil;
- `docs/ROLLBACK-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` — remove exatamente o que o FORWARD inseriu.

Em `lib/permissions.ts`, o mapa `ADMIN_WRITE_FLAG` ganhou as pontes `publicacoes.create/update`, `processes.update`, `audit.delete` e `tasks.*` para que o modo `flags` continue com o RBAC grosso atual até o switch — sem fail-closed prematuro.

---

## 6. Conclusão

- **Gate A2:** aprovado; as ressalvas de granularidade foram decididas e alinhadas ao catálogo de homologação.
- O switch de `serverCan` pode ser preparado com segurança, mantendo `permissions_mode=flags` por default.
- O código já compila (`npx tsc --noEmit`) e o build passa (`npm run build`).
- Falta executar o FORWARD/VERIFY do alinhamento granular e revalidar as rotas em homologação antes do switch de produção para `shadow`/`crud`.
- O `service_role` continua exigindo guarda de aplicação; nenhuma policy de RLS substitui esses guards.

---

## 7. Próximo passo

1. Rodar `docs/FORWARD-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` no SQL Editor.
2. Rodar `docs/VERIFY-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` e confirmar `paridade_pendente = []`.
3. Validar em homologação, por perfil, as rotas alteradas (sync de publicações, refresh, limpeza de auditoria, OAuth de e-mail e IA).
4. Rodar a matriz de perfis (`docs/VERIFY-FASE3D-LOTE3-MATRIZ-PERFIS-PROD-20261203.sql`) e enviar o JSON.
5. Revisar o patch local e pedir autorização explícita de commit/push/deploy.

Nenhum commit/push/deploy deve ser feito sem pedido explícito.
