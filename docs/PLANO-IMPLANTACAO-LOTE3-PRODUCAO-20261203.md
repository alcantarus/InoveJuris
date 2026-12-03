# Plano de implantação — Lote 3 (switch CRUD em Produção)

**Data:** 03/12/2026  
**Status:** medição de produção executada em 03/12/2026 (`situacao=OK`, sem membros comuns em produção); auditoria de rotas concluída; **reauditoria de chaves CRUD faltantes concluída em 03/12/2026**; patch de `PERMISSIONS_MODE` + alinhamento granular aplicado localmente, **não commitado**; FORWARD/VERIFY/ROLLBACK do alinhamento granular **remontados** para incluir chaves faltantes; leituras diretas de flags na UI alinhadas a `can()`; VERIFY da matriz de perfis preparado, **aguardando execução do usuário**. **Nada foi alterado em produção.**

Evidências:
- `docs/EVIDENCIA-FASE3D-LOTE3-MEDICAO-PROD-20261203.md`
- `docs/AUDITORIA-ROTAS-SERVICE-ROLE-LOTE3-20261203.md`
- `docs/VERIFY-FASE3D-LOTE3-MATRIZ-PERFIS-PROD-20261203.sql` (read-only, a executar)
- `docs/FORWARD-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` (preparado, NÃO executado)
- `docs/VERIFY-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` (read-only, a executar)
- `docs/ROLLBACK-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` (preparado)

> Regra operacional: o agente **não executa SQL**. FORWARD/VERIFY/ROLLBACK são preparados e o usuário roda no SQL Editor do Supabase. Nenhum item é marcado como concluído sem VERIFY, teste manual ou deploy confirmado.

---

## 1. Objetivo

Fazer o CRUD (`user_can_for` / `app_my_permissions` / `role_permissions` + `user_permission_overrides`) ser a **fonte única de verdade em produção**, encerrando a decisão por flags `canAccess*`.

Hoje:
- `serverCan` usa flags quando `ctx.environment !== 'test'` (`lib/server-auth.ts`);
- `storage-policy` usa flags em produção (`lib/storage-policy.ts`);
- `auth.can()` em produção cai em `canFromFlags` (`lib/auth.tsx`);
- `ADMIN_WRITE_FLAG` (`lib/permissions.ts`) é a ponte que cobre escritas sem flag própria até o Lote 3.

Depois:
- produção decide por CRUD, fail-closed;
- flags permanecem apenas como legado/depreciação, sem `DROP`;
- `service_role` continua exigindo `serverCan` explícito nas rotas sensíveis.

---

## 2. Parâmetro: o que já foi validado em Homologação

| Camada | Homologação (`environment='test'`) | Evidência |
|---|---|---|
| Decisão no servidor | `serverCan` chama `user_can_for` (fallback só se função ausente) | `lib/server-auth.ts` |
| Decisão no cliente | `can()` usa chaves CRUD de `app_my_permissions` | `lib/auth.tsx`, Fase 3 |
| Storage | `bucket→slug` por CRUD | `lib/storage-policy.ts`, Onda 5 |
| UI/guards | `useCan`/`BtnAcao` nas ondas 1, 2, 3A, 4A, 4B, 5 | `docs/CHECKPOINT-20261202.md` |
| RLS DB | Policies `AS RESTRICTIVE` escopadas a `coalesce(environment,'production') <> 'test' OR user_can(...)` | `docs/FORWARD-FASE3D-LOTE2-*.sql` |
| Dados | Lotes 1B, 1B-OVERRIDES e 1C aplicados/verificados; matriz de perfis pronta | `docs/ESTADO-ATUAL-20261201.md`, `docs/CHECKPOINT-20261202.md` |
| Cashflow CRUD | `cashflow.create/update/delete` aplicados/verificados em 02/12 | `docs/VERIFY-CASHFLOW-CRUD-KEYS-20261202.sql` |
| Granularidade de escrita | Rotas alinhadas: `publicacoes.create/update`, `settings.update`, `audit.delete` (nova), `tasks.*` (nova), AI por `kind` | `docs/AUDITORIA-ROTAS-SERVICE-ROLE-LOTE3-20261203.md` |

