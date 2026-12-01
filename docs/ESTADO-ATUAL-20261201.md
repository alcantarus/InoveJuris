# Estado Atual do InoveJuris — 01/12/2026

> **Fonte de verdade única.** Sempre que perguntar “Fase X foi realizada?”, consulte este arquivo primeiro.
> Se um item estiver marcado como ✅, ele foi implementado **e testado/verificado com evidência**. Se ⏳, ainda não foi concluído. Se ⚠️, foi aplicado mas tem ressalva conhecida.

---

## Como verificar fases faltantes

1. Consultar este arquivo (seções por frente e tabela resumo).
2. Para status de banco, rodar o `VERIFY-*.sql` correspondente no SQL Editor (agente não executa SQL) e comparar `situacao/resultado`.
3. Para status de código, conferir `git status`, `git log -1 --oneline` e arquivos em “Alterações Pendentes de Commit”.
4. Não marcar como feito sem evidência: resultado de VERIFY, teste manual descrito, ou commit/deploy confirmado.

---

## Painel Resumo

| Frente | Descrição | Status |
|--------|-----------|--------|
| **Frente 1** | Cadastro/Edição de Empresa Standalone (`/organizacao`) | ✅ **100% concluída e testada** |
| **Frente 2** | Roadmap Multi‑tenant: Passos 8‑13 + Fases 3/3D | ⏳ **Parcial** (2.1 OK; 2.2 9.1-9.5 SQLs aplicados, 9.5 código corrigido/pendente validação; 2.7 Fase 3 aplicada com correção demo) |
| **Frente 3** | Segurança / SQL preparado e executado | ✅ **100% concluída** |
| **Frente 4** | Login / Mensagem de Expiração de Acesso | ✅ **100% concluída e testada** |
| **Frente 5** | UI/UX de Permissões (Fases 0‑8) | ⏳ **Pendente** |
| **Frente 6** | Multitenancy consolidada (RLS, helpers) | ⏳ **Parcial** (helpers OK, RLS restritiva pendente, A5 hardening pendente) |
| **Frente 7** | Backup / Destinos múltiplos (Google Drive) | ⏳ **Pendente** (adiado) |
| **Frente 8** | Testes funcionais em produção | ⏳ **Pendente** (parcial; validar correções 9.5) |
| **Frente 9** | Pendências operacionais / documentais | ⏳ **Pendente** |
| **Frente 10** | Decisões pendentes do usuário | ⏳ **Pendente** |

---

## Frente 1 — Cadastro / Edição de Empresa Standalone

**Status:** ✅ **100% concluída e testada** (commit `79c957e`, Vercel READY `dpl_AsoukUkgzXoeVsYUQ3g6piHgg7uE`).

| Item | Descrição | Status | Evidência |
|------|-----------|--------|-----------|
| 1.1 | Tela própria de cadastrar empresa (sem criar usuário) | ✅ | `openOfficeForm()` + modal “Novo escritório” + `save_company` sem `p_id`. |
| 1.2 | Tela própria de editar empresa com `id` | ✅ | Botão “Editar” passa `id` → `save_company(p_id)`. |
| 1.3 | `app_unified_save_company` aceita `p_id` | ✅ | UI chama `save_company` com/sem `id`. |
| 1.4 | `+ Nova empresa` → fluxo só‑de‑empresa | ✅ | `openOfficeForm()`. |
| 1.5 | CPF/CNPJ + Cidade + UF | ✅ | Colunas + RPC + UI; teste INSERT/RETURNING. |
| 1.6 | Slug automático | ✅ | `normalize_slug` + trigger `trg_fill_slug_on_organization` + fallback RPC. |

---

## Frente 2 — Roadmap Multi‑tenant: Passos 8‑13 + Fases 3/3D

**Status:** ⏳ **Parcial**

