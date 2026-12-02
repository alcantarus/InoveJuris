# Evidência — Onda 1 Clientes/Contratos/Processos (02/12/2026)

## Escopo

Onda 1 da Fase 3D/Frente 5: fechar CRUD com 5 camadas nos módulos **Clientes, Contratos e Processos** em homologação/test primeiro.

## Código (deployado)

| Commit | Descrição | Deploy Vercel |
|---|---|---|
| `bb34335` | `feat(onda1): useCan/BtnAcao e Lote 2 piloto RLS test para clientes/contratos/processos` | ✅ success |
| `00c5297` | `fix(clientes): tratar update sem linhas afetadas como falha` | ✅ success |

## Etapas

| Etapa | Status | Evidência |
|---|---|---|
| 1. Mapa | ✅ | Inventário de ações/rotas/tabelas dos 3 módulos |
| 2. Base UI permissão | ✅ | `lib/use-permission.ts` (`useCan`, `useCanAny`), `components/BtnAcao.tsx` (fail-closed, disable/hide) |
| 3. Guardas UI | ✅ | `clientes/page.tsx`, `clientes/[id]/page.tsx`, `contratos/page.tsx`, `processos/page.tsx`, `processos/[id]/page.tsx`, `components/processos/ProcessTable.tsx`, `components/processos/BentoProcessGrid.tsx` |
| 4. serverCan rotas | ✅ | `app/api/process-consultation/route.ts` exige `serverCan(ctx,'processes.read')`; rotas process-sync/timeline/refresh-publications já guardadas |
| 5. RLS piloto test | ✅ | FORWARD/VERIFY/ROLLBACK aplicados pelo usuário |
| 6. Validação E2E | ✅ | Positivo/negativo/fix validados (abaixo) |

## SQL aplicado pelo usuário (Supabase SQL Editor)

### Lote 2 piloto RLS (test)
- `docs/FORWARD-FASE3D-LOTE2-PILOTO-RLS-TEST-20261202.sql`
- `docs/VERIFY-FASE3D-LOTE2-PILOTO-RLS-TEST-20261202.sql`
- `docs/ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-TEST-20261202.sql`
- VERIFY: `{"situacao":"OK","policies_encontradas":12,"restritivas":12,"escopadas_test":12,"backup_rows":18}`
- Escopo: `AS RESTRICTIVE`, 12 policies em `clients/contracts/processes` × select/insert/update/delete; passa quando `coalesce(environment,'production') <> 'test'` (produção não afetada). Preserva escapes de token público/portal onde aplicável.

### Fix D demo escrita × CRUD novo
- `docs/FORWARD-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql`
- `docs/VERIFY-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql`
- `docs/ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-CRUD-20261202.sql`
- VERIFY: `{"situacao":"OK","policies_encontradas":6,"restritivas":6,"com_user_can":6,"backup_rows":6}`
- Motivo: `D demo escrita clientes update` (RESTRICTIVE, legado `p5`) bloqueava Heitor mesmo com `clients.update` no CRUD novo. Fix: `_rls_demo_allowed('p5') OR user_can('<modulo>.<acao>')` em clients/contracts insert/update/delete.

## Validação Etapa 6 (reportada pelo usuário)

| Teste | Usuário | Resultado |
|---|---|---|
| Positivo | `alcantarus@gmail.com` (admin/superadmin) | OK — criou cliente Yonnayra e editou |
| Bug encontrado | `heitor@gmail.com` (não-superadmin, test/demo) | Editar cliente salvava silenciosamente sem persistir; após `00c5297`, mensagem explícita; diagnóstico confirmou bloqueio por `D demo escrita ... p5` |
| Fix + reteste | `heitor@gmail.com` | OK — após FORWARD fix, edição de `Anderson José da Silva` → `Anderson José Alcântara da Silva` persistiu |
| Negativo homologação | `heitor@gmail.com` | OK — permissão removida em `/organizacao`, relogin, bloqueio confirmado (UI/RLS) conforme reportado |

## Riscos / pendências

- **Frente 5 parcial:** demais módulos ainda sem `useCan/BtnAcao/serverCan` completo.
- **Lote 2 parcial:** apenas `clients/contracts/processes` em `test`; outras 35+ tabelas e produção dependem de ampliação/switch Lote 3.
- **D demo leitura (p2):** ainda usa chave legada; não bloqueou no teste, mas pode exigir alinhamento no mesmo padrão.
- **Segurança superadmin 3.2:** testes negativo/positivo pós-deploy ainda pendentes (item separado).
- **Produção:** continua em flags até Lote 3.