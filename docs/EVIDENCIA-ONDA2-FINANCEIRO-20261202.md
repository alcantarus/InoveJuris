# Evidência — Onda 2 Financeiro (02/12/2026)

## Escopo
Onda 2 Fase 3D/Frente 5: Contas a Receber (`receivables`) e Fluxo de Caixa (`cashflow`) em homologação/test primeiro.

## Código (deployado)
| Commit | Descrição | Deploy Vercel |
|---|---|---|
| `791b1a0` | `feat(onda2): guards UI financeiro e piloto RLS test installments/payments` | ✅ success |
| `0fd4c17` | `fix(cashflow): chaves CRUD granulares, guards UI e RLS test` | ✅ success |
| `b25ba5c` | `fix(contas-a-receber): guarda BtnAcao no botao Novo Titulo` | ✅ success |

## Etapas
| Etapa | Status | Evidência |
|---|---|---|
| 1. Mapa | ✅ | contas-a-receber + fluxo-caixa/movimentacoes/contas/categorias; sem rotas API dedicadas de mutação |
| 2. Base UI permissão | ✅ | Reuso `useCan/BtnAcao` |
| 3. Guardas UI | ✅ | `contas-a-receber/page.tsx` (`receivables.update/create`, `contracts.update`), fluxo-caixa com `cashflow.create/update/delete` |
| 4. serverCan rotas | N/A | Mutações majoritariamente client-side Supabase/RPC; RLS é barreira |
| 5. RLS piloto test | ✅ | SQLs aplicados/verificados pelo usuário |
| 6. Validação | ✅ parcial | Heitor bloqueado em escrita cashflow; recebimento OK após hotfix; validação negativa/positiva completa ainda recomendada |

## SQL aplicado pelo usuário (Supabase SQL Editor)
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-FINANCEIRO-TEST-20261202.sql` — VERIFY `OK (6/6, restritivas=6, escopadas_test=6, backup_rows=12)`.
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-FINANCEIRO-CRUD-20261202.sql` — VERIFY `OK (6/6, restritivas=6, com_user_can=6, backup_rows=6)`.
- `FORWARD/VERIFY/ROLLBACK-CASHFLOW-CRUD-KEYS-20261202.sql` — VERIFY `OK (perms=3, aliases_p6=3)`.
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-FIX-DEMO-ESCRITA-FINANCEIRO-P6-CRUD-20261202.sql` — VERIFY `OK (3/3, restritivas=3, backup_rows=3)`.
- `FORWARD/VERIFY/ROLLBACK-FASE3D-LOTE2-PILOTO-RLS-CASHFLOW-TEST-20261202.sql` — VERIFY `OK (12/12, restritivas=12, escopadas_test=12, backup_rows=11)`.
- `FORWARD/VERIFY/ROLLBACK-FIX-FIN-TX-RECEIVABLES-20261202.sql` — VERIFY `OK (2 policies com receivables.create/update)`. Hotfix: recebimento (receivables) pode inserir `financial_transactions`.

## Achados importantes
- **Catálogo cashflow incompleto:** só existia `cashflow.read`; criadas `cashflow.create/update/delete`. Usuários precisam receber essas chaves para escrever.
- **Dependência Contas a Receber × Contratos:** sem `contracts.read`, a tela não monta títulos; opção de desacoplamento mapeada para futuro.
- **Botão “Novo Título”:** guardado por `receivables.create`, mas sem fluxo implementado; decisão pendente: título avulso ou remover.

## Riscos / pendências
- Lote 2 financeiro parcial: `financial_transactions/bank_accounts/financial_categories` cobertos; outras tabelas financeiras fora.
- `installments/payments` DELETE sem `receivables.delete` no catálogo.
- Produção ainda em flags até Lote 3.