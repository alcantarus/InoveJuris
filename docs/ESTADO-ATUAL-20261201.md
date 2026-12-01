# Estado Actual do InoveJuris — 01/12/2026

> **Fonte de verdade única.** Sempre que perguntar “Fase X foi realizada?”, consulte este arquivo primeiro.
> Se um item estiver marcado como ✅, ele foi implementado **e testado**. Se ⏳, ainda não foi concluído.

---

## 📊 Painel Resumo

| Frente | Descrição | Status |
|--------|-----------|--------|
| **Frente 1** | Cadastro/Edição de Empresa Standalone (`/organizacao`) | ✅ **100% concluída e testada** |
| **Frente 2** | Roadmap Multi‑tenant: Passos 8‑13 + Fases 3/3D | ⏳ **Pendente** |
| **Frente 3** | Segurança / SQL preparado e executado | ✅ **100% concluída** |
| **Frente 4** | Login / Mensagem de Expiração de Acesso | ✅ **100% concluída e testada** |
| **Frente 5** | UI/UX de Permissões (Fases 0‑8) | ⏳ **Pendente** |
| **Frente 6** | Multitenancy consolidada (RLS, helpers) | ⏳ **Parcial** (helpers OK, RLS pendente) |
| **Frente 7** | Backup / Destinos múltiplos (Google Drive) | ⏳ **Pendente** (adiado) |
| **Frente 8** | Testes funcionais em produção | ⏳ **Pendente** (parcial) |
| **Frente 9** | Pendências operacionais / documentais | ⏳ **Pendente** |
| **Frente 10** | Decisões pendentes do usuário | ⏳ **Pendente** |

---

## 🔴 FRENTE 1 — Cadastro / Edição de Empresa Standalone

**Documento:** `docs/PENDENCIAS-MULTITENANT-20261130.md` — seção B  
**Commit base:** `3cb758f` (R1)  
**Status:** ✅ **100% concluída e testada**

| Item | Descrição | Status | Evidência |
|------|-----------|--------|-----------|
| 1.1 | Tela própria de cadastrar empresa (sem criar usuário) | ✅ | `openOfficeForm()` + modal “Novo escritório” + `save_company` sem `p_id`. |
| 1.2 | Tela própria de editar empresa (nome, homologação/produção) com `id` | ✅ | Botão “Editar” passa `id` → `save_company(p_id)`. |
| 1.3 | `app_unified_save_company` aceita `p_id` e UI expõe | ✅ | UI chama `save_company` com `id` (editar) ou sem (criar). |
| 1.4 | `+ Nova empresa` → fluxo só‑de‑empresa | ✅ | Botão chama `openOfficeForm()` (não o wizard de usuário). |
| 1.5 | CPF/CNPJ + Cidade + UF na empresa | ✅ | Colunas `documento`, `cidade`, `uf` adicionadas; RPC e UI actualizadas. Teste: `INSERT … RETURNING` confirmou gravação. |
| 1.6 | Gravar slug automaticamente | ✅ | Função `normalize_slug` + trigger `trg_fill_slug_on_organization` + RPC com fallback. Teste: slug gerado automaticamente (`"Escritório Teste"` → `"escritório-teste"`). |

**Arquivos alterados:**
- `docs/FORWARD-ORG-DOCUMENTO-CIDADE-20261201.sql` (novo)
- `app/api/organization/unified/route.ts` (repassa `p_documento`, `p_cidade`, `p_uf`)
- `app/organizacao/page.tsx` (estados `officeDocumento`, `officeCidade`, `officeUf`; campos no modal)

**SQL executado pelo usuário (confirmado):**
- `ALTER TABLE organizations ADD COLUMN documento/cidade/uf`
- `CREATE OR REPLACE FUNCTION app_unified_save_company(...)` com novos parâmetros
- Trigger `trg_fill_slug_on_organization` + função `normalize_slug`

---

## 🟠 FRENTE 2 — Roadmap Multi‑tenant: Passos 8‑13 + Fases 3/3D

**Documentos:** `docs/PENDENCIAS-MULTITENANT-20261130.md` (seção C), `docs/ROADMAP-MULTITENANT-20261127.md`  
**Status:** ⏳ **Pendente**