**Ressalvas antes do switch:** validação manual da Onda 5 pendente; checklist manual restante da 4B postergado; validação formal das Ondas 2/3/4 pendente. Onda 0 (reauditoria de chaves faltantes) adicionou novas chaves e correções de guarda que precisam ser aplicadas/validadas.

---

## 3. Reauditoria de chaves CRUD faltantes (03/12/2026)

### 3.1 Metodologia

Auditoria estática cruzando:
- catálogo SQL (`docs/*.sql` com `insert into public.permissions`);
- uso de slugs no código (`serverCan`, `useCan`, `BtnAcao`, `can()`, literais);
- operações de escrita em UI/API (`.insert/.update/.upsert/.delete`, rotas `service_role`);
- mapas de compatibilidade (`lib/permissions.ts`, `lib/server-auth.ts`, `lib/storage-policy.ts`, `app/organizacao/page.tsx`).

### 3.2 Gaps confirmados

| # | Achado | Evidência | Impacto | Ação recomendada |
|---|---|---|---|---|
| G1 | `advogados` exclui sem guarda de permissão | `app/advogados/page.tsx:237-243,339-343` botão `<button>` puro; catálogo já tem `lawyers.delete` | Usuário com acesso ao módulo pode excluir sem checagem UI/CRUD | Trocar por `BtnAcao slug="lawyers.delete"` |
| G2 | `indicadores` usa `indicators.read` para criar/editar/excluir/comissões | `app/indicadores/page.tsx:479,572,581,637,645,774,968,997,1076,1135`; catálogo só tem `indicators.read` | Granularidade falsa: quem lê pode escrever/excluir | Criar `indicators.create/update/delete`; alinhar UI/guards |
| G3 | `produtos` usa `products.update` para excluir | `app/produtos/page.tsx:77`; catálogo sem `products.delete` | Sem chave destrutiva própria | Criar `products.delete`; alinhar UI |
| G4 | `doencas` usa chaves de `products.*` e tabela própria `diseases` | `app/doencas/page.tsx:43,55,151,278`; `lib/permissions.ts` mapeia `/doencas`→`products.read` | Módulo sem chaves próprias; difícil auditar/RLS granular | Criar `diseases.read/create/update/delete`; alinhar menu, UI, RLS e organizacao |
| G5 | Templates de documento usam chaves `documents.*` em vez de `doc_templates.*` | `app/documentos/page.tsx:790,887` usa `documents.create/delete` para template; `handleDeleteTemplate` apaga `template_variables`/`document_templates`; catálogo tem `doc_templates.create/update/read` sem `delete` | Inconsistência catálogo x código; storage-policy já trata templates | Criar `doc_templates.delete`; alinhar UI para `doc_templates.create/update/delete`; revisar storage-policy |
| G6 | `TaskKanban` sem guards CRUD | `components/tasks/TaskKanban.tsx` cria/edita/exclui tarefas e colunas sem `useCan/BtnAcao`; lote3 forward já prevê `tasks.*` | Escrita de tarefas/kanban sem proteção UI | Adicionar guards `tasks.create/update/delete`; colunas: `tasks.update` (criar/renomear) e `tasks.delete` ou `tasks.update` (excluir), decisão explícita |
| G7 | `MarketingTab` sem guards defensivos no componente | `components/settings/MarketingTab.tsx:440,481` exclui `birthday_templates/messages` sem `useCan/BtnAcao` | Depende só da guarda da página/pai | Confirmar guarda pai; adicionar `settings.update` defensivo no componente |
| G8 | `clientes-v2` tem delete sem guarda e parece rota legada | `app/clientes-v2/page.tsx:245-248,316` | Superfície roteável sem proteção | Proteger com `clients.delete` ou aposentar/remover rota |
| G9 | Exclusão de prazo usa `prazos.update` | `components/prazos/DeleteDeadlineModal.tsx:114`, `app/prazos/page.tsx`, `app/calendario/page.tsx:372` | Sem chave destrutiva própria | Criar `prazos.delete` ou registrar decisão formal de manter `prazos.update` |
| G10 | `db/status` exige só sessão | `app/api/db/status/route.ts` usa `requireSessionContext()` e service_role | Qualquer usuário autenticado lê status do banco | Exigir `settings.read`/superadmin (decisão) |

### 3.3 Itens avaliados sem nova chave CRUD (por ora)

