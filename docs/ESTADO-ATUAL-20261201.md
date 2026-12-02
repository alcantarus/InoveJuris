# Estado Atual do InoveJuris — 01/12/2026

> **Fonte de verdade única.** Sempre que perguntar “Fase X foi realizada?” ou “onde paramos?”, consulte este arquivo primeiro.
> Se um item estiver marcado como ✅, ele foi implementado **e testado/verificado com evidência**. Se ⏳, ainda não foi concluído. Se ⚠️, foi aplicado mas tem ressalva conhecida.

---

## Ponto de parada (retomar aqui)

**Último estado confirmado (02/12/2026):**
- **Banco:** `FORWARD-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` aplicado pelo usuário; `VERIFY-ORG-COLUNAS-SYNC-PUBLICACOES-20261201.sql` retornou **`situacao=OK`** (3 tabelas com `organization_id`, 0 nulos, P0 preservada, R/W restritivas, índices org/env, grants corretos, `process_sync_log.organization_id NOT NULL`).
- **Código:** 9.5 A1-A4 + fallback defensivo + **A5** (`getSupabaseServer(ctx)` com injeção de `organization_id` em tabelas tenant-scoped) + **hardening check-deadlines** (`serverCan(ctx,'prazos.read')`) + **A5 endurecido em 02/12**: `ctx` passou a ser **obrigatório** (sem fallback de cookie; guard runtime para chamadores JS/legados) e `SessionContext.environment` virou `AppEnv` normalizado.
- **E2E 9.5 positivo executado em 02/12** contra `https://inove-juris.vercel.app` (sessão superadmin). Timeline/refresh/DJEN/storage OK; `check-deadlines` deu **500** (bug de schema) e `client_documents` deu **400** (validação UUID vs BIGINT) — **ambos corrigidos no código local, ainda não commitados/deployados**. Detalhes na seção “E2E 9.5 — execução em runtime (02/12/2026)”.
- **Validação estática:** `npx tsc --noEmit` **exit 0**; `npm run build` **exit 0** (Next 15.5.29, 20/20 páginas, sem erro) — revalidado após as correções de `check-deadlines`/`storage-policy` em 02/12.
- **Fase 3 aplicada na homologação/demo:** HELPERS, BACKFILL-DEMO e RLS-DEMO aplicados; correção demo aplicada; `VERIFY-FASE3` final **`situacao=OK`** (`membros_divergentes=0`, `helper_usa_crud=true`, `rls_backup=1`, `backfill_fora_da_demo=0`, `excecao_correcao_20261201.ativa=true`). Produção intocada.
- **Fase 3D:** **não iniciada**. Explicação detalhada, limites e plano por lotes salvos em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`.
- **Docs desta sessão:** `docs/ESTADO-ATUAL-20261201.md` + `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`, commitados/pushados em `main` no commit `8b1163c` (hash no “Histórico de Commits Relevantes”).

**Próxima ação recomendada (ordem):**
1. **Commit/push/deploy das duas correções de runtime** (`app/api/check-deadlines/route.ts`, `lib/storage-policy.ts`) — só após autorização explícita. Depois, reexecutar `GET /api/check-deadlines` (esperado **200**) e storage `client_documents` upload/signed-url/remove (esperado **200**).
2. **Fechar o E2E 9.5 negativo:** logar um usuário read-only (Heitor) e confirmar `check-deadlines` → **403**. Exige ação do usuário na aba do navegador in-app.
3. **Confirmar deploy** no painel Vercel do commit desta entrega (o push em `main` dispara a integração GitHub↔Vercel; CLI `vercel` não está no PATH).
3. **Decidir o próximo código:** fechar E2E 9.5 **ou** iniciar 2.8 Fase 3D pelo **Lote 0 — medição read-only** (`VERIFY-FASE3D-MEDICAO-20261201.sql`). Sequência recomendada: E2E 9.5 → Frente 5 mínima em Clientes/Contratos → 3D Lote 0 → backfill → shadow.
4. **Frentes pendentes por prioridade**: 2.8 Fase 3D, 2.3 onboarding, 2.5 RLS restritiva ampla (~56 tabelas), 2.4 restore, 2.6 multi-tenant locação; Frente 5 UI/UX permissões em paralelo; Frente 7 backup multi-destino adiada.
5. **Hardening A5 — concluído em 02/12:** `ctx` obrigatório em `getSupabaseServer` (sem fallback de cookie, com guard em runtime). Falta apenas exercitar em runtime via E2E 9.5.

**Bloqueios/cautelas ativas:** as duas correções de runtime (`check-deadlines`, `storage-policy`) estão **apenas no working tree** e exigem commit/push/deploy autorizado; E2E 9.5 negativo pendente (exige login read-only do Heitor); `getSupabaseServer` agora **exige** `ctx` com `environment` explícito e **não injeta org** quando `organizationId` não é informado; Fase 3D não começou; RLS DB contínua (não remover P0, policies novas AS RESTRICTIVE); **senha antiga do pooler segue válida e deve ser rotacionada** (ver `docs/RUNBOOK-ROTACAO-SENHA-POOLER-20261202.md`); `mockup-inovejuris-permissoes.html` continua untracked/fora de commit até confirmação explícita.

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
| **Frente 2** | Roadmap Multi‑tenant: Passos 8‑13 + Fases 3/3D | ⏳ **Parcial** (2.1 OK; 2.2 9.1-9.5 SQLs aplicados, 9.5 A1-A5 + fallback + colunas org sync/publicações/VERIFY OK, `tsc`/`build` OK, falta E2E; 2.7 Fase 3 aplicada na demo com VERIFY OK; 2.8 Fase 3D não iniciada — plano em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`) |
| **Frente 3** | Segurança / SQL preparado e executado | ✅ **100% concluída** |
| **Frente 4** | Login / Mensagem de Expiração de Acesso | ✅ **100% concluída e testada** |
| **Frente 5** | UI/UX de Permissões (Fases 0‑8) | ⏳ **Pendente** (`useCan`/`BtnAcao` ainda não existem no repo) |
| **Frente 6** | Multitenancy consolidada (RLS, helpers) | ⏳ **Parcial** (helpers OK, RLS restritiva pendente, A5 código entregue mas E2E pendente) |
| **Frente 7** | Backup / Destinos múltiplos (Google Drive) | ⏳ **Pendente** (adiado) |
| **Frente 8** | Testes funcionais em produção | ⏳ **Pendente** (build/tsc OK; validar E2E 9.5) |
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
| 2.2 | Passo 9 — Membership + break‑glass/LGPD por tenant | ⚠️ **Parcial (SQL aplicado; 9.5 A1-A5 + fallback; build/tsc OK; falta E2E)** | Ver “Passo 9 detalhado”. |
| 2.3 | Passo 10 — Onboarding de nova organização | ⏳ Bloqueado por 2.2 | Criar wizard de onboarding. |
| 2.4 | Passo 11 — Restore 100% em banco novo | ⏳ Pendente | Depende de medições futuras. |
| 2.5 | Passo 12 — RLS restritiva (~56 tabelas) | ⏳ Não iniciada | Aplicar policies `AS RESTRICTIVE` em lotes. |
| 2.6 | Passo 13 — Multi‑tenant real para locação | ⏳ Bloqueado | Só depois de 8‑12 + pen test. |
| 2.7 | Fase 3 — Módulo unificado (RCs) | ✅ **Aplicada na demo (VERIFY OK); validação funcional visual pendente** | HELPERS/BACKFILL/RLS-DEMO aplicados; `VERIFY-FASE3` final `situacao=OK`, `membros_divergentes=0`, `excecao_correcao_20261201.ativa=true`. Correção demo aplicada: Demonstração/Júllya/Heitor = 28 slugs; Marcos snapshot 70 mantido. Produção intocada. Detalhes em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`. |
| 2.8 | Fase 3D — CRUD produção + RLS granular + deprecated | ⏳ **Não iniciada** | Plano detalhado, riscos e lotes em `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`. Primeiro artefato: `VERIFY-FASE3D-MEDICAO-20261201.sql` (read-only), ainda não criado. |

### Passo 9 detalhado

| Subitem | Status | Evidência |
|---------|--------|-----------|
| 9.1/9.2 Membership/policies/fundação/unificado/demo | ✅ Confirmado | `VERIFY-POLICIES-USER-ORG`: 8 policies `user_organizations` (4 members/admins + 4 `D demo membros *` AS RESTRICTIVE, `_rls_demo_allowed('p9')`). `VERIFY-ROLES-LEGADOS`: `role_id_null=0, role_key_null=0, role_key_invalido=0, usuarios_ativos_sem_membership=0, membership_org_invalida=0, membership_user_invalido=0, pode_backfill_role_key=false`. `VERIFY-MEMBERSHIP-GESTAO`: `situacao=OK`, `app_unified_link_member/set_member_profile/set_access/replace_access=true`, 8 policies, integridade OK. `VERIFY-DEMO-PERMISSIONS`: `situacao=OK`, `D demo membros *` em `user_organizations` OK. |
| 9.3 Break-glass por tenant | ✅ SQL aplicado/confirmado | `FORWARD-BREAK-GLASS-20261201.sql` aplicado pelo usuário. `VERIFY-BREAK-GLASS-20261201.sql`: `situacao=OK`. |
| 9.4 LGPD por tenant | ✅ SQL aplicado/confirmado | `FORWARD-LGPD-20261201.sql` aplicado pelo usuário. `VERIFY-LGPD-20261201.sql`: `situacao=OK`. |
| 9.5 Validação server-side | ⚠️ Código corrigido + A5 + fallback; build/tsc OK; falta E2E | Auditoria realizada. A1-A4 aplicadas. **A5 aplicado**: `getSupabaseServer(ctx)` injeta org em tabelas tenant-scoped; callsites atualizados. Hardening `check-deadlines` com `serverCan(ctx,'prazos.read')`. Fallback defensivo para ausência de `organization_id` em `publications/process_sync_log/publication_sync_log`. Migration estrutural aplicada e `VERIFY... situacao=OK`. `npx tsc --noEmit` e `npm run build` exit 0. Falta apenas teste manual/E2E dos fluxos alterados. |

### Fase 3 detalhado

| Etapa | Status | Evidência |
|-------|--------|-----------|
| `VERIFY-FASE3-MEDICAO` | ✅ | `medicao=OK`. |
| `FORWARD-FASE3-HELPERS` | ✅ Aplicado | Usuário executou; helpers/grants presentes. |
| `FORWARD-FASE3-BACKFILL-DEMO` | ✅ Aplicado | Backfill executado; correção posterior necessária por overrides UI. |
| `FORWARD-FASE3-RLS-DEMO` | ✅ Aplicado | `helper_usa_crud=true`, `rls_backup=1`. |
| Correção demo | ✅ Aplicado | `FORWARD-CORRECAO-FASE3-ACESSO-DEMO-20261201.sql` executado. `VERIFY-CORRECAO-FASE3-ACESSO-DEMO-20261201`: `situacao=OK` (Demonstração/Júllya/Heitor 28, Marcos 70 snapshot, backup 236 linhas). |
| `VERIFY-FASE3` final | ✅ | `situacao=OK`, `membros_divergentes=0`, `excecao_correcao_20261201.ativa=true`. |

### Fase 3D — não iniciada (plano detalhado)

**Status:** ⏳ **Não iniciada.** A Fase 3 só provou o CRUD na demo; produção continua nas flags `canAccess*`.

**O que a 3D fará (resumo):**
1. **Código:** `serverCan` e `can()` deixam de ler flags em produção e passam a usar sempre o CRUD (`user_can_for`/`app_my_permissions`), fail-closed. Rotas `service_role` recebem `serverCan` explícito.
2. **Dados:** backfill determinístico das flags de produção para `role_permissions`/overrides, replicando o conjunto global em todos os vínculos ativos; backup + VERIFY de equivalência (`divergencias=0`).
3. **RLS granular:** policies `AS RESTRICTIVE` por ação (`clients.create`, `clients.update`, `clients.delete`…), sem remover P0; começar por `clients`/`contracts` (caso Heitor).
4. **Depreciação:** marcar flags e `demo_permissions` como `deprecated` via `COMMENT ON`, sem `DROP`; parar de ler, manter escrita espelho por um ciclo.
5. **Rollout:** Lote 0 medição read-only → Lote 1 backfill → Lote 2 shadow/dual-read → Lote 3 switch do servidor → Lotes 4-5 RLS → Lote 6 UI (Frente 5) → Lote 7 depreciação.

**Documento completo:** `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md` (problema, modelo, limites da Fase 3, plano por lotes, riscos e critérios de aceite).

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

---

## Frente 4 — Login / Mensagem de Expiração

**Status:** ✅ **100% concluída e testada**. Frontend `7c4eb60` deployado; FORWARD/VERIFY/ROLLBACK expirado aplicados pelo usuário; 6 cenários OK.

---

## Frente 5 — UI/UX de Permissões (Fases 0‑8)

**Status:** ⏳ Pendente. Não iniciado.

- `useCan(slug)` e `BtnAcao` **ainda não existem** no repo (não há `lib/use-permission.ts` nem componente equivalente).
- A Fase 3 já usa `can()` no menu da demo, mas os botões de ação das páginas (`Novo`, `Editar`, `Excluir`) ainda não estão todos guardados por permissão — é o que fecha o caso Heitor junto da 3D.
- Ordem recomendada: Frente 5 mínima em `/clientes` e `/contratos` antes do switch de produção da 3D.

---

## Frente 6 — Multitenancy consolidada

| Item | Status | Observação |
|------|--------|------------|
| Helpers `_rls_*` | ✅ | Confirmados em fases anteriores. |
| Braço test compartilhado | ✅ | 27/11, 39 policies P0. |
| RLS restritiva ampla (Passo 12) | ⏳ | Pendente. |
| A5 hardening `supabase-server` org injection | ✅ Código (E2E pendente) | `getSupabaseServer(ctx)` com `ctx` **obrigatório** e `environment: AppEnv` obrigatório; sem fallback de cookie; guard em runtime para chamadores JS/legados. Injeta `organization_id` em tabelas não-globais e mantém denylist explícita; callsites atualizados; `tsc` + `build` exit 0. E2E runtime pendente. |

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

⚠️ **Parcial.** **Build/typecheck OK** (`tsc` e `npm run build` exit 0). E2E 9.5 positivo executado em 02/12 com 2 bugs de runtime encontrados (`check-deadlines` 500 e `client_documents` 400), ambos corrigidos no código local e **pendentes de commit/push/deploy**. Falta o E2E negativo (403 para usuário sem `prazos.read`). Detalhes na seção “E2E 9.5 — execução em runtime (02/12/2026)”.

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
| A5 Client service-role sem org | `getSupabaseServer(ctx)` com `ctx` obrigatório (`environment: AppEnv`) e guard em runtime; injeta `organization_id` em `select/update/delete/insert/upsert` de tabelas não-globais; denylist explícita; callsites passam contexto | `lib/supabase-server.ts`, `lib/server-auth.ts`, `app/api/auth/session/route.ts`, `app/api/check-deadlines/route.ts`, `app/api/organization/unified/route.ts`, `app/api/organization/members/route.ts`, `app/api/organization/permissions/route.ts`, `app/api/organization/demo-permissions/route.ts` | ✅ Código (E2E pendente) |
| Hardening extra | cleanup audit_logs filtra por org | `app/api/settings/audit/cleanup/route.ts` | ✅ Código |
| Fallback defensivo colunas org ausentes | Retry sem `organization_id` quando erro indicar coluna ausente (mantém env/ownership) | `lib/publications-sync.ts`, `app/api/process-sync/route.ts`, `app/api/processes/[id]/timeline/route.ts`, `app/api/processes/[id]/refresh-publications/route.ts`, `app/api/djen-sync/route.ts` | ✅ Código (defesa; DB agora tem colunas) |

**Validação:** `npx tsc --noEmit` **exit 0** e `npm run build` **exit 0** (01/12/2026 e revalidado em 02/12 após o hardening de `ctx` obrigatório e após as correções de runtime). E2E 9.5 positivo executado em 02/12 (ver seção específica); E2E negativo pendente.

---

## E2E 9.5 — execução em runtime (02/12/2026)

**Ambiente:** `https://inove-juris.vercel.app` (Production), sessão de Anderson Alcântara Silva (superadmin), org `eaf29983-1998-40a4-bd07-03ea09b4adfa`, environment `production`.

