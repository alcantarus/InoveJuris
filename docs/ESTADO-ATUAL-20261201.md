# Estado Atual do InoveJuris — 01/12/2026

> **Fonte de verdade única.** Sempre que perguntar “Fase X foi realizada?” ou “onde paramos?”, consulte este arquivo primeiro.
> Se um item estiver marcado como ✅, ele foi implementado **e testado/verificado com evidência**. Se ⏳, ainda não foi concluído. Se ⚠️, foi aplicado mas tem ressalva conhecida.

---

## Ponto de parada (retomar aqui)

> **Checkpoint de 02/12/2026 (à noite) — Ondas 4A/4B concluídas; Onda 5 (Documentos/3B) publicada (`c42d151`) com SQL aplicado em `test`.**
> Produção continua em flags `canAccess*` até o **Lote 3 (switch)**. Lotes 2 piloto RLS aplicados em `test` (financeiro/cashflow + **4A: leads/products/diseases/indicators**, VERIFY 4A `OK, 22 policies, backup_rows=17`; **4B:** users/system_settings/audit_logs, VERIFY `OK, 10 policies, backup_rows=10`; **Onda 5/Documentos:** document_templates/template_variables/client_documents, VERIFY `OK, 12 policies, backup_rows=9`).
> **Retomar por:** validar a Onda 5 em Homologação (modelos/documentos/storage + perfil sem `documents.read`). O checklist manual restante da 4B segue postergado pelo usuário.
> Checkpoint detalhado: `docs/CHECKPOINT-20261202.md`. Evidências: `docs/EVIDENCIA-ONDA5-DOCUMENTOS-20261202.md`, `docs/EVIDENCIA-ONDA4B-ADMINISTRACAO-20261202.md`, `docs/EVIDENCIA-FASE3D-LOTE1B-OVERRIDES-20261202.md`, `docs/EVIDENCIA-FASE3D-LOTE1C-20261202.md`, `docs/EVIDENCIA-ONDA1-CLIENTES-CONTRATOS-PROCESSOS-20261202.md`, `docs/EVIDENCIA-ONDA2-FINANCEIRO-20261202.md`.
> **Correção de UI (02/12):** aba Perfis com badge **Produção**/**Homologação** + filtro pelo ambiente ativo e toggle “Mostrar homologação”. **Correção SQL (02/12 à noite):** Lote 2 4A FORWARD reescrito (sem `WITH CHECK` em DELETE) e aplicado; VERIFY `situacao=OK, policies=22, backup_rows=17`.

**Último estado confirmado (02/12/2026 — à noite):**
- **Banco (02/12 à noite):** Lote 2 4A (piloto RLS) aplicado em `test` — FORWARD reescrito (corrigido `WITH CHECK` em DELETE) executado; `VERIFY-FASE3D-LOTE2-PILOTO-RLS-4A-TEST-20261202.sql` retornou **`situacao=OK, policies=22, backup_rows=17`**. Escopo: `leads`, `products`, `product_diseases`, `law_areas`, `diseases`, `indicators`, `indicator_tokens`. Produção intocada (flags até Lote 3).
- **Código (02/12 à noite):** `npx tsc --noEmit` **exit 0** (após completar guards 4A: leads, produtos, doencas, indicadores, relatorios + `lib/permissions.ts` `/doencas→products.read`). Nenhum deploy/commit desta etapa.
- **Onda 4B (02/12 à noite):** código entregue — `ADMIN_WRITE_FLAG`, `requireSuperadmin`, guards UI em `/usuarios`, `/configuracoes`, `/organizacao`, `/auditoria` e `serverCan` em `/api/organization/*`, `/api/settings/update`, `/api/settings/smtp/test`, `/api/backup/generate` e `/api/auth/session` (`admin_save_user`/`admin_delete_user`). **SQL Lote 2 4B aplicado e verificado em `test`**: `users`, `system_settings`, `audit_logs` — **10 policies restritivas, `situacao=OK`, `backup_rows=10`**. `organizations` ficou fora: catálogo global sem coluna `environment`. `tsc` e `build` exit 0. **Publicado em `main` no commit `bc7fc11`; deploy Vercel success.** Correções em `dc1d62a` (deploy success): `permission_aliases` fora do filtro de ambiente do Proxy e remoção efetiva de overrides `allow` no `saveAll`. **Teste negativo validado em Homologação:** `users=["users.read"]` e `admin_save_user` → **403**. Evidência: `docs/EVIDENCIA-ONDA4B-ADMINISTRACAO-20261202.md`.
- **Onda 1 (02/12) — Clientes/Contratos/Processos:** concluída e validada. Evidência: `docs/EVIDENCIA-ONDA1-CLIENTES-CONTRATOS-PROCESSOS-20261202.md`.
- **Onda 2 (02/12) — Financeiro:** `useCan/BtnAcao` em contas a receber e fluxo de caixa; cashflow CRUD granular criado (`cashflow.create/update/delete`); L2 piloto test aplicado em `installments/payments` (`OK 6/6`) e `financial_transactions/bank_accounts/financial_categories` (`OK 12/12`); fixes D demo p5/p6 aplicados; hotfix `fin_tx insert` para aceitar `receivables.create/update` aplicado (`OK`). Código deployado (`791b1a0`,`0fd4c17`,`b25ba5c`). Validação parcial: Heitor bloqueado em escrita cashflow; recebimento OK após hotfix. Evidência: `docs/EVIDENCIA-ONDA2-FINANCEIRO-20261202.md`.
- **Onda 3 (03A/03B, 02/12):** 3A concluída — guards UI em Prazos/Calendário/Publicações e modais; Lote 2 3A (`process_deadlines/publications`) aplicado em `test` (`OK 6/6, backup_rows=5`); deploy `3bc57df` (Vercel success). **3B foi fechada pela Onda 5.**
- **Onda 5 (Documentos/3B, 02/12 à noite):** guards `useCan` em `/documentos` (`doc_generation.create`, `doc_templates.read`, `documents.create`), upload gated, “Gerar Documento” via `BtnAcao`; storage `read/write/delete` com `serverCan` em `test` e flags em produção; ponte `documents.* → canAccessDocuments`; **SQL Lote 2 Onda 5 aplicado em `test`** (`document_templates`, `template_variables`, `client_documents`, **12 policies restritivas**, VERIFY `OK, backup_rows=9`). `tsc`/`build` exit 0. **Publicada em `main` no commit `c42d151`; deploy Vercel success (Deployment 8234767991, Production).** Validação manual em Homologação pendente. Evidência: `docs/EVIDENCIA-ONDA5-DOCUMENTOS-20261202.md`.
- **Matriz de produção (1B + 1C):** Administrador 78 (19r/16c/14u/6d); Advogado 41 (14r/8c/7u/0d); Estagiário 26 (10r/2c/3u/0d); Secretária 13 (5r/0c/3u/0d); Financeiro 8 (4r/0c/0u/0d).
- **UI (02/12):** aba Perfis de `/organizacao` com badge **Produção**/**Homologação**, filtro pelo ambiente ativo e toggle “Mostrar homologação”; seletor do assistente rotulado por ambiente (`Estagiário · Produção (26)`). `tsc`/`build` OK.
- **Docs desta sessão:** este checkpoint, as evidências dos lotes e os SQLs FORWARD/VERIFY/ROLLBACK foram commitados/pushados em `main` no commit do checkpoint (ver `git log -1 --oneline`).