| Item | Evidência | Decisão recomendada |
|---|---|---|
| `notificacoes` delete/update | `app/notificacoes/page.tsx` filtra por `user_id` + `environment` | Operação pessoal; não criar chave RBAC por ora. Confirmar RLS/escopo por `user_id`. |
| `leads` descartar | `app/leads/page.tsx:206` usa `leads.update` e altera status | Sem delete físico; manter `leads.update`. |
| `receivables` | Sem delete físico encontrado; ações são update/estorno | Não criar `receivables.delete` agora. |
| `publicacoes` | Sem delete encontrado | Não criar `publicacoes.delete` agora. |
| `calendario` eventos | Sem delete de evento encontrado; há delete de prazo | Não criar `calendario.delete` agora. |
| `reports.create` | Existe no catálogo; sem uso explícito na UI | Manter reservado; alinhar quando houver ação protegida de geração/exportação. |
| `doc_templates.create/update` | Existem no catálogo; UI usa `documents.create` | Não criar novas chaves; corrigir código para usar `doc_templates.*`. |

### 3.4 Chaves novas propostas no FORWARD granular

O `FORWARD-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` foi remontado para criar/espelhar:

| Nova chave | Referência de espelhamento | Motivo |
|---|---|---|
| `audit.delete` | `audit.read` | limpeza de auditoria |
| `tasks.read/create/update/delete` | `dashboard.read` | tarefas/kanban/IA |
| `products.delete` | `products.update` | exclusão de produto |
| `diseases.read` | `products.read` | módulo próprio doenças |
| `diseases.create` | `products.create` | módulo próprio doenças |
| `diseases.update/delete` | `products.update` | módulo próprio doenças |
| `indicators.create/update/delete` | `indicators.read` | UI atual usa read para escrever |
| `doc_templates.delete` | `documents.delete` | UI atual usa documents.delete em template |
| `prazos.delete` | `prazos.update` | UI atual usa prazos.update para excluir prazo |

**Todas as novas chaves são aditivas e espelhadas para preservar o comportamento atual.** Após o switch CRUD, os perfis podem ser apertados pela Central de Acessos.

---

## 4. Superfície de mudança

| Arquivo | Hoje | Lote 3 |
|---|---|---|
| `lib/server-auth.ts` | `environment !== 'test'` → `flagAllows()` | CRUD em produção; fallback de função ausente vira fail-closed no modo final |
| `lib/storage-policy.ts` | `environment !== 'test'` → `flagAllows(...)` | CRUD por bucket/modo; alinhar templates a `doc_templates.*` |
| `lib/auth.tsx` | `isDemo` → CRUD; senão flags | CRUD em produção via `app_my_permissions` |
| `lib/permissions.ts` | `PERMISSION_FLAG` + `ADMIN_WRITE_FLAG` | manter legado; completar pontes das novas chaves |
| `app/organizacao/page.tsx` | módulos/chaves atuais | incluir `diseases.*`, `products.delete`, `indicators.*`, `doc_templates.delete`, `prazos.delete` |
| UI/API afetadas | guards inconsistentes | corrigir G1-G10 antes do switch |
| Rotas `service_role` | guardas parciais | 100% das rotas sensíveis com guarda explícita |

---

## 5. Fases

### Fase A — Preparação (sem mudança de comportamento)

| Passo | Ação | Gate |
|---|---|---|
| A1 | Medição read-only de produção | `situacao=OK` (já executado) |
| A2 | Auditoria estática de rotas `service_role` | Concluída; manter vigilância em rotas novas |
| A3 | Reauditoria de chaves CRUD faltantes | **Concluída**; gaps G1-G10 registrados |
| A4 | Decidir chaves novas e espelhamentos | Confirmar tabela 3.4 antes de executar FORWARD |
| A5 | Aplicar FORWARD granular remontado em homologação | `VERIFY` com `paridade_pendente=[]` e catálogo completo |
| A6 | Corrigir código/UI/API para consumir novas chaves | G1-G10 tratados; sem regressão de build |
| A7 | Validar matriz de perfis de produção | `VERIFY` read-only `situacao=OK` |
| A8 | Atualizar ADMIN_WRITE_FLAG/MENU_PERMISSION/storage-policy/organizacao | Sem chave nova órfã |

### Fase B — Shadow / dual-read