| Item | Descrição | Status | Próximo passo |
|------|-----------|--------|--------------|
| 2.1 | Passo 8 — `organization_id` em auditoria, views `security_invoker`, Storage por tenant | ⏳ SQL pronto, não executado | Executar `FORWARD-AUDIT-ORG-EXCLUSAO-20261128.sql` + `FORWARD-STORAGE-TENANT-PREFIXO-20261128.sql`; depois `VERIFY-PASSO-8-ESTADO-20261128.sql`. |
| 2.2 | Passo 9 — Membership + break‑glass/LGPD por tenant | ⏳ Parcial | Fechar política de break‑glass; garantir `user_organizations` preenchido. |
| 2.3 | Passo 10 — Onboarding de nova organização | ⏳ Bloqueado por 2.2 | Criar wizard de onboarding. |
| 2.4 | Passo 11 — Restore 100% em banco novo | ⏳ Pendente | Depende de medições futuras. |
| 2.5 | Passo 12 — RLS restritiva (~56 tabelas) | ⏳ Não iniciada | Aplicar policies `AS RESTRICTIVE` em lotes. |
| 2.6 | Passo 13 — Multi‑tenant real para locação | ⏳ Bloqueado | Só depois de 8‑12 + pen test. |
| 2.7 | Fase 3 — Módulo unificado (RCs) | ⏳ SQL pronto, não executado | Executar `FORWARD-FASE3-*`. |
| 2.8 | Fase 3D — CRUD produção + RLS granular + deprecated | ⏳ Depende de 2.7 | Refinar policies após Fase 3. |

---

## 🟡 FRENTE 3 — Segurança / Banco com SQL preparado e executado

**Status:** ✅ **100% concluída** (SQLs aplicados + VERIFYs OK no SQL Editor pelo usuário)  
**Fonte:** `docs/DOC-CORRECAO-5-PENDENCIAS-20261201.md` (linhas 225‑240)

| Item | O que foi feito | Status | Evidência |
|------|-----------------|--------|-----------|
| 3.1 | `FORWARD-SYSTEM-SETTINGS-SECRETS-20261201.sql` | ✅ **Aplicado** | 01/12 18:41 UTC; `VERIFY-SYSTEM-SETTINGS-SECRETS` OK. Revoga `SELECT` de `system_settings` para `anon/authenticated`, mantém `service_role`. |
| 3.2 | `FORWARD-BACKUP-LOGS-TENANT-20261201.sql` | ✅ **Aplicado** | 01/12 18:43 UTC; `VERIFY-BACKUP-LOGS-TENANT` OK (grants/RLS). Adiciona `environment`/`organization_id`/`actor_user_id`, índice, lockdown. |
| 3.3 | `VERIFY-EXEC-SQL-GRANTS-20261127.sql` | ✅ **OK** | `anon/authenticated/public = 0`, `service_role = 1`. |
| 3.4 | `FORWARD-TRAVA-AMBIENTE-DEMO-20261201.sql` | ✅ **Concluído** | Já aplicado + trigger `trg_enforce_superadmin_env` ativa + função confirmada. |

**Rollbacks disponíveis (só em caso de problema):**
- `docs/ROLLBACK-SYSTEM-SETTINGS-SECRETS-20261201.sql`
- `docs/ROLLBACK-BACKUP-LOGS-TENANT-20261201.sql`

---

## 🟡 FRENTE 4 — Login / Mensagem de Expiração

**Documentos:** `docs/DOC-MENSAGEM-LOGIN-EXPIRACAO-ACESSO-20261201.md`, `docs/FORWARD-LOGIN-EXPIRED-MESSAGE-20261201.sql`, `docs/VERIFY-LOGIN-EXPIRED-MESSAGE-20261201.sql`, `docs/ROLLBACK-LOGIN-EXPIRED-MESSAGE-20261201.sql`  
**Commit frontend:** `7c4eb60`  
**Status:** ✅ **100% concluída e testada**

| Item | Descrição | Status | Evidência |
|------|-----------|--------|-----------|
| 4.1 | Aplicar `FORWARD-LOGIN-EXPIRED-MESSAGE` no banco | ✅ | Usuário executou; `VERIFY` confirmou todos `true`. |
| 4.2 | Rodar `VERIFY` pós‑FORWARD | ✅ | `senha_antes_de_expiracao=true`, `msg_expirada=true`, `code_account_expired=true`, `login_attempts_conta_expirada=true`, `mantém_*=true`. |
| 4.3 | Testar cenários de login | ✅ | Todos os 6 cenários testados: null entra, futura entra, current_date entra, passada+senha certa → “Usuário com data de acesso expirada.”, passada+senha errada → “E‑mail ou senha inválidos.”, ≥5/10min → rate‑limited. |

**Arquivos alterados (frontend, já deployado):**
- `app/api/auth/session/route.ts` — `fail(error, status, code?)`
- `lib/auth.tsx` — `AuthRequestError{code}`, `AuthResponse.code`, `validateCredentials` devolve `code`
- `app/login/page.tsx` — mensagem “Usuário com data de acesso expirada.” quando `code === 'account_expired'`