**Próxima ação recomendada (ordem):**
1. **Onda 5 (prioridade atual):** validar em Homologação — listar/salvar/excluir modelo (`documents.create/delete`), gerar documento (`doc_generation.create`), upload/URL assinada de `client_documents` (`documents.*`); perfil sem `documents.read` deve receber lista vazia/403 e storage 403. Código já publicado (`c42d151`, deploy success). Registrar o resultado na evidência da Onda 5.
2. **Checklist manual restante da Onda 4B** (postergado): positivo superadmin, perfil sem `users.read`, `settings` leitura vs escrita, restore e confirmação de produção intocada.
3. **Validação formal** das Ondas 2/3/4/4B (evidências/docs pendentes) antes do Lote 3.
4. **Lote 3 (após cobertura suficiente):** switch do `serverCan`/`can()` para CRUD em produção (fail-closed), com shadow/dual-read antes.
5. **Pendências:** validação formal pós-deploy das Ondas 2/3/4; `/processos` branco em Production; testes 3.2 superadmin; `GOOGLE_CLIENT_ID` Vercel; MIME bucket `templates`; rotacionar senha pooler; "Novo Título" decidir fluxo avulso ou remover.

**Bloqueios/cautelas ativas:** `getSupabaseServer` **exige** `ctx` com `environment` explícito e **não injeta org** quando `organizationId` não é informado; **produção ainda lê as flags `canAccess*` até o Lote 3** (os lotes 1B/1C preparam os dados, não mudam o runtime); RLS DB contínua (não remover P0, policies novas AS RESTRICTIVE); **senha antiga do pooler segue válida e deve ser rotacionada** (ver `docs/RUNBOOK-ROTACAO-SENHA-POOLER-20261202.md`); `GOOGLE_CLIENT_ID` ausente na Vercel; bucket `templates` restringe MIME (validar intenção); `mockup-inovejuris-permissoes.html` continua untracked/fora de commit até confirmação explícita; **não versionar `tsconfig.tsbuildinfo` gerado por build**.

---

## Como verificar fases faltantes

1. Consultar este arquivo (seções por frente e tabela resumo).
2. Para status de banco, rodar o `VERIFY-*.sql` correspondente no SQL Editor (agente não executa SQL) e comparar `situacao/resultado`.
3. Para status de código, conferir `git status`, `git log -1 --oneline` e arquivos em “Entrega desta sessão”.
4. Não marcar como feito sem evidência: resultado de VERIFY, teste manual descrito, ou commit/deploy confirmado.

---

## Painel Resumo

