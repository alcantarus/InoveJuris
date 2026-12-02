# Checkpoint — 02/12/2026 (Fase 3D / Ondas 1–4A)

> **Objetivo deste arquivo:** permitir retomar exatamente de onde paramos.
> **Fonte de verdade:** `docs/ESTADO-ATUAL-20261201.md` (seção “Ponto de parada”).

## 1. Onde paramos

- **Fase 3D até Lote 1C:** 0, 1A, 1B, 1B-OVERRIDES, 1C executados e verificados em 02/12.
- **Onda 1 (Clientes/Contratos/Processos):** concluída e validada. Evidência: `docs/EVIDENCIA-ONDA1-CLIENTES-CONTRATOS-PROCESSOS-20261202.md`.
- **Onda 2 (Financeiro):** código deployado (`791b1a0`,`0fd4c17`,`b25ba5c`); SQLs aplicados (L2 financeiro, fix demo p5/p6, cashflow keys, L2 cashflow, fix p6 fin_tx, hotfix fin_tx insert para receivables). Validação parcial: Heitor bloqueado em escrita cashflow; recebimento OK após hotfix. Evidência: `docs/EVIDENCIA-ONDA2-FINANCEIRO-20261202.md`.
- **Onda 3 (03A/03B parcial, entregue 02/12):** 3A concluída (guards Prazos/Calendário/Publicações + modais; Lote 2 3A test OK `6/6, backup_rows=5`; deploy `3bc57df`). 3B (Documentos) adiado.
- **Onda 4A (Módulos menores, entregue 02/12 à noite):** guards UI completos (leads, produtos, doencas, indicadores, relatorios + `/doencas→products.read`) e **Lote 2 4A aplicado em `test` com VERIFY `OK, policies=22, backup_rows=17`** (leads/products/product_diseases/law_areas/diseases/indicators/indicator_tokens; FORWARD corrigido de `WITH CHECK` em DELETE e reexecutado).
- **Produção ainda não mudou de runtime:** flags `canAccess*` até Lote 3. Lote 2 piloto RLS escopado a `test`.
- **Parar para o almoço (02/12/2026) — ponto salvo nesta documentação.**
- **Próximo:** **Onda 4B — Administração** (usuarios/configuracoes/auditoria/organizacao), depois validação formal das Ondas 2/3/4, depois Lote 3 (switch).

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

## 2. Evidências dos lotes desta rodada

| Lote | Resultado verificado |
|---|---|
| Lote 0 — medição | `situacao=OK`, `pode_iniciar_backfill=true`, `membros_producao=0`. |
| Lote 1 — backfill de leitura | **Dispensado com evidência**: produção sem membros não-superadmin. |
| Lote 1A — preparação | `situacao=OK_SEM_MEMBROS_PROD`; 3 de 5 perfis de produção com 0 chaves CRUD (bug de acento no seed da FASE1). |
| Lote 1B — perfis | `situacao=OK`, `regressoes_total=0`, `teto_faltando_total=0`, `adicionadas_total=27`, `demo.tocada_pelo_lote=0`, `administrador.linhas_do_lote=0`. |
| Lote 1B-OVERRIDES | `situacao=OK`, `backup_capturado=5`, `orfaos_producao_restantes=0`, `overrides_producao_total=0`, `overrides_demo_total=272`, `funcoes_ok=3`, `prod_clients_read=false`, `demo_keys_qtd=28`. |
| Lote 1C — processos | `situacao=OK`, `adicionadas_total=1`, `outros_perfis_tocados=0`, Estagiário `total_keys=26`, `processes_update=true`, `create/delete=false`. |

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
| **Frente 5** (`useCan`/`BtnAcao` + `serverCan` nas rotas) | ⏳ Parcial. Onda 1 e Onda 2 (Financeiro/cashflow) OK; **Onda 3 parcial (3A OK) e Onda 4A OK (02/12 à noite)**; demais módulos/Administração pendentes. |
| **Lote 2 — RLS restritiva** | ⏳ Parcial. Piloto `test` em clients/contracts/processes/installments/payments/financial_transactions/bank_accounts/financial_categories (Onda 2); **piloto 4A aplicado em leads/products/diseases/indicators** (Onda 4A, VERIFY OK 22 policies); demais tabelas/produção pendentes. |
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

1. Ler `docs/ESTADO-ATUAL-20261201.md` (topo: “Ponto de parada”), `docs/EVIDENCIA-ONDA1-CLIENTES-CONTRATOS-PROCESSOS-20261202.md` e `docs/EVIDENCIA-ONDA2-FINANCEIRO-20261202.md`.
2. Conferir `git status --short` e `git log -1 --oneline` (deve estar limpo, exceto `mockup...`).
3. Iniciar **Onda 3**: Agenda/Prazos/Publicações ou Documentos, mesmo padrão (mapa → `useCan/BtnAcao` → `serverCan` → L2 test → validação).
4. Depois: **Onda 4B — Administração** (usuarios/configuracoes/auditoria/organizacao), depois mais ondas, Lote 3 (switch prod CRUD), Lote 6/7.
5. **Commit/push/deploy somente com pedido explícito.** Não commitar `mockup-inovejuris-permissoes.html` sem confirmação; não versionar `tsconfig.tsbuildinfo`.
6. Estado salvo em `docs/ESTADO-ATUAL-20261201.md` + `docs/CHECKPOINT-20261202.md` (02/12/2026 à noite). **Retomar de onde paramos:** Onda 4A concluída → próximo passo sugerido: **Onda 4B (Administração)**.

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
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql` (VERIFY `OK, 6/6, com_user_can=6`)

**Código:**
- `app/organizacao/page.tsx` (badges de ambiente + filtro/toggle de perfis; guarda UI superadmin).
- `app/api/organization/members/route.ts` (defesa em profundidade remove/update_role para alvo superadmin).
- `lib/use-permission.ts`, `components/BtnAcao.tsx` (base Frente 5).
- Guardas UI: `app/clientes/page.tsx`, `app/clientes/[id]/page.tsx`, `app/contratos/page.tsx`, `app/processos/page.tsx`, `app/processos/[id]/page.tsx`, `components/processos/ProcessTable.tsx`, `components/processos/BentoProcessGrid.tsx`.
- `app/api/process-consultation/route.ts` (`serverCan(processes.read)`).

**Documentos:**
- `docs/ESTADO-ATUAL-20261201.md`
- `docs/CHECKPOINT-20261202.md` (este)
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
| Fix D demo escrita × CRUD | `ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql` |

Todos removem/restauram **somente** o que o respectivo FORWARD alterou.

## 9. Cautelas permanentes

- Banco único; `production`/`test` são valores de `environment`.
- `organization_id` nunca aceito do cliente sem validação; `service_role` bypassa RLS.
- Policies novas `AS RESTRICTIVE`; não remover P0; `role_id` não nulo; `app_admin_save_user` não rebaixa superadmin.
- Nunca expor credenciais/secrets/tokens.
- Não incluir `mockup-inovejuris-permissoes.html` sem confirmação.
- Não versionar `tsconfig.tsbuildinfo` gerado por build.