---

## 🔵 FRENTE 5 — UI/UX de Permissões (Plano Fases 0‑8)

**Status:** ⏳ **Pendente**

| Fase | Atividade | Status |
|------|-----------|--------|
| 5.1 | Inventário de páginas/botões que verificam permissão | ⏳ |
| 5.2 | Definir resource/action no banco | ⏳ |
| 5.3 | Criar hook `useCan` | ⏳ |
| 5.4 | Criar componente `BtnAcao` | ⏳ |
| 5.5 | Substituir botões manuais por `<BtnAcao>` | ⏳ |
| 5.6 | Menus laterais consistentes | ⏳ |
| 5.7 | Testes E2E por role_key | ⏳ |
| 5.8 | Deploy | ⏳ |
| 5.9 | Documentar novo padrão | ⏳ |

---

## 🟣 FRENTE 6 — Multitenancy consolidada

| Item | Descrição | Status |
|------|-----------|--------|
| 6.1 | RLS restritiva | ⏳ Pendente |
| 6.2 | Helpers `_rls_organization_id()` / `_rls_test_shared()` | ✅ Concluídos (27/11) |
| 6.3 | Braço test compartilhado | ✅ Aplicado (27/11, 39 policies P0) |
| 6.4 | OAuth | ⏳ Adiado |
| 6.5 | Restore 100% | ⏳ Bloqueado |

---

## 🟣 FRENTE 7 — Backup / Destinos múltiplos

| Item | Descrição | Status |
|------|-----------|--------|
| 7.1 | Multi‑destino / Google Drive | ⏳ Bloqueado (arquitetura/credenciais) |
| 7.2 | Outlook/Microsoft | ✅ Descartado |

---

## 🔴 FRENTE 8 — Testes funcionais em produção

| Item | Descrição | Status |
|------|-----------|--------|
| 8.1 | Configurações/SMTP/backup/restore | ⏳ Pendente |
| 8.2 | Novo cadastro de escritório | ✅ Validado (Frente 1) |
| 8.3 | Permissões de CRUD (Caso Heitor) | ⏳ Pendente |
| 8.4 | Kid ECC / login | ✅ Confirmado; login testado (Frente 4) |

---

## 🟣 FRENTE 9 — Pendências operacionais / documentais

| Item | Descrição | Status |
|------|-----------|--------|
| 9.1 | environment em todas as rotas | ⏳ Pendente |
| 9.2 | Realtime — documentar | ⏳ Pendente |
| 9.3 | Conferir outros FORWARDs (T1) | ⏳ Pendente |

---

## 🟣 FRENTE 10 — Decisões pendentes do usuário

| Item | Descrição | Status |
|------|-----------|--------|
| 10.1 | Destino do `mockup-inovejuris-permissoes.html` | ⏳ Pendente |
| 10.2 | Commit/push/deploy pendentes | ⏳ Aguardando pedido explícito |

---

## 📝 Histórico de Commits Relevantes

| Commit | Descrição |
|--------|-----------|
| `7c4eb60` | `feat(auth): propaga code do app_authenticate e mostra conta expirada no login` |
| `3cb758f` | `feat(organizacao): cadastro e edicao standalone de escritorio` (R1) |
| `417c58b` | `docs(multitenant): reanálise Frente 1 — resolvida no R1, pendentes CNPJ/cidade` |
| `51903a0` | `docs(security): R2 local-agent service_role, R3 kid ECC, R6 recalc ambiente` |
| `58ffb7b` | `fix(seguranca): le configuracoes no servidor e isola backup por tenant` |

---

## 🔧 Alterações Pendentes de Commit (não commitadas)

| Arquivo | Descrição |
|---------|-----------|
| `app/api/organization/unified/route.ts` | Repassa `p_documento`, `p_cidade`, `p_uf` |
| `app/organizacao/page.tsx` | Estados `officeDocumento`, `officeCidade`, `officeUf`; campos no modal |
| `docs/FORWARD-ORG-DOCUMENTO-CIDADE-20261201.sql` | Script SQL para colunas + RPC |
| `docs/PENDENCIAS-MULTITENANT-20261130.md` | Actualizado item 1.6 como resolvido |

---

## 📌 Regra Permanente

- **Um único banco.** `production` / `test` são valores de `environment`.
- **Agente não executa SQL.** Usuário roda no SQL Editor.
- **Commit/push/deploy só com pedido explícito.**
- **Nunca expor credenciais/secrets/tokens.**

---

*Última actualização: 01/12/2026. Consulte este arquivo antes de perguntar sobre o estado de qualquer frente.*