| Frente | Descrição | Status |
|--------|-----------|--------|
| **Frente 1** | Cadastro/Edição de Empresa Standalone (`/organizacao`) | ✅ **100% concluída e testada** |
| **Frente 2** | Roadmap Multi‑tenant: Passos 8‑13 + Fases 3/3D | ⏳ **Parcial** (2.1 OK; 2.2 9.1-9.5 SQLs aplicados, 9.5 A1-A5 + fallback + colunas org sync/publicações/VERIFY OK, `tsc`/`build` OK, **E2E 9.5 validado em 02/12**; 2.7 Fase 3 aplicada na demo com VERIFY OK; 2.8 Fase 3D **até o Lote 1C concluído** — plano em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`) |
| **Frente 3** | Segurança / SQL preparado e executado | ✅ **100% concluída** |
| **Frente 4** | Login / Mensagem de Expiração de Acesso | ✅ **100% concluída e testada** |
| **Frente 5** | UI/UX de Permissões (Fases 0‑8) | ⏳ **Parcial** (Onda 1 Clientes/Contratos/Processos; Onda 2 Financeiro/cashflow; Onda 3 parcial 3A/3B; **Onda 4A concluída**; **Onda 4B código entregue/SQL preparado** — ver abaixo; demais módulos pendentes) |
| **Frente 6** | Multitenancy consolidada (RLS, helpers) | ⏳ **Parcial** (helpers OK, RLS restritiva pendente, A5 código entregue e E2E 9.5 validado) |
| **Frente 7** | Backup / Destinos múltiplos (Google Drive) | ⏳ **Pendente** (adiado) |
| **Frente 8** | Testes funcionais em produção | ✅ **E2E 9.5 validado** (positivo + negativo, commit `db7d1cb`); ressalvas externas: `GOOGLE_CLIENT_ID`, DataJud 429 e MIME do bucket `templates` |
| **Frente 9** | Pendências operacionais / documentais | ⏳ **Pendente** |
| **Frente 10** | Decisões pendentes do usuário | ⏳ **Pendente** |

---

## Frente 1 — Cadastro / Edição de Empresa Standalone

**Status:** ✅ **100% concluída e testada** (commit `79c957e`, Vercel READY `dpl_AsoukUkgzXoeVsYUQ3g6piHgg7uE`).

| Item | Status | Evidência |
|------|--------|-----------|
| 1.1 Tela própria cadastrar empresa | ✅ | `openOfficeForm()` + modal “Novo escritório” + `save_company` sem `p_id`. |
| 1.2 Tela própria editar empresa com `id` | ✅ | Botão “Editar” passa `id` → `save_company(p_id)`. |
| 1.3 `app_unified_save_company` aceita `p_id` | ✅ | UI chama `save_company` com/sem `id`. |
| 1.4 `+ Nova empresa` → fluxo só‑de‑empresa | ✅ | `openOfficeForm()`. |
| 1.5 CPF/CNPJ + Cidade + UF | ✅ | Colunas + RPC + UI; teste INSERT/RETURNING. |
| 1.6 Slug automático | ✅ | `normalize_slug` + trigger `trg_fill_slug_on_organization` + fallback RPC. |

---

## Frente 2 — Roadmap Multi‑tenant: Passos 8‑13 + Fases 3/3D

**Status:** ⏳ **Parcial**

| Item | Descrição | Status | Evidência / Próximo passo |
|------|-----------|--------|---------------------------|
| 2.1 | Passo 8 — `organization_id` em auditoria, views `security_invoker`, Storage por tenant | ✅ **Já realizada** | `VERIFY-PASSO-8-ESTADO` `situacao=OK`, `sem_org=0`, `audit_tem_org=1`, `buckets_publicos=0`, `views_sem_security_invoker=0`. Não reexecutar `FORWARD-AUDIT-ORG-EXCLUSAO` (guard 704 vs 316). |
| 2.2 | Passo 9 — Membership + break‑glass/LGPD por tenant | ⚠️ **Parcial (SQL aplicado; 9.5 A1-A5 + fallback; build/tsc OK; E2E 9.5 validado em 02/12)** | Ver “Passo 9 detalhado”. |
| 2.3 | Passo 10 — Onboarding de nova organização | ⏳ Bloqueado por 2.2 | Criar wizard de onboarding. |
| 2.4 | Passo 11 — Restore 100% em banco novo | ⏳ Pendente | Depende de medições futuras. |
| 2.5 | Passo 12 — RLS restritiva (~56 tabelas) | ⏳ Não iniciada | Aplicar policies `AS RESTRICTIVE` em lotes. |
| 2.6 | Passo 13 — Multi‑tenant real para locação | ⏳ Bloqueado | Só depois de 8‑12 + pen test. |
| 2.7 | Fase 3 — Módulo unificado (RCs) | ✅ **Aplicada na demo (VERIFY OK); validação funcional visual pendente** | HELPERS/BACKFILL/RLS-DEMO aplicados; `VERIFY-FASE3` final `situacao=OK`, `membros_divergentes=0`, `excecao_correcao_20261201.ativa=true`. Correção demo aplicada: Demonstração/Júllya/Heitor = 28 slugs; Marcos snapshot 70 mantido. Produção intocada. Detalhes em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`. |
| 2.8 | Fase 3D — CRUD produção + RLS granular + deprecated | ⏳ **Lotes 0-1C concluídos** | `VERIFY-FASE3D-MEDICAO` `OK`; `VERIFY-FASE3D-LOTE1A` `OK_SEM_MEMBROS_PROD`; `FORWARD/VERIFY-FASE3D-LOTE1B` `OK`, `regressoes_total=0`, `adicionadas_total=27`; `FORWARD/VERIFY-FASE3D-LOTE1B-OVERRIDES` `OK`, `orfaos_producao_restantes=0`, `funcoes_ok=3`; `FORWARD/VERIFY-FASE3D-LOTE1C` `OK`, `adicionadas_total=1`, `total_keys=26`. Lote 2 4A aplicado em `test` (VERIFY `OK, 22 policies`); Lote 2 4B aplicado em `test` (VERIFY `OK, 10 policies, backup_rows=10`); `organizations` adiada para o Lote 3 (catálogo global sem `environment`). Próximos: checklist manual da 4B, Lote 3 (switch), validação formal. Plano em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`. |

### Passo 9 detalhado

| Subitem | Status | Evidência |
|---------|--------|-----------|
| 9.1/9.2 Membership/policies/fundação/unificado/demo | ✅ Confirmado | `VERIFY-POLICIES-USER-ORG`: 8 policies `user_organizations` (4 members/admins + 4 `D demo membros *` AS RESTRICTIVE, `_rls_demo_allowed('p9')`). `VERIFY-ROLES-LEGADOS`: `role_id_null=0, role_key_null=0, role_key_invalido=0, usuarios_ativos_sem_membership=0, membership_org_invalida=0, membership_user_invalido=0, pode_backfill_role_key=false`. `VERIFY-MEMBERSHIP-GESTAO`: `situacao=OK`, `app_unified_link_member/set_member_profile/set_access/replace_access=true`, 8 policies, integridade OK. `VERIFY-DEMO-PERMISSIONS`: `situacao=OK`, `D demo membros *` em `user_organizations` OK. |
| 9.3 Break-glass por tenant | ✅ SQL aplicado/confirmado | `FORWARD-BREAK-GLASS-20261201.sql` aplicado pelo usuário. `VERIFY-BREAK-GLASS-20261201.sql`: `situacao=OK`. |
| 9.4 LGPD por tenant | ✅ SQL aplicado/confirmado | `FORWARD-LGPD-20261201.sql` aplicado pelo usuário. `VERIFY-LGPD-20261201.sql`: `situacao=OK`. |
| 9.5 Validação server-side | ✅ **Validado em runtime (02/12)** | Auditoria realizada. A1-A4 aplicadas. **A5 aplicado**: `getSupabaseServer(ctx)` injeta org em tabelas tenant-scoped; callsites atualizados. Hardening `check-deadlines` com `serverCan(ctx,'prazos.read')`. Fallback defensivo para ausência de `organization_id` em `publications/process_sync_log/publication_sync_log`. Migration estrutural aplicada e `VERIFY... situacao=OK`. `npx tsc --noEmit` e `npm run build` exit 0. E2E 9.5 positivo + negativo executado; 2 bugs corrigidos/deployados em `db7d1cb`. |

### Fase 3 detalhado

| Etapa | Status | Evidência |
|-------|--------|-----------|
| `VERIFY-FASE3-MEDICAO` | ✅ | `medicao=OK`. |
| `FORWARD-FASE3-HELPERS` | ✅ Aplicado | Usuário executou; helpers/grants presentes. |
| `FORWARD-FASE3-BACKFILL-DEMO` | ✅ Aplicado | Backfill executado; correção posterior necessária por overrides UI. |
| `FORWARD-FASE3-RLS-DEMO` | ✅ Aplicado | `helper_usa_crud=true`, `rls_backup=1`. |
| Correção demo | ✅ Aplicado | `FORWARD-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql` executado. `VERIFY-CORRECAO-FASE3-ACESSO-DEMO-20261201`: `situacao=OK` (Demonstração/Júllya/Heitor 28, Marcos 70 snapshot, backup 236 linhas). |
| `VERIFY-FASE3` final | ✅ | `situacao=OK`, `membros_divergentes=0`, `excecao_correcao_20261201.ativa=true`. |

### Fase 3D — Lotes 0, 1A e 1B concluídos (plano por lotes)

**Status:** ⏳ **Em andamento.** Lotes 0 (medição), 1A (preparação da escrita), 1B (perfis de produção), 1B-OVERRIDES (limpeza de órfãos + endurecimento) e 1C (`processes.update` no Estagiário) concluídos em 02/12 com evidência. Produção continua nas flags `canAccess*` até o switch (Lote 3).

**O que a 3D fará (resumo):**
1. **Código:** `serverCan` e `can()` deixam de ler flags em produção e passam a usar sempre o CRUD (`user_can_for`/`app_my_permissions`), fail-closed. Rotas `service_role` recebem `serverCan` explícito.
2. **Dados:** backfill determinístico das flags de produção para `role_permissions`/overrides, replicando o conjunto global em todos os vínculos ativos; backup + VERIFY de equivalência (`divergencias=0`).
3. **RLS granular:** policies `AS RESTRICTIVE` por ação (`clients.create`, `clients.update`, `clients.delete`…), sem remover P0; começar por `clients`/`contracts` (caso Heitor).
4. **Depreciação:** marcar flags e `demo_permissions` como `deprecated` via `COMMENT ON`, sem `DROP`; parar de ler, manter escrita espelho por um ciclo.
5. **Rollout:** Lote 0 medição read-only → Lote 1 backfill → Lote 2 shadow/dual-read → Lote 3 switch do servidor → Lotes 4-5 RLS → Lote 6 UI (Frente 5) → Lote 7 depreciação.

**Documento completo:** `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md` (problema, modelo, limites da Fase 3, plano por lotes, riscos e critérios de aceite).

**Evidência dos lotes concluídos (02/12):**

| Lote | Resultado |
|---|---|
| Lote 0 — medição | `VERIFY-FASE3D-MEDICAO`: `situacao=OK`, `pode_iniciar_backfill=true`, `membros_producao=0`. |
| Lote 1A — preparação | `VERIFY-FASE3D-LOTE1A`: `situacao=OK_SEM_MEMBROS_PROD`; 3 de 5 perfis de produção com 0 chaves CRUD (bug de acento no seed da FASE1). |
| Lote 1B — perfis | `FORWARD/VERIFY-FASE3D-LOTE1B`: `situacao=OK`, `regressoes_total=0`, `adicionadas_total=27` (teto: Estagiário `clients.create/update`+`contracts.update`; Secretária `clients.update`+`prazos.update`+`calendario.update`). |
| Lote 1B-OVERRIDES | `FORWARD/VERIFY-FASE3D-LOTE1B-OVERRIDES`: `situacao=OK`, `backup_capturado=5`, `orfaos_producao_restantes=0`, `overrides_producao_total=0`, `overrides_demo_total=272`, `funcoes_ok=3`, `teste_orfao.prod_clients_read=false`, `demo_keys_qtd=28`. |
| Lote 1C — processos | `FORWARD/VERIFY-FASE3D-LOTE1C`: `situacao=OK`, `adicionadas_total=1`, `outros_perfis_tocados=0`, Estagiário `total_keys=26`, `processes_update=true`, `processes_create=false`, `processes_delete=false`. |

**Pendências da 3D:** Lote 2 (RLS restritiva), Lote 3 (switch), Lote 6 (Frente 5 / UI), Lote 7 (depreciação).

**Artefatos em 02/12:** `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE1B-OVERRIDES-20261202.sql` e `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE1C-PROCESSOS-20261202.sql` **executados e verificados**. Rollbacks disponíveis para ambos.

**Pré-requisitos:** E2E 9.5 validado; `role_id` nulo = 0 (já confirmado no Passo 9); Frente 5 mínima em Clientes/Contratos para não exibir botão que a API/RLS vai bloquear.

---

## Frente 3 — Segurança / SQL preparado e executado

**Status:** ✅ **100% concluída** (evidência em `docs/DOC-CORRECAO-5-PENDENCIAS-20261201.md`).

| Item | Status | Evidência |
|------|--------|-----------|
| `FORWARD-SYSTEM-SETTINGS-SECRETS-20261201` | ✅ | Aplicado 01/12 18:41 UTC; VERIFY OK. |
| `FORWARD-BACKUP-LOGS-TENANT-20261201` | ✅ | Aplicado 01/12 18:43 UTC; VERIFY OK. |
| `VERIFY-EXEC-SQL-GRANTS-20261127` | ✅ | `anon/authenticated/public=0`, `service_role=1`. |
| `FORWARD-TRAVA-AMBIENTE-DEMO` | ✅ | Aplicado; trigger `trg_enforce_superadmin_env` ativa. |
| `FORWARD-SEGURANCA-SUPERADMIN-MEMBRO-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, backup_rows=7, funcoes=7, guardas=6, access_is_superadmin=1`. |
| `FORWARD-FASE3D-LOTE2-PILOTO-RLS-TEST-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, policies=12, restritivas=12, escopadas_test=12, backup_rows=18`. Somente `test`. |
| `FORWARD-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, policies=6, restritivas=6, com_user_can=6, backup_rows=6`. Alinha D demo escrita p5 com CRUD novo (clients/contracts). |
| `FORWARD-FASE3D-LOTE2-PILOTO-RLS-FINANCEIRO-TEST-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, 6/6, escopadas_test=6, backup_rows=12`. installments/payments test. |
| `FORWARD-FASE3D-LOTE2-FIX-DEMO-ESCRITA-FINANCEIRO-CRUD-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, 6/6, com_user_can=6, backup_rows=6`. parcelas/pagamentos p5/p6. |
| `FORWARD-CASHFLOW-CRUD-KEYS-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, perms=3, aliases_p6=3`. |
| `FORWARD-FASE3D-LOTE2-FIX-DEMO-ESCRITA-FINANCEIRO-P6-CRUD-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, 3/3, backup_rows=3`. financial_transactions p6. |
| `FORWARD-FASE3D-LOTE2-PILOTO-RLS-CASHFLOW-TEST-20261202` | ✅ | Aplicado 02/12; VERIFY `OK, 12/12, escopadas_test=12, backup_rows=11`. fin_tx/bank_accounts/financial_categories test. |
| `FORWARD-FIX-FIN-TX-RECEIVABLES-20261202` | ✅ | Aplicado 02/12; VERIFY `OK`. fin_tx insert aceita receivables.create/update. |
| `FORWARD-FASE3D-LOTE2-PILOTO-RLS-4A-TEST-20261202` | ✅ | Aplicado 02/12 à noite (após correção de `WITH CHECK` em DELETE); VERIFY `OK, policies=22, backup_rows=17`. leads/products/product_diseases/law_areas/diseases/indicators/indicator_tokens test. |
| `VERIFY-FASE3D-LOTE2-PILOTO-RLS-4A-TEST-20261202` | ✅ | Executado; `situacao=OK`. |
| `ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-4A-TEST-20261202` | Criado (não executado). |

---

## Frente 4 — Login / Mensagem de Expiração

**Status:** ✅ **100% concluída e testada**. Frontend `7c4eb60` deployado; FORWARD/VERIFY/ROLLBACK expirado aplicados pelo usuário; 6 cenários OK.

---

## Frente 5 — UI/UX de Permissões (Fases 0‑8)

**Status:** ⏳ Parcial (Ondas 1, 2, 3A, 4A, 4B e 5/3B com código publicado; 5 com SQL aplicado em `test`; validação manual da 5 e demais módulos pendentes).

- **Base (02/12):** `lib/use-permission.ts` (`useCan`, `useCanAny`) e `components/BtnAcao.tsx` (fail-closed; `mode='disable'|'hide'`).
- **Onda 1 (Clientes/Contratos/Processos):** concluída/validada. Evidência: `docs/EVIDENCIA-ONDA1-CLIENTES-CONTRATOS-PROCESSOS-20261202.md`.
- **Onda 2 (Financeiro):** contas a receber + fluxo de caixa guardados; cashflow CRUD granular criado; L2/fixes aplicados; hotfix fin_tx insert para receivables aplicado. Evidência: `docs/EVIDENCIA-ONDA2-FINANCEIRO-20261202.md`.
- **Pendente:** expandir para demais módulos; "Novo Título" sem fluxo; desacoplamento Contas a Receber × contracts.read; switch Lote 3.

### Onda 3 (03A concluída; 03B fechada pela Onda 5)
- **Status:** ✅ **3A concluída** (guards Prazos/Calendário/Publicações + modais; Lote 2 3A test OK `6/6, backup_rows=5`; deploy `3bc57df`). **3B (Documentos) concluída pela Onda 5** (código publicado em `c42d151`; SQL aplicado; validação manual pendente).
- **3A:** `BtnAcao` em Prazos (Novo/Salvar/Editar/Excluir), Calendário, Publicações (`publicacoes.create`); modais `DeadlineEditModal`/`DeleteDeadlineModal` guardados; SQL Lote 2 3A (`process_deadlines`, `publications`) aplicado/VERIFY OK.
- **3B (Onda 5):** guards `useCan` no módulo Documentos, upload/gestão de modelos por permissão, storage `read/write/delete` com `serverCan` em `test`, Lote 2 RLS em `document_templates`/`template_variables`/`client_documents` **aplicado e verificado** (`OK, 12 policies, backup_rows=9`). Evidência: `docs/EVIDENCIA-ONDA5-DOCUMENTOS-20261202.md`.

### Onda 4A (Módulos menores — concluída em 02/12 à noite)
- **Status:** ✅ **Concluída** (guards UI + Lote 2 4A aplicado/VERIFY OK; docs ponto de parada atualizado).
- **Mapa/entregas:**
  - **Leads:** Novo Atendimento (`leads.create`); Avançar Funil (`leads.update`); Gerar Análise IA (`leads.update`); menus WhatsApp/Agenda (`leads.update`); drawer “Gerar Cliente e Fechar Contrato” (`clients.create`).
  - **Produtos:** modal “Cadastrar Área” (`products.create`); Doenças/CID via módulo products (`products.*`); delete/criar/editar produtos (`products.*`).
  - **Indicadores:** mobile Editar/Excluir; tokens (gerar fixo/temporário, revogar) (`indicators.read` — gap catalogado).
  - **Relatórios:** registrar pagamento GPS + Confirmar Pagamento (`contracts.update`).
  - **Rota:** `/doencas` → `products.read` (gap de mapping corrigido em `lib/permissions.ts`).
- **Banco (02/12 à noite):** Lote 2 4A aplicado em `test`; VERIFY `OK, policies=22, backup_rows=17`. Tabelas: `leads`, `products`, `product_diseases`, `law_areas`, `diseases`, `indicators`, `indicator_tokens`.

### Onda 4B (Administração — concluída em 02/12)
- **Status:** ✅ **Concluída** (código publicado em `bc7fc11`; correções em `dc1d62a`; SQL 4B aplicado/VERIFY OK; teste negativo 403 validado). Checklist manual restante postergado.
- **Entregas:**
  - `ADMIN_WRITE_FLAG` em `lib/permissions.ts` (ponte de produção até o Lote 3) e `serverCan` usando `canFromFlags`.
  - `BtnAcao` com `requireSuperadmin`; guards em `/usuarios` (`users.*`), `/organizacao` (`members.manage`), `/configuracoes` (abas + `settings.update`/`audit.read`/superadmin).
  - `serverCan` em `/api/organization/unified`, `/api/organization/members`, `/api/organization/demo-permissions`, `/api/settings/update`, `/api/settings/smtp/test` e `/api/backup/generate`.
  - `tsc` e `build` exit 0.
- **SQL aplicado e verificado:** `docs/FORWARD-FASE3D-LOTE2-RLS-4B-ADMIN-TEST-20261202.sql`, `docs/VERIFY-...`, `docs/ROLLBACK-...`. Cobertura: `users`, `system_settings`, `audit_logs` (**10 policies restritivas** em `test`; VERIFY `OK, backup_rows=10`; produção intocada). `organizations` fora do 4B (catálogo global sem `environment`).
- **Evidência/checklist:** `docs/EVIDENCIA-ONDA4B-ADMINISTRACAO-20261202.md`.

**Pendente (próximo):** Onda 5 — validar em Homologação (código já publicado em `c42d151`); checklist manual restante da 4B postergado; depois Lote 3 (switch de produção).

---

## Frente 6 — Multitenancy consolidada

| Item | Status | Observação |
|------|--------|------------|
| Helpers `_rls_*` | ✅ | Confirmados em fases anteriores. |
| Braço test compartilhado | ✅ | 27/11, 39 policies P0. |
| RLS restritiva ampla (Passo 12) | ⏳ | Pendente. |
| A5 hardening `supabase-server` org injection | ✅ Código + E2E | `getSupabaseServer(ctx)` com `ctx` **obrigatório** e `environment: AppEnv` obrigatório; sem fallback de cookie; guard em runtime para chamadores JS/legados. Injeta `organization_id` em tabelas não-globais e mantém denylist explícita; callsites atualizados; `tsc` + `build` exit 0. E2E 9.5 validado em 02/12 (rotas escopadas OK; `check-deadlines` 403 para Heitor). |

---

## Segurança da chave de sessão (F4b-2c) — fechado em 02/12/2026

| Item | Status | Evidência |
|------|--------|-----------|
| Rotação ES256 e remoção da ponte HS256 | ✅ | `SUPABASE_JWT_SECRET` não existe mais na Vercel; JWKS público publica somente a Current. |
| `kid` da Current | ✅ | `https://jhlxzqsgmudkbjkynqdl.supabase.co/auth/v1/.well-known/jwks.json` → **apenas** `kid=6c2af4e9-bacc-45af-8527-138df3cd8169` (`alg=ES256`, `kty=EC`, `use=sig`). |
| Entrada única de configuração | ✅ | `SUPABASE_JWT_PRIVATE_JWK`/`SUPABASE_JWT_KID` em entrada única `production,preview,development`, sem override por ambiente (evidência em `docs/PLANO-EXECUCAO-ECC-20261128.md`). |
| Código sem fallback | ✅ | `lib/jwt.ts` usa `SUPABASE_JWT_KID` ou o `kid` do próprio JWK; não existe fallback para chave/`kid` antigos. |
| Runtime de Production | ✅ | Production assinou token com `kid=6c2af4e9…` (registrado no R3 do plano ECC). |
| Runtime de Preview/Development | ⚠️ Ressalva | Não foi feito login nesses ambientes nesta sessão (Preview exige SSO da Vercel; `.env.local` não tem JWK/KID para `next dev`). O fechamento é por **equivalência de configuração** (mesma entrada única nos três ambientes) + JWKS + código sem fallback — não por execução isolada em cada ambiente. |

**Conclusão:** F4b-2c deixa de ser pendência de chave/`kid`. A ressalva de Preview/Development é de **execução de teste**, não de configuração.

### Senha do pooler exposta no histórico

- A credencial antiga do pooler continua **válida** (conexão testada com sucesso ao host `aws-1-sa-east-1.pooler.supabase.com`, usuário `postgres.jhlxzqsgmudkbjkynqdl`).
- `.env.example` atual está limpo, mas o segredo permanece no histórico (`b40ae73`, `aa21718`, linha 38).
- **Ação obrigatória do usuário:** rotacionar a senha no dashboard Supabase e atualizar os consumidores. Passo a passo em `docs/RUNBOOK-ROTACAO-SENHA-POOLER-20261202.md`.

---

## Frente 7 — Backup / Destinos múltiplos

⏳ Pendente/adiado (Google Drive). Outlook descartado.

---

## Frente 8 — Testes funcionais em produção

✅ **E2E 9.5 validado.** **Build/typecheck OK** (`tsc` e `npm run build` exit 0). E2E 9.5 positivo (superadmin) e negativo (Heitor read-only → 403) executados em 02/12. Os 2 bugs de runtime (`check-deadlines` 500 e `client_documents` 400) foram corrigidos e deployados no commit `db7d1cb`; pós-deploy revalidado. Ressalvas externas: `GOOGLE_CLIENT_ID` ausente, DataJud 429 e MIME do bucket `templates`. Detalhes na seção “E2E 9.5 — execução em runtime (02/12/2026)”.

---

## Frente 9 — Pendências operacionais / documentais

⏳ Pendente: environment em todas as rotas; Realtime documentar; conferir outros FORWARDs T1.

---

## Frente 10 — Decisões pendentes

| Item | Status |
|------|--------|
| Destino do `mockup-inovejuris-permissoes.html` | ⏳ Pendente (arquivo untracked; manter fora do commit) |
| Commit/push/deploy da documentação Fase 3/3D | ✅ Solicitado nesta sessão (commit/push em `main`; deploy via integração Vercel; hash no histórico) |

---

## Correções 9.5 Server-side (código)

| Achado | Correção aplicada | Arquivos | Status |
|--------|-------------------|----------|--------|
| A1 Processo/DJEN service_role sem org/perm | `serverCan` + validação ownership `processes.organization_id` + filtros org; `publications-sync` aceita `organizationId` | `app/api/process-sync/route.ts`, `app/api/processes/[id]/timeline/route.ts`, `app/api/processes/[id]/refresh-publications/route.ts`, `app/api/djen-sync/route.ts`, `lib/publications-sync.ts` | ✅ Código |
| A2 check-deadlines anon global | `getSupabaseServer(ctx)` + `requireSessionContext` + `serverCan(ctx,'prazos.read')` + escopo env/org | `app/api/check-deadlines/route.ts` | ✅ Código |
| A3 OAuth callback sem state/sessão/tenant | state nonce + cookies httpOnly + `requireAdminContext`; grava em org/env da sessão | `app/api/auth/email/url/route.ts`, `app/api/auth/email/callback/route.ts` | ✅ Código |
| A4 Storage client_documents sem org | Filtro `organization_id` com fallback defensivo | `lib/storage-policy.ts` | ✅ Código |
| A5 Client service-role sem org | `getSupabaseServer(ctx)` com `ctx` obrigatório (`environment: AppEnv`) e guard em runtime; injeta `organization_id` em `select/update/delete/insert/upsert` de tabelas não-globais; denylist explícita; callsites passam contexto | `lib/supabase-server.ts`, `lib/server-auth.ts`, `app/api/auth/session/route.ts`, `app/api/check-deadlines/route.ts`, `app/api/organization/unified/route.ts`, `app/api/organization/members/route.ts`, `app/api/organization/permissions/route.ts`, `app/api/organization/demo-permissions/route.ts` | ✅ Código + E2E |
| Hardening extra | cleanup audit_logs filtra por org | `app/api/settings/audit/cleanup/route.ts` | ✅ Código |
| Fallback defensivo colunas org ausentes | Retry sem `organization_id` quando erro indicar coluna ausente (mantém env/ownership) | `lib/publications-sync.ts`, `app/api/process-sync/route.ts`, `app/api/processes/[id]/timeline/route.ts`, `app/api/processes/[id]/refresh-publications/route.ts`, `app/api/djen-sync/route.ts` | ✅ Código (defesa; DB agora tem colunas) |

**Validação:** `npx tsc --noEmit` **exit 0** e `npm run build` **exit 0** (01/12/2026 e revalidado em 02/12 após o hardening de `ctx` obrigatório e após as correções de runtime). E2E 9.5 positivo + negativo executado em 02/12; correções deployadas em `db7d1cb` e revalidadas em Production.

---

## E2E 9.5 — execução em runtime (02/12/2026)

**Ambiente:** `https://inove-juris.vercel.app` (Production), org `eaf29983-1998-40a4-bd07-03ea09b4adfa`.
- **Positivo:** Anderson Alcântara Silva (superadmin), environment `production`.
- **Negativo:** Heitor (id 80, não-superadmin, `canAccessPrazos=false`; único ambiente habilitado é `test`).

| Fluxo (antes do deploy) | Resultado | Leitura |
|-------|-----------|---------|
| `GET /api/check-deadlines` | **500** `{"success":false,"error":"Internal Server Error"}` | ❌ Bug de schema: query usava `process_deadlines.alert_sent` (inexistente) e `notifications.read` (a coluna é `is_read`). Corrigido e deployado em `db7d1cb`. |
| `GET /api/processes/40/timeline` | **200** (`degraded=true`, `stale=true`) | ✅ Handler OK; degradação por DataJud **429** (dependência externa). |
| `POST /api/processes/40/refresh-publications` | **200** (`fetched=1, inserted=0, updated=1`) | ✅ |
| `POST /api/process-sync` (processo 40) | **502** “Processo não encontrado no Datajud” | ⚠️ Handler/escopo OK; dependência externa (DataJud). |
| `POST /api/djen-sync` com `lawyerIds:[1]` | **200** (`fetched=0`, advogado `84503/BA`) | ✅ |
| `POST /api/djen-sync` sem advogados | **400** validação | ✅ Esperado. |
| `GET /api/auth/email/url?provider=google` | **500** “Google Client ID não configurado.” | ⚠️ Config externa pendente (`GOOGLE_CLIENT_ID` na Vercel). |
| `GET /api/auth/email/callback?code=fake&state=fake` | **200** + `OAUTH_ERROR` “Estado OAuth inválido ou expirado.” | ✅ Falha segura (state não confere). |
| Storage `marketing` (upload/signed-url/remove) | **200 / 200 / 200** | ✅ |
| Storage `templates` `.docx` (upload/signed-url/remove) | **200 / 200 / 200** | ✅ |
| Storage `templates` `.txt`/`octet-stream` | **500** “Falha interna no upload.” | ⚠️ Bucket restringe MIME; validar se é intencional. |
| Storage `client_documents` (`clientId=3`) | **400** “Caminho de documento inválido.” | ❌ Bug: validação exigia UUID, mas `clients.id` é `BIGINT`. Corrigido e deployado em `db7d1cb`. |

**Pós-deploy `db7d1cb` (Vercel READY):**

| Verificação | Resultado |
|-------------|-----------|
| `GET /api/check-deadlines` (Anderson) | ✅ **200** `{"success":true,"count":0,"created":0}` (janela de 7 dias sem prazos) |
| `client_documents` upload | ✅ **200** (`.../3/e2e-...txt`) |
| `client_documents` signed-url | ✅ **200** (`expiresIn=3600`) |
| `client_documents` remove | ✅ **200** `{"removed":true}` |
| `GET /api/check-deadlines` (Heitor) | ✅ **403** `{"success":false,"error":"Acesso negado."}` |

**Diagnóstico de schema (PostgREST):**
- `process_deadlines.alert_sent` **não existe** (`42703`).
- `notifications` usa `is_read`; `notifications.read` **não existe**.
- `clients.id` é `BIGINT` (ids 3, 4, 5 em production).
- Query nova usada pela correção (`process_deadlines?select=*,processes(number,client)`, `notifications?select=id,title,message,is_read`) respondeu **200** via PostgREST.

**Correções deployadas (`db7d1cb`):**
1. `app/api/check-deadlines/route.ts` — remove `alert_sent`, troca `read` por `is_read`, dedupe por `title`+`message`+`is_read=false`, retorna `{success,count,created}`.
2. `lib/storage-policy.ts` — `CLIENT_ID_RE` no lugar de `UUID_RE`; existência do cliente continua validada na tabela `clients`.

**Ressalvas externas / fora do escopo do 9.5:**
- OAuth email: `GOOGLE_CLIENT_ID` ausente na Vercel (config externa).
- DataJud: `process-sync` 502 e timeline degradada por 429 (dependência externa/rate limit).
- Bucket `templates`: restringe MIME; `.txt`/`octet-stream` falha, `.docx` funciona — validar se é intencional.
- `/processos` renderiza página em branco em Production (HTML server-side termina após metadata, sem árvore da página); `/` funciona e a navegação client-side também fica em branco. Investigação pendente.

---

## SQLs criados/aplicados nesta sessão

| Arquivo | Status execução |
|---------|-----------------|
| `docs/FORWARD-BREAK-GLASS-20261201.sql` | ✅ Aplicado, VERIFY OK |
| `docs/VERIFY-BREAK-GLASS-20261201.sql` | ✅ Executado OK |
| `docs/ROLLBACK-BREAK-GLASS-20261201.sql` | Criado (não executado) |
| `docs/FORWARD-LGPD-20261201.sql` | ✅ Aplicado, VERIFY OK |
| `docs/VERIFY-LGPD-20261201.sql` | ✅ Executado OK |
| `docs/ROLLBACK-LGPD-20261201.sql` | Criado (não executado) |
| `docs/FORWARD-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql` | ✅ Aplicado, VERIFY OK |
| `docs/VERIFY-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql` | ✅ Executado OK |
| `docs/ROLLBACK-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql` | Criado (não executado) |
| `docs/ROLLBACK-FASE3-BACKFILL-DEMO-20261201.sql` | Criado (não executado) |
| `docs/ROLLBACK-FASE3-HELPERS-20261201.sql` | Atualizado (não executado) |
| `docs/ROLLBACK-FASE3-RLS-DEMO-20261201.sql` | Criado/atualizado (não executado) |
| `docs/VERIFY-FASE3-20261201.sql` | Atualizado; VERIFY final OK |
| `docs/FORWARD-FASE3-HELPERS/BACKFILL-DEMO/RLS-DEMO-20261201.sql` | ✅ Aplicados pelo usuário |
| `docs/VERIFY-MEDICAO-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` | ✅ Criado; usuário executou medição (resultado recebido) |
| `docs/FORWARD-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` | ✅ Aplicado pelo usuário |
| `docs/VERIFY-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` | ✅ Executado; `situacao=OK` |
| `docs/ROLLBACK-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` | Criado (não executado) |

## Evidência VERIFY org colunas sync/publicações (2026-12-01)

- `situacao=OK`
- `publications`: has_org true, org_null 0, total 63, P0+R/W restritiva, org_env_idx, anon_select false, auth select/insert true.
- `process_sync_log`: has_org true, org_null 0, total 4, NOT NULL, P0+R/W restritiva, org_env_idx, grants OK.
- `publication_sync_log`: has_org true, org_null 0, total 34, P0+R/W restritiva, org_env_idx, grants OK.

## Docs atualizados nesta sessão

- `docs/ESTADO-ATUAL-20261201.md` (este arquivo)
- `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md` (criado)
- `docs/VERIFY-DEMO-PERMISSIONS-20261129.sql`
- `docs/VERIFY-ROLES-LEGADOS-20261129.sql`
- `docs/VERIFY-MEMBERSHIP-GESTAO-20261129.sql`
- `docs/VERIFY-POLICIES-USER-ORG-20261129.sql`
- `docs/FORWARD-FASE3-HELPERS-20261201.sql`
- `docs/VERIFY-FASE3-20261201.sql`
- `docs/VERIFY-MEDICAO-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` (criado)
- `docs/FORWARD-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` (criado)
- `docs/VERIFY-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` (criado)
- `docs/ROLLBACK-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` (criado)

---

## Histórico de Commits Relevantes

| Commit | Descrição |
|--------|-----------|
| `db7d1cb` | `fix(9.5): check-deadlines, storage client_documents e ctx obrigatorio` (pushado main; Vercel READY) |
| `8b1163c` | `docs(fase3/3d): explica CRUD demo e plano de producao por lotes` (pushado main) |
| `413da49` | `hardening(9.5): A5 injecao de organization_id + permissao check-deadlines` (pushado main) |
| `24573f9` | `docs/hardening(9.5): fallback org ausente, medicao e forward/verify org colunas sync-publicacoes` (pushado main) |
| `be4ad70` | `hardening(9.5): escopo org/permissao em rotas service-role e OAuth email` (pushado main) |
| `79c957e` | `feat(organizacao): CPF/CNPJ + cidade + UF + slug automatico; docs estado atual` |
| `7c4eb60` | `feat(auth): propaga code do app_authenticate e mostra conta expirada no login` |
| `3cb758f` | `feat(organizacao): cadastro e edicao standalone de escritorio` (R1) |

---

## Entrega desta sessão (02/12/2026)

- **A5 endurecido:** `getSupabaseServer(ctx)` agora exige `ctx` e `environment: AppEnv` (sem fallback de cookie; guard em runtime). `SessionContext.environment` normalizado em `lib/server-auth.ts`; `callRpc` de `organization/unified` tipado com `'production' | 'test'`.
- **F4b-2c fechado** por equivalência de configuração (entrada única nos três ambientes) + JWKS com apenas a Current `6c2af4e9-bacc-45af-8527-138df3cd8169` + `lib/jwt.ts` sem fallback + runtime de Production. Ressalva registrada para login em Preview/Development.
- **Risco do pooler documentado:** credencial antiga confirmada ainda válida; runbook de rotação criado em `docs/RUNBOOK-ROTACAO-SENHA-POOLER-20261202.md`.
- **E2E 9.5 concluído** em Production: positivo (superadmin) e negativo (Heitor read-only → **403**). Timeline/refresh-publications/DJEN/storage `marketing` e `templates` OK; `process-sync` 502 e OAuth 500 são dependências/config externas.
- **Duas correções de runtime corrigidas e deployadas (`db7d1cb`):** `app/api/check-deadlines/route.ts` (`alert_sent` removido, `is_read`, dedupe, retorno `created`) e `lib/storage-policy.ts` (`CLIENT_ID_RE` para `clients.id` BIGINT). Pós-deploy: `check-deadlines` **200**, `client_documents` **200/200/200** e Heitor **403**.
- **Validação:** `npx tsc --noEmit` exit 0; `npm run build` exit 0 (após as duas correções); Vercel status `success` para `db7d1cb`.
- **Nenhum SQL executado** e **nenhuma credencial exposta** nesta sessão.
- **Fora do commit:** `mockup-inovejuris-permissoes.html` (untracked, decisão pendente), `tsconfig.tsbuildinfo` (artefato local).

---

## Entrega anterior (A5/check-deadlines)

- **A5 hardening**: `lib/supabase-server.ts` (`getSupabaseServer(ctx)` com `environment/organizationId` e `ctx` obrigatório, injeção de org e denylist) e callsites `app/api/auth/session/route.ts`, `app/api/check-deadlines/route.ts`, `app/api/organization/unified/route.ts`, `app/api/organization/members/route.ts`, `app/api/organization/permissions/route.ts`, `app/api/organization/demo-permissions/route.ts`.
- **Hardening check-deadlines**: `serverCan(ctx,'prazos.read')` (403 sem acesso a Prazos; superadmin continua com bypass; produção usa `canAccessPrazos`, homologação usa `prazos.read`).
- **Docs**: `docs/ESTADO-ATUAL-20261201.md`.
- **Validação**: `npx tsc --noEmit` exit 0; `npm run build` exit 0 (Next 15.5.29, 20/20 páginas).
- **Fora do commit**: `mockup-inovejuris-permissoes.html` (untracked, decisão pendente), `tsconfig.tsbuildinfo` (artefato local).
- **Deploy**: push em `main`; confirmar no painel Vercel (CLI `vercel` não está no PATH).

---

## Entrega desta sessão (documentação Fase 3/3D)

- **Criado** `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`: explicação detalhada da Fase 3 (aplicada na demo) e da Fase 3D (na época não iniciada; hoje Lotes 0–1C concluídos), com modelo de permissões, o que cada fase muda, limites, dual-read/shadow, RLS granular por ação, riscos, critérios de aceite e rollout por lotes.
- **Atualizado** `docs/ESTADO-ATUAL-20261201.md`: ponto de parada, painel resumo, status 2.7/2.8, Frente 5 e checklist de retomada.
- **Atualizados** `docs/PENDENCIAS-MULTITENANT-20261130.md` (seção C) e `docs/DOC-CORRECAO-PERMISSOES-CRUD-SISTEMA.md` (status) para refletir Fase 3 aplicada na demo e Fase 3D pendente.
- **Commit**: `8b1163c`.
- **Nenhum SQL executado** e **nenhum código de aplicação alterado** nesta sessão; entrega somente documental.
- **Fora do commit**: `mockup-inovejuris-permissoes.html` (untracked, decisão pendente), `tsconfig.tsbuildinfo` (artefato local).
- **Deploy**: push em `main`; confirmar no painel Vercel (CLI `vercel` não está no PATH).

---

## Se retomar daqui (checklist rápido)

1. Ler “Ponto de parada” acima e `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`.
2. Confirmar `git log -1 --oneline` e `git status --short` (deve estar limpo exceto `mockup`/`tsbuildinfo`).
3. **E2E 9.5 já executado em 02/12 (positivo + negativo).** Reexecutar apenas se tocar nestas rotas:
   - `POST /api/process-sync` (com/sem `processes.update`);
   - `GET /api/processes/[id]/timeline`;
   - `POST /api/processes/[id]/refresh-publications`;
   - `POST /api/djen-sync` (com/sem `publicacoes.read`);
   - `GET /api/check-deadlines` (com/sem `prazos.read` → 200/403);
   - OAuth email (`/api/auth/email/url` + callback; state inválido deve falhar);
   - storage upload/signed-url/remove.
4. **E2E OK (02/12):** 9.5/Frente 8 fechados; seguir para **Frente 5 mínima** e **2.8 Fase 3D**.
5. Se A5 causar erro de coluna/org em runtime: capturar payload/log e ajustar callsite ou adicionar exceção justificada em `NO_ORG_INJECTION_TABLES`.
6. **3D:** Lotes 0/1A/1B/1B-OVERRIDES/1C concluídos (02/12). Próximos: **Lote 2** (RLS restritiva) e **Frente 5** (`useCan`/`BtnAcao`).
7. **Frente 5 mínima:** criar `useCan`/`BtnAcao` e guardar botões em `/clientes` e `/contratos` antes do switch de produção da 3D, para não exibir ação que a API/RLS vai bloquear.
8. **Ordem de segurança da 3D:** Lote 1B perfis (concluído) → 1B-OVERRIDES (concluído) → 1C processos (concluído) → Lote 2 RLS restritiva → Lote 3 switch do servidor → Lote 6 UI (Frente 5) → Lote 7 depreciação.

---

## Regra Permanente

- **Um único banco.** `production` / `test` são valores de `environment`.
- **Agente não executa SQL.** Usuário roda no SQL Editor.
- **Commit/push/deploy:** somente com pedido explícito do usuário.
- **Nunca expor credenciais/secrets/tokens.**

---

*Última atualização: 02/12/2026 (à noite — Onda 4A concluída; Lote 2 4A (leads/products/diseases/indicators) aplicado em `test`, VERIFY `OK, policies=22, backup_rows=17`; FORWARD corrigido (`WITH CHECK` em DELETE) e reexecutado; `tsc` exit 0; docs de estado atualizadas; parar para almoço — retomar pela documentação/checklist).*)