- Código calcula flags e CRUD; **decide por flags**.
- Loga divergência: “flag permitiria / CRUD negaria” e o inverso.
- Gate: 0 divergências relevantes por janela acordada; corrigir dados/perfis antes do switch.

### Fase C — Switch

1. `serverCan`: CRUD em produção no modo `crud`.
2. `storage-policy`: CRUD em produção.
3. `auth.can()`: CRUD em produção.
4. `ADMIN_WRITE_FLAG`/`PERMISSION_FLAG`: legado, sem decisão.
5. Deploy gradual: piloto interno/empresa → geral. `permissions_mode` permite rollback sem redeploy.

### Fase D — RLS em produção

Os pilotos Lote 2 em `test` têm escape explícito (`<> 'test'`). Para paridade, preparar policies prod equivalentes por onda, sempre `AS RESTRICTIVE`, sem remover P0. `organizations` é catálogo global (sem `environment`) e exige desenho próprio.

### Fase E — Observação e encerramento

Smoke prod, observação, desligar shadow, depreciação (`COMMENT ON`, sem `DROP`) e registro de evidência.

---

## 6. Riscos

| Risco | Mitigação |
|---|---|
| Chave nova criada mas não consumida no código | A6 obriga alinhamento de UI/API/storage-policy/organizacao |
| Espelhamento amplia acesso indevido | Espelhamento é da referência atual; preservar comportamento e apertar depois na Central |
| `diseases.*` separado de `products.*` gera confusão | Mapear menu, RLS, storage/UI e documentar migração de slugs |
| `doc_templates.*` divergente de `documents.*` | Alinhar UI + storage-policy + catálogo no mesmo lote |
| Backfill divergente | medição → backup → VERIFY `divergencias=0` → shadow |
| `role_id` nulo / vínculo inconsistente | gate A1 antes de qualquer escrita |
| Rota `service_role` sem guarda | auditoria A2 + revisão de rotas novas |
| RLS prod não aplicada junto | Fase D como parte do encerramento da paridade |
| `organizations` sem `environment` | não reutilizar template `test` |
| Fallback de `user_can_for` ausente em prod | fail-closed no modo final |
| Storage divergente | usar mapa CRUD já validado em `test` |

---

## 7. Rollback

- Código: voltar `permissions_mode` para `flags` (ou reverter deploy).
- Dados: `ROLLBACK-FASE3D-LOTE3-BACKFILL-PROD-*.sql` (se criado).
- Chaves novas de granularidade: `ROLLBACK-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql`.
- RLS: rollback por lote, removendo só as policies aplicadas.
- Abortar se: 403 inesperado, fluxo crítico quebrado, erro de `user_can_for` ou divergência acima do limite.

---

## 8. Critérios de aceite

1. Medição prod com evidência (`situacao=OK`).
2. FORWARD granular executado com `VERIFY` ok (`catalogo` completo, `paridade_pendente=[]`).
3. G1-G10 tratados ou com decisão explícita registrada.
4. `serverCan`, `storage-policy` e `auth.can()` decidem por CRUD em prod.
5. Nenhuma rota sensível de mutação sem guarda explícita.
6. Smoke prod aprovado nos módulos liberados.
7. RLS restritiva prod por lote com VERIFY/ROLLBACK.
8. Flags fora da decisão; legado/depreciação.
9. Evidência em `docs/EVIDENCIA-FASE3D-LOTE3-*.md` e `ESTADO-ATUAL` atualizado.

---

## 9. Próximos artefatos

- `VERIFY-FASE3D-LOTE3-MEDICAO-PROD-20261203.sql` — **executado, `situacao=OK`**.
- `VERIFY-FASE3D-LOTE3-MATRIZ-PERFIS-PROD-20261203.sql` — **preparado, aguardando execução**.
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE3-ALINHAMENTO-GRANULAR-20261203.sql` — **remontados após reauditoria, aguardando execução**.
- Correções de código/UI para G1-G10 — **pendentes** (patch local deve ser atualizado).
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE3-BACKFILL-PROD-*.sql` — só se a matriz ou o shadow indicarem divergência.
- Patch de `permissions_mode` + switch em `server-auth`/`auth`/`storage-policy`.
- FORWARD/VERIFY/ROLLBACK de RLS prod por onda.