| Item | Descrição | Status | Evidência / Próximo passo |
|------|-----------|--------|---------------------------|
| 2.1 | Passo 8 — `organization_id` em auditoria, views `security_invoker`, Storage por tenant | ✅ **Já realizada** | `VERIFY-PASSO-8-ESTADO` `situacao=OK`, `sem_org=0`, `audit_tem_org=1`, `buckets_publicos=0`, `views_sem_security_invoker=0`. Não reexecutar `FORWARD-AUDIT-ORG-EXCLUSAO` (guard 704 vs 316). |
| 2.2 | Passo 9 — Membership + break‑glass/LGPD por tenant | ⚠️ **Parcial (SQL aplicado; código 9.5 corrigido, falta validação)** | Ver seção “Passo 9 detalhado”. |
| 2.3 | Passo 10 — Onboarding de nova organização | ⏳ Bloqueado por 2.2 | Criar wizard de onboarding. |
| 2.4 | Passo 11 — Restore 100% em banco novo | ⏳ Pendente | Depende de medições futuras. |
| 2.5 | Passo 12 — RLS restritiva (~56 tabelas) | ⏳ Não iniciada | Aplicar policies `AS RESTRICTIVE` em lotes. |
| 2.6 | Passo 13 — Multi‑tenant real para locação | ⏳ Bloqueado | Só depois de 8‑12 + pen test. |
| 2.7 | Fase 3 — Módulo unificado (RCs) | ⚠️ **Aplicada com correção demo** | HELPERS/BACKFILL/RLS-DEMO aplicados; `VERIFY-FASE3` final `situacao=OK`, `membros_divergentes=0`, `excecao_correcao_20261201.ativa=true`. Correção demo aplicada: Demonstração/Júllya/Heitor = 28 slugs; Marcos snapshot 70 mantido. |
| 2.8 | Fase 3D — CRUD produção + RLS granular + deprecated | ⏳ Depende de 2.7 | Refinar policies após Fase 3. |

### Passo 9 detalhado

| Subitem | Status | Evidência |
|---------|--------|-----------|
| 9.1/9.2 Membership/policies/fundação/unificado/demo | ✅ Confirmado | `VERIFY-POLICIES-USER-ORG`: 8 policies `user_organizations` (4 members/admins + 4 `D demo membros *` AS RESTRICTIVE, `_rls_demo_allowed('p9')`). `VERIFY-ROLES-LEGADOS`: `role_id_null=0, role_key_null=0, role_key_invalido=0, usuarios_ativos_sem_membership=0, membership_org_invalida=0, membership_user_invalido=0, pode_backfill_role_key=false`. `VERIFY-MEMBERSHIP-GESTAO`: `situacao=OK`, `app_unified_link_member/set_member_profile/set_access/replace_access=true`, 8 policies, integridade OK. `VERIFY-DEMO-PERMISSIONS`: `situacao=OK`, `D demo membros *` em `user_organizations` OK. |
| 9.3 Break-glass por tenant | ✅ SQL aplicado/confirmado | `FORWARD-BREAK-GLASS-20261201.sql` aplicado pelo usuário. `VERIFY-BREAK-GLASS-20261201.sql`: `situacao=OK`, tabela/9 colunas/RLS/4 restritivas/open/close/grants OK. |
| 9.4 LGPD por tenant | ✅ SQL aplicado/confirmado | `FORWARD-LGPD-20261201.sql` aplicado pelo usuário. `VERIFY-LGPD-20261201.sql`: `situacao=OK`, `lgpd_consents`/RLS/4 restritivas/register/export/report/delete/grants OK. |
| 9.5 Validação server-side | ⚠️ Código corrigido; falta validação | Auditoria realizada. Correções aplicadas em código (A1-A4). Falta `npm run build`/`tsc --noEmit` e testes manuais dos fluxos alterados. |

### Fase 3 detalhado

| Etapa | Status | Evidência |
|-------|--------|-----------|
| `VERIFY-FASE3-MEDICAO` | ✅ | `medicao=OK`. |
| `FORWARD-FASE3-HELPERS` | ✅ Aplicado | Usuário executou; helpers/grants presentes. |
| `FORWARD-FASE3-BACKFILL-DEMO` | ✅ Aplicado | Backfill executado; correção posterior necessária por overrides UI. |
| `FORWARD-FASE3-RLS-DEMO` | ✅ Aplicado | `helper_usa_crud=true`, `rls_backup=1`. |
| Correção demo | ✅ Aplicado | `FORWARD-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql` executado. `VERIFY-CORRECAO-FASE3-ACESSO-DEMO-20261201`: `situacao=OK` (Demonstração/Júllya/Heitor 28, Marcos 70 snapshot, backup 236 linhas). |
| `VERIFY-FASE3` final | ✅ | `situacao=OK`, `membros_divergentes=0`, `excecao_correcao_20261201.ativa=true`. Observação: `etapa` ajustada no script para não depender de `overrides_backfill` após correção. |

---

## Frente 3 — Segurança / SQL preparado e executado

**Status:** ✅ **100% concluída** (evidência em `docs/DOC-CORRECAO-5-PENDENCIAS-20261201.md`).

| Item | Status | Evidência |
|------|--------|-----------|
| `FORWARD-SYSTEM-SETTINGS-SECRETS-20261201` | ✅ | Aplicado 01/12 18:41 UTC; VERIFY OK. |
| `FORWARD-BACKUP-LOGS-TENANT-20261201` | ✅ | Aplicado 01/12 18:43 UTC; VERIFY OK. |
| `VERIFY-EXEC-SQL-GRANTS-20261127` | ✅ | `anon/authenticated/public=0`, `service_role=1`. |
| `FORWARD-TRAVA-AMBIENTE-DEMO` | ✅ | Aplicado; trigger `trg_enforce_superadmin_env` ativa. |

---

## Frente 4 — Login / Mensagem de Expiração

**Status:** ✅ **100% concluída e testada**. Frontend `7c4eb60` deployado; FORWARD/VERIFY/ROLLBACK expirado aplicados pelo usuário; 6 cenários OK.

---

## Frente 5 — UI/UX de Permissões (Fases 0‑8)

**Status:** ⏳ Pendente. Não iniciado.

---

## Frente 6 — Multitenancy consolidada

| Item | Status | Observação |
|------|--------|------------|
| Helpers `_rls_*` | ✅ | Confirmados em fases anteriores. |
| Braço test compartilhado | ✅ | 27/11, 39 policies P0. |
| RLS restritiva ampla (Passo 12) | ⏳ | Pendente. |
| A5 hardening `supabase-server` org injection | ⏳ | Não aplicado; risco de regressão futuro, mitigação atual por filtros explícitos nas rotas corrigidas. |

---

## Frente 7 — Backup / Destinos múltiplos

⏳ Pendente/adiado (Google Drive). Outlook descartado.

---

## Frente 8 — Testes funcionais em produção

⏳ Pendente. Prioridade após 9.5: validar build/typecheck e fluxos alterados (sync processo, timeline, refresh publicações, DJEN sync, check-deadlines, OAuth email, storage upload/remove/signed-url).

---

## Frente 9 — Pendências operacionais / documentais

⏳ Pendente: environment em todas as rotas; Realtime documentar; conferir outros FORWARDs T1.

---

## Frente 10 — Decisões pendentes

| Item | Status |
|------|--------|
| Destino do `mockup-inovejuris-permissoes.html` | ⏳ Pendente (arquivo untracked) |
| Commit/push/deploy das alterações atuais | ⏳ Em andamento por pedido explícito do usuário |

---

## Correções 9.5 Server-side (código, nesta sessão)

| Achado | Correção aplicada | Arquivos |
|--------|-------------------|----------|
| A1 Processo/DJEN service_role sem org/perm | `serverCan` + validação ownership `processes.organization_id` + filtros org; `publications-sync` aceita `organizationId` | `app/api/process-sync/route.ts`, `app/api/processes/[id]/timeline/route.ts`, `app/api/processes/[id]/refresh-publications/route.ts`, `app/api/djen-sync/route.ts`, `lib/publications-sync.ts` |
| A2 check-deadlines anon global | `getSupabaseServer` + `requireSessionContext` + escopo env/org | `app/api/check-deadlines/route.ts` |
| A3 OAuth callback sem state/sessão/tenant | state nonce + cookies httpOnly + `requireAdminContext`; grava em org/env da sessão | `app/api/auth/email/url/route.ts`, `app/api/auth/email/callback/route.ts` |
| A4 Storage client_documents sem org | Filtro `organization_id` com fallback defensivo | `lib/storage-policy.ts` |
| Hardening extra | cleanup audit_logs filtra por org | `app/api/settings/audit/cleanup/route.ts` |