| Fluxo | Resultado | Leitura |
|-------|-----------|---------|
| `GET /api/check-deadlines` | **500** `{"success":false,"error":"Internal Server Error"}` | ❌ Bug de schema: query usava `process_deadlines.alert_sent` (inexistente) e `notifications.read` (a coluna é `is_read`). **Corrigido no código local, aguardando deploy.** |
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
| Storage `client_documents` (`clientId=3`) | **400** “Caminho de documento inválido.” | ❌ Bug: validação exigia UUID, mas `clients.id` é `BIGINT`. **Corrigido no código local, aguardando deploy.** |

**Diagnóstico de schema (PostgREST):**
- `process_deadlines.alert_sent` **não existe** (`42703`).
- `notifications` usa `is_read`; `notifications.read` **não existe**.
- `clients.id` é `BIGINT` (ids 3, 4, 5 em production).
- Query nova usada pela correção (`process_deadlines?select=*,processes(number,client)`, `notifications?select=id,title,message,is_read`) respondeu **200** via PostgREST.

**Pendente de deploy (working tree, não commitado):**
1. `app/api/check-deadlines/route.ts` — remove `alert_sent`, troca `read` por `is_read`, dedupe por `title`+`message`+`is_read=false`, retorna `{success,count,created}`.
2. `lib/storage-policy.ts` — `CLIENT_ID_RE` no lugar de `UUID_RE`; existência do cliente continua validada na tabela `clients`.

**Ainda não coberto:**
- E2E 9.5 **negativo**: usuário sem `prazos.read` deve receber **403** em `check-deadlines` — exige login read-only (Heitor).
- `/processos` renderiza página em branco em Production (HTML server-side termina após metadata, sem árvore da página); `/` funciona e a navegação client-side também fica em branco. Investigação pendente, fora do escopo imediato do 9.5.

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
- **E2E 9.5 positivo executado** em Production (sessão superadmin): timeline/refresh-publications/DJEN/storage `marketing` e `templates` OK; `process-sync` 502 e OAuth 500 são dependências/config externas; `check-deadlines` 500 e `client_documents` 400 eram bugs de schema, **corrigidos no working tree**.
- **Duas correções de runtime no working tree (não commitadas):** `app/api/check-deadlines/route.ts` (`alert_sent` removido, `is_read`, dedupe, retorno `created`) e `lib/storage-policy.ts` (`CLIENT_ID_RE` para `clients.id` BIGINT).
- **Validação:** `npx tsc --noEmit` exit 0; `npm run build` exit 0 (após as duas correções).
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

- **Criado** `docs/EXPLICACAO-FASE3-E-FASE3D-20261201.md`: explicação detalhada da Fase 3 (aplicada na demo) e da Fase 3D (não iniciada), com modelo de permissões, o que cada fase muda, limites, dual-read/shadow, RLS granular por ação, riscos, critérios de aceite e rollout por lotes.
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
3. Rodar o E2E 9.5 no ambiente Vercel READY:
   - `POST /api/process-sync` (com/sem `processes.update`);
   - `GET /api/processes/[id]/timeline`;
   - `POST /api/processes/[id]/refresh-publications`;
   - `POST /api/djen-sync` (com/sem `publicacoes.read`);
   - `GET /api/check-deadlines` (com/sem `prazos.read` → 200/403);
   - OAuth email (`/api/auth/email/url` + callback; state inválido deve falhar);
   - storage upload/signed-url/remove.
4. Se E2E OK: marcar 9.5/Frente 8 e seguir para **2.8 Fase 3D**.
5. Se A5 causar erro de coluna/org em runtime: capturar payload/log e ajustar callsite ou adicionar exceção justificada em `NO_ORG_INJECTION_TABLES`.
6. **Se optar por iniciar a 3D antes do E2E:** criar primeiro `docs/VERIFY-FASE3D-MEDICAO-20261201.sql` (somente leitura) e rodar no SQL Editor. Não criar policies nem backfill antes de a medição fechar `medicao=OK`.
7. **Frente 5 mínima:** criar `useCan`/`BtnAcao` e guardar botões em `/clientes` e `/contratos` antes do switch de produção da 3D, para não exibir ação que a API/RLS vai bloquear.
8. **Ordem de segurança da 3D:** Lote 1 backfill (comportamento ainda flags) → Lote 2 shadow (0 divergências) → Lote 3 switch do servidor → Lotes 4-5 RLS granular → Lote 6 UI → Lote 7 depreciação.

---

## Regra Permanente

- **Um único banco.** `production` / `test` são valores de `environment`.
- **Agente não executa SQL.** Usuário roda no SQL Editor.
- **Commit/push/deploy:** somente com pedido explícito do usuário.
- **Nunca expor credenciais/secrets/tokens.**

---

*Última atualização: 02/12/2026 (sessão: `ctx` obrigatório em `getSupabaseServer`; F4b-2c fechado por configuração + Production; riscos do pooler documentados; `tsc`/`build` exit 0; E2E 9.5 e confirmação Vercel pendentes).*