# Checkpoint — 02/12/2026 (Fase 3D / Ondas 1–5)

> **Objetivo deste arquivo:** permitir retomar exatamente de onde paramos.
> **Fonte de verdade:** `docs/ESTADO-ATUAL-20261201.md` (seção “Ponto de parada”).

## 1. Onde paramos

- **Fase 3D até Lote 1C:** 0, 1A, 1B, 1B-OVERRIDES, 1C executados e verificados em 02/12.
- **Onda 1 (Clientes/Contratos/Processos):** concluída e validada. Evidência: `docs/EVIDENCIA-ONDA1-CLIENTES-CONTRATOS-PROCESSOS-20261202.md`.
- **Onda 2 (Financeiro):** código deployado (`791b1a0`,`0fd4c17`,`b25ba5c`); SQLs aplicados (L2 financeiro, fix demo p5/p6, cashflow keys, L2 cashflow, fix p6 fin_tx, hotfix fin_tx insert para receivables). Validação parcial: Heitor bloqueado em escrita cashflow; recebimento OK após hotfix. Evidência: `docs/EVIDENCIA-ONDA2-FINANCEIRO-20261202.md`.
- **Onda 3 (03A concluída, 02/12):** guards Prazos/Calendário/Publicações + modais; Lote 2 3A test OK `6/6, backup_rows=5`; deploy `3bc57df`. **3B (Documentos) concluída pela Onda 5.**
- **Onda 4A (Módulos menores, entregue 02/12 à noite):** guards UI completos (leads, produtos, doencas, indicadores, relatorios + `/doencas→products.read`) e **Lote 2 4A aplicado em `test` com VERIFY `OK, policies=22, backup_rows=17`** (leads/products/product_diseases/law_areas/diseases/indicators/indicator_tokens; FORWARD corrigido de `WITH CHECK` em DELETE e reexecutado).
- **Onda 4B (Administração, entregue e aplicada em 02/12):** guards `useCan`/`BtnAcao` em `/usuarios`, `/configuracoes`, `/organizacao` e guards `serverCan` nas rotas de organização/settings/backup e em `admin_save_user`/`admin_delete_user` (`/api/auth/session`). Ponte `ADMIN_WRITE_FLAG` mantém produção fail-closed sem regressão até o Lote 3. **Publicada em `main` no commit `bc7fc11`; deploy Vercel success.** **SQL do Lote 2 4B aplicado em `test` e verificado: 10 policies** em `users`, `system_settings`, `audit_logs` (`situacao=OK`, `backup_rows=10`). `organizations` ficou fora do 4B: catálogo global sem coluna `environment` (a 1ª tentativa falhou com `42703` e foi revertida por inteiro; corrigida e reexecutada). **Correções em `dc1d62a` (deploy Vercel success):** `permission_aliases` saiu do filtro de ambiente do Proxy (corrige `400` no `/organizacao`) e `saveAll` reenvia em `deny` os overrides `allow` removidos, persistindo o desmarcar. **Teste negativo validado em Homologação:** `/api/organization/permissions` retornou `env=test`, `users=["users.read"]` e `admin_save_user` respondeu **403**, sem criar usuário.
- **Onda 5 (Documentos/3B, 02/12 à noite):** guards `useCan` em `/documentos` (`doc_generation.create`, `doc_templates.read`, `documents.create`), upload de modelo gated, “Gerar Documento” via `BtnAcao`; storage `read/write/delete` com `serverCan` em `test` e flags em produção; ponte `documents.* → canAccessDocuments`. **SQL Lote 2 Onda 5 aplicado em `test`:** `document_templates`, `template_variables`, `client_documents` — VERIFY `situacao=OK, policies_encontradas=12, restritivas=12, escopadas_test=12, backup_rows=9`. `tsc`/`build` exit 0. **Publicada em `main` no commit `c42d151`; deploy Vercel success (GitHub Deployment `8234767991`, Production).** Validação manual em Homologação pendente.
- **Produção ainda não mudou de runtime:** flags `canAccess*` até Lote 3. Lotes 2 escopados a `test`.
- **Próximo:** validar a Onda 5 em Homologação (modelos/documentos/storage + perfil sem `documents.read`). Checklist manual restante da 4B postergado; depois Lote 3 (switch).

## 2. Evidências dos lotes desta rodada

| Lote | Resultado verificado |
|---|---|
| Lote 0 — medição | `situacao=OK`, `pode_iniciar_backfill=true`, `membros_producao=0`. |
| Lote 1 — backfill de leitura | **Dispensado com evidência**: produção sem membros não-superadmin. |
| Lote 1A — preparação | `situacao=OK_SEM_MEMBROS_PROD`; 3 de 5 perfis de produção com 0 chaves CRUD (bug de acento no seed da FASE1). |
| Lote 1B — perfis | `situacao=OK`, `regressoes_total=0`, `teto_faltando_total=0`, `adicionadas_total=27`, `demo.tocada_pelo_lote=0`, `administrador.linhas_do_lote=0`. |
| Lote 1B-OVERRIDES | `situacao=OK`, `backup_capturado=5`, `orfaos_producao_restantes=0`, `overrides_producao_total=0`, `overrides_demo_total=272`, `funcoes_ok=3`, `prod_clients_read=false`, `demo_keys_qtd=28`. |
| Lote 1C — processos | `situacao=OK`, `adicionadas_total=1`, `outros_perfis_tocados=0`, Estagiário `total_keys=26`, `processes_update=true`, `create/delete=false`. |
| **Lote 2 4A — piloto RLS (4A)** | **Aplicado 02/12 à noite; VERIFY `situacao=OK, policies=22, backup_rows=17`.** Tabelas: leads, products, product_diseases, law_areas, diseases, indicators, indicator_tokens. |
| **Lote 2 4B — piloto RLS (4B)** | **Aplicado 02/12; VERIFY `situacao=OK, policies=10, restritivas=10, escopadas_test=10, backup_rows=10`.** Tabelas: `users`, `system_settings`, `audit_logs`. `organizations` fora (catálogo global sem `environment`). |
| **Lote 2 Onda 5 — RLS Documentos** | **Aplicado 02/12; VERIFY `situacao=OK, policies_encontradas=12, restritivas=12, escopadas_test=12, backup_rows=9`.** Tabelas: `document_templates`, `template_variables`, `client_documents`. |

Detalhes completos:
- `docs/EVIDENCIA-FASE3D-LOTE1B-OVERRIDES-20261202.md`
- `docs/EVIDENCIA-FASE3D-LOTE1C-20261202.md`
- `docs/ANALISE-FASE3D-LOTE1B-DELTA-PERFIS-20261202.md`

## 3. Matriz de produção após 1B + 1C

| Perfil | Total | Ler | Criar | Editar | Excluir |
|---|---|---|---|---|---|
| Administrador | 78 | 19 | 16 | 14 | 6 |
| Advogado | 41 | 14 | 8 | 7 | 0 |
| Estagiário | 26 | 10 | 2 | 3 | 0 |
| Secretária | 13 | 5 | 0 | 3 | 0 |
| Financeiro | 8 | 4 | 0 | 0 | 0 |

> `delete` continua **somente no Administrador** até decisão posterior.
> `1B-OVERRIDES` removeu os 5 overrides órfãos do **Heitor (user 80)** em produção (vínculo `is_active=false`). Ele segue com **28 chaves na demo**; em produção, **0**.

## 3.1 Correção de UI — aba Perfis (02/12)

- Cards exibem badge **Produção** (verde) ou **Homologação** (âmbar) em vez de `production`/`test`.
- Filtro padrão pelo **ambiente ativo** da página; toggle **“Mostrar homologação”** (ou “Mostrar produção” quando o ambiente ativo é `test`).
- Seletor do assistente rotulado por ambiente: `Estagiário · Produção (26 permissões)` / `Estagiário · Homologação (8 permissões)`.
- O perfil atual de um vínculo em edição **nunca é escondido** pelo filtro.
- Validação: `npx tsc --noEmit` exit 0; `npm run build` exit 0 (20/20 páginas).
- Arquivo: `app/organizacao/page.tsx`.

## 3.2 Segurança — vínculo de superadmin (02/12)

- **Bug:** Marcos (homologação) conseguiu revogar vínculo de superadmin em `/organizacao`.
- **Causa:** `app_org_remove_member`/RPCs irmãs checavam admin da org e “último admin”, mas não `users.is_superadmin` do alvo; rota `members/remove` sem guarda de alvo.
- **SQL aplicado/verificado:** `FORWARD-SEGURANCA-SUPERADMIN-MEMBRO-20261202.sql` + `VERIFY-...` = `situacao=OK, backup_rows=7, funcoes_encontradas=7, funcoes_com_guarda=6, access_expoe_superadmin=1`. Rollback preparado.
- **Código:** commit **`3b88040`** pushado em `main` (deploy Vercel automático). `app/api/organization/members/route.ts` (defesa em profundidade `update_role/remove`); `app/organizacao/page.tsx` (`is_superadmin` no Member, oculta Editar/Revogar para alvo superadmin quando ator não é superadmin). `tsc/build` OK.
- **Pendente:** validar deploy Vercel success; teste negativo (Marcos não revoga/edita superadmin) e positivo (superadmin gerencia normal; último admin protegido).
- **Evidência:** `docs/EVIDENCIA-SEGURANCA-SUPERADMIN-MEMBRO-20261202.md`.

## 4. O que já estava concluído antes desta rodada

- **Frente 1** — 100% (commits `79c957e`, `3cb758f`).
- **Frente 3** — 100% (FORWARD/VERIFY aplicados; `VERIFY-EXEC-SQL-GRANTS` OK; trava do ambiente demo aplicada).
- **Frente 4** — 100% (expiração de login; 6 cenários OK).
- **2.1 (Passo 8)** — `VERIFY-PASSO-8-ESTADO` `situacao=OK`.
- **2.7 Fase 3 demo** — HELPERS/BACKFILL/RLS-DEMO aplicados; `VERIFY-FASE3` `situacao=OK`.
- **F4b-2c** — fechado por configuração + JWKS + runtime de Production.
- **`getSupabaseServer(ctx)`** endurecido (`ctx`/`environment` obrigatórios; `tsc`/`build` OK).
- **E2E 9.5** — positivo/negativo OK; correções deployadas em `db7d1cb`.
- **Docs** consolidados/pushados em `main` no commit `8419a92`.

## 5. O que falta / está bloqueado

| Item | Situação |
|---|---|
| **Frente 5** (`useCan`/`BtnAcao` + `serverCan` nas rotas) | ⏳ Parcial. Onda 1, Onda 2 (Financeiro/cashflow), Onda 3A e Onda 4A OK; **Onda 4B (Administração) com código entregue e RLS aplicada em `test`**; demais módulos pendentes. |
| **Lote 2 — RLS restritiva** | ⏳ Parcial. Piloto `test` em clients/contracts/processes/installments/payments/financial_transactions/bank_accounts/financial_categories (Onda 2); **piloto 4A aplicado** (VERIFY OK 22 policies); **4B aplicado** (VERIFY OK 10 policies); demais tabelas/produção pendentes. |
| **Lote 3 — switch do servidor** | ⬜ Produção continua em flags. |
| **Lote 6 — UI restante / Lote 7 — depreciação** | ⬜ Não iniciados. |
| **2.3 onboarding** | ⛔ Depende de 2.2/3D. |
| **2.4 restore** | ⛔ Depende de medições futuras. |
| **2.5 RLS ampla (~56 tabelas)** | ⛔ Depende das fases anteriores. |
| **2.6 multi-tenant locação** | ⛔ Só após 8–12 + pen test + portais. |
| **Frente 7 (Google Drive)** | ⛔ Bloqueada por decisão/arquitetura/credenciais. |
| **Frente 8 funcional** | ⛔ SMTP/backup/restore, novo escritório e CRUD do Heitor sem teste ponta a ponta. |
| **Frente 9** | ⛔ `environment` em todas as rotas, Realtime documentado e outros FORWARDs pendentes. |
| **`/processos` em branco em Production** | ⛔ Investigação pendente. |
| **Bucket `templates`** | ⚠️ Restringe MIME (`.txt` falha, `.docx` OK); validar intenção. |
| **OAuth email Google** | ⚠️ `GOOGLE_CLIENT_ID` ausente na Vercel. |
| **17 funções `http*`** | ⚠️ Dependência externa; chamado no Supabase Support não aberto. |
| **Frente 10** | ⚠️ Destino do `mockup-inovejuris-permissoes.html` pendente (não commitar sem confirmação). |
| **Senha do pooler** | ⚠️ Antiga ainda válida; rotação pendente (`docs/RUNBOOK-ROTACAO-SENHA-POOLER-20261202.md`). |

## 6. Como retomar

1. Ler `docs/ESTADO-ATUAL-20261201.md` (topo: “Ponto de parada”), `docs/EVIDENCIA-ONDA5-DOCUMENTOS-20261202.md`, `docs/EVIDENCIA-ONDA4B-ADMINISTRACAO-20261202.md` e as evidências anteriores das Ondas 1/2.
2. Conferir `git status --short` e `git log -1 --oneline` (deve estar limpo, exceto `mockup...` e `tsconfig.tsbuildinfo`).
3. **Onda 5 já aplicada e verificada em `test`** (`situacao=OK, 12 policies, backup_rows=9`). Não reexecutar; se precisar reaplicar, rodar o `ROLLBACK` antes.
4. **Onda 5:** já publicada (`c42d151`, deploy success). Validar em Homologação (modelos/documentos/storage + perfil sem `documents.read`).
5. Checklist manual restante da 4B (postergado): positivo superadmin, perfil sem `users.read`, `settings` leitura vs escrita, restore, produção intocada.
6. Depois: validação formal das Ondas 2/3/4, Lote 3 (switch prod CRUD), Lote 6/7.
7. **Commit/push/deploy somente com pedido explícito.** Não commitar `mockup-inovejuris-permissoes.html` sem confirmação; não versionar `tsconfig.tsbuildinfo`.
8. Estado salvo em `docs/ESTADO-ATUAL-20261201.md` + `docs/CHECKPOINT-20261202.md` (02/12/2026). **Retomar de onde paramos:** Onda 5 (Documentos/3B) publicada (`c42d151`) com SQL aplicado em `test` → próximo passo: validação manual em Homologação.

## 7. Arquivos deste checkpoint

**SQL executados e verificados:**
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE1B-PERFIS-20261202.sql`
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE1B-OVERRIDES-20261202.sql`
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE1C-PROCESSOS-20261202.sql`
- `VERIFY-FASE3D-MEDICAO-20261201.sql`
- `VERIFY-FASE3D-LOTE1A-20261202.sql`
- `FORWARD/VERIFY/ROLLBACK-SEGURANCA-SUPERADMIN-MEMBRO-20261202.sql` (VERIFY `OK`)
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-TEST-20261202.sql` (VERIFY `OK, 12/12, escopadas_test=12`)
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-4A-TEST-20261202.sql` (VERIFY `OK, policies=22, backup_rows=17` — aplicado 02/12 à noite)
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-RLS-4B-ADMIN-TEST-20261202.sql` (**aplicado 02/12; VERIFY `OK, policies=10, backup_rows=10`**; `organizations` fora por ser catálogo global sem `environment`)
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-RLS-5-DOCUMENTOS-TEST-20261202.sql` (**aplicado 02/12; VERIFY `OK, policies=12, restritivas=12, escopadas_test=12, backup_rows=9`**)
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql` (VERIFY `OK, 6/6, com_user_can=6`)

**Código:**
- `app/organizacao/page.tsx` (badges de ambiente + filtro/toggle de perfis; guarda UI superadmin).
- `app/api/organization/members/route.ts` (defesa em profundidade remove/update_role para alvo superadmin).
- `lib/use-permission.ts`, `components/BtnAcao.tsx` (base Frente 5).
- Guardas UI: `app/clientes/page.tsx`, `app/clientes/[id]/page.tsx`, `app/contratos/page.tsx`, `app/processos/page.tsx`, `app/processos/[id]/page.tsx`, `components/processos/ProcessTable.tsx`, `components/processos/BentoProcessGrid.tsx`.
- `app/api/process-consultation/route.ts` (`serverCan(processes.read)`).
- **Onda 4B:** `lib/permissions.ts` (`ADMIN_WRITE_FLAG`), `lib/server-auth.ts` (`serverCan` via flags), `components/BtnAcao.tsx` (`requireSuperadmin`), `app/usuarios/page.tsx`, `components/UserTable.tsx`, `app/organizacao/page.tsx`, `app/configuracoes/page.tsx`, `components/settings/*` (General, Appearance, Goals, SecurityAccess, IntegrationsApi, DataBackup, DataImport, LogoUpload, Profiles, System), rotas `app/api/organization/{unified,members,demo-permissions}/route.ts`, `app/api/settings/{update,smtp/test}/route.ts`, `app/api/backup/generate/route.ts`, `app/api/auth/session/route.ts` (`admin_save_user`/`admin_delete_user` via `serverCan`).

**Documentos:**
- `docs/ESTADO-ATUAL-20261201.md`
- `docs/CHECKPOINT-20261202.md` (este)
- `docs/EVIDENCIA-ONDA4B-ADMINISTRACAO-20261202.md`
- `docs/ANALISE-FASE3D-LOTE1B-DELTA-PERFIS-20261202.md`
- `docs/EVIDENCIA-FASE3D-LOTE1B-OVERRIDES-20261202.md`
- `docs/EVIDENCIA-FASE3D-LOTE1C-20261202.md`
- `docs/EVIDENCIA-SEGURANCA-SUPERADMIN-MEMBRO-20261202.md`
- `docs/EVIDENCIA-ONDA1-CLIENTES-CONTRATOS-PROCESSOS-20261202.md`
- `docs/EVIDENCIA-ONDA2-FINANCEIRO-20261202.md`
- `docs/FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-FINANCEIRO-TEST-20261202.sql`
- `docs/FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-FINANCEIRO-CRUD-20261202.sql`
- `docs/FORWARD/VERIFY/ROLLBACK-CASHFLOW-CRUD-KEYS-20261202.sql`
- `docs/FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-FINANCEIRO-P6-CRUD-20261202.sql`
- `docs/FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-CASHFLOW-TEST-20261202.sql`
- `docs/FORWARD/VERIFY/ROLLBACK-FIX-FIN-TX-RECEIVABLES-20261202.sql`

## 8. Rollbacks disponíveis

| Lote | Arquivo |
|---|---|
| 1B | `ROLLBACK-FASE3D-LOTE1B-PERFIS-20261202.sql` |
| 1B-OVERRIDES | `ROLLBACK-FASE3D-LOTE1B-OVERRIDES-20261202.sql` |
| 1C | `ROLLBACK-FASE3D-LOTE1C-PROCESSOS-20261202.sql` |
| Segurança superadmin | `ROLLBACK-SEGURANCA-SUPERADMIN-MEMBRO-20261202.sql` |
| Lote 2 piloto RLS test | `ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-TEST-20261202.sql` |
| Lote 2 piloto RLS 4A (test) | `ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-4A-TEST-20261202.sql` |
| Lote 2 RLS 4B (test) | `ROLLBACK-FASE3D-LOTE2-RLS-4B-ADMIN-TEST-20261202.sql` |
| Fix D demo escrita × CRUD | `ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql` |

Todos removem/restauram **somente** o que o respectivo FORWARD alterou.

## 9. Cautelas permanentes

- Banco único; `production`/`test` são valores de `environment`.
- `organization_id` nunca aceito do cliente sem validação; `service_role` bypassa RLS.
- Policies novas `AS RESTRICTIVE`; não remover P0; `role_id` não nulo; `app_admin_save_user` não rebaixa superadmin.
- Nunca expor credenciais/secrets/tokens.
- Não incluir `mockup-inovejuris-permissoes.html` sem confirmação.
- Não versionar `tsconfig.tsbuildinfo` gerado por build.