**Riscos residuais 9.5:** A5 não aplicado; colunas `organization_id` podem faltar em algum schema (filtros condicionais adicionados, mas não em todos os pontos); build/testes não executados.

---

## Arquivos SQL criados/aplicados nesta sessão (usuário executou no SQL Editor)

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
| `docs/ROLLBACK-FASE3-HELPERS-20261201.sql` | Atualizado/criado (não executado) |
| `docs/ROLLBACK-FASE3-RLS-DEMO-20261201.sql` | Criado/atualizado (não executado) |
| `docs/VERIFY-FASE3-20261201.sql` | Atualizado; VERIFY final OK |
| `docs/VERIFY-FASE3-MEDICAO-20261201.sql` | Existente; executado OK |
| `docs/FORWARD-FASE3-HELPERS/BACKFILL-DEMO/RLS-DEMO-20261201.sql` | ✅ Aplicados pelo usuário |

## Docs atualizados nesta sessão

- `docs/ESTADO-ATUAL-20261201.md` (este arquivo)
- `docs/VERIFY-DEMO-PERMISSIONS-20261129.sql` (corrigido alias `on` reservado; verificação no lugar certo)
- `docs/VERIFY-ROLES-LEGADOS-20261129.sql` (reescrito JSONB único)
- `docs/VERIFY-MEMBERSHIP-GESTAO-20261129.sql` (reescrito JSONB único, checa unificado + 8 policies)
- `docs/VERIFY-POLICIES-USER-ORG-20261129.sql` (reescrito diagnóstico consolidado; não reexecutado nesta sessão final, mas arquivo pronto)
- `docs/FORWARD-FASE3-HELPERS-20261201.sql` (backup defs pre-existentes)

---

## Histórico de Commits Relevantes

| Commit | Descrição |
|--------|-----------|
| `79c957e` | `feat(organizacao): CPF/CNPJ + cidade + UF + slug automatico; docs estado atual` |
| `7c4eb60` | `feat(auth): propaga code do app_authenticate e mostra conta expirada no login` |
| `3cb758f` | `feat(organizacao): cadastro e edicao standalone de escritorio` (R1) |

---

## Alterações Pendentes de Commit (antes deste commit)

- Código 9.5: `app/api/auth/email/callback/route.ts`, `app/api/auth/email/url/route.ts`, `app/api/check-deadlines/route.ts`, `app/api/djen-sync/route.ts`, `app/api/process-sync/route.ts`, `app/api/processes/[id]/refresh-publications/route.ts`, `app/api/processes/[id]/timeline/route.ts`, `app/api/settings/audit/cleanup/route.ts`, `lib/publications-sync.ts`, `lib/storage-policy.ts`.
- Docs/SQL: arquivos listados em git status (VERIFYs atualizados, FORWARD/VERIFY/ROLLBACK break-glass/LGPD/correção Fase 3, ROLLBACKs Fase 3, FORWARD-FASE3-HELPERS).
- Untracked: `mockup-inovejuris-permissoes.html` (decisão pendente; não incluir no commit sem confirmação explícita).

---

## Regra Permanente

- **Um único banco.** `production` / `test` são valores de `environment`.
- **Agente não executa SQL.** Usuário roda no SQL Editor.
- **Commit/push/deploy:** somente com pedido explícito do usuário.
- **Nunca expor credenciais/secrets/tokens.**

---

*Última atualização: 01/12/2026 (sessão: Fase 3 aplicada+verificada, correção demo, break-glass/LGPD aplicados, auditoria 9.5 e correções A1-A4 no código; build/testes pendentes).*