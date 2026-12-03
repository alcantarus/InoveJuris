# Estado Atual do InoveJuris - 03/12/2026

> **Fonte de verdade atual.** Substitui o checkpoint operacional do `docs/ESTADO-ATUAL-20261201.md` para o estado pós-corte Lote 3 / Fase D-E. Para histórico detalhado anterior, consultar `docs/ESTADO-ATUAL-20261201.md`.

## Ponto de parada (retomar aqui)

**Checkpoint 03/12/2026 — Lote 3 CRUD em produção + Fase D RLS avançada + Fase E encerrada documentalmente.**

- **Produção:** `PERMISSIONS_MODE=crud` (deploy `dpl_6QcitLbKmjy3Mahmqu4RmzLnQMP8`). Rollback operacional: `PERMISSIONS_MODE=flags` + redeploy.
- **Main:** `b9dc5cc` (pushado). Último deploy READY: `dpl_91idiYLatDRhPtX52HdjMWGFg1Fa` (https://inove-juris.vercel.app).
- **Fase D RLS prod:** ondas 1,2,3,3A,4A,4B,5,6A-6F,6G (notifications redesenhada por claims+grant), 6H (auth sensível), lock-down backups/artifacts, `organizations` (desenho próprio) aplicadas com VERIFY reportado OK pelo usuário. Evidência: `docs/EVIDENCIA-FASE3D-LOTE3-FASE-D-E-ENCERRAMENTO-20261203.md`.
- **Código 03/12:** `GET /api/check-birthdays` idempotente; fix sanitização de key em `app/api/storage/upload/route.ts` (commitado/deployado). `mockup-inovejuris-permissoes.html` permanece fora de commit.

## Painel Resumo

| Frente | Status | Observação |
|---|---|---|
| 1. Cadastro/Edição Empresa | ✅ Concluída | Sem alteração 03/12. |
| 2. Multi-tenant / Fase 3D | ⚠️ Parcial avançado | Lote 3 CRUD em prod; RLS prod por ondas até 6H+lockdown+organizations; faltam observação Fase E, consolidação final e Passos 10/11/13. |
| 3. Segurança/SQL | ✅ Concluída (base) | Novas ondas RLS 03/12 aplicadas/verificadas. |
| 4. Login/Expiração | ✅ Concluída | Smoke 6H reportado OK. |
| 5. UI/UX Permissões | ⚠️ Parcial | CRUD aplicado em vários módulos; falta cobertura/UX fina e Lote 6 completo. |
| 6. Multitenancy consolidada | ⚠️ Parcial avançado | Forte base RLS/org/env; falta fechamento produto/pen test. |
| 7. Backup destinos múltiplos | ⏳ Pendente | Adiado por decisão anterior. |
| 8. Testes funcionais | ⚠️ Parcial | Smokes reportados OK nas ondas; falta janela formal de observação pós-corte. |
| 9. Pendências operacionais | ⚠️ Pendente | Atualizar evidências/monitoramento; rotacionar segredos quando aplicável. |
| 10. Decisões pendentes | ⏳ Pendente | Passo 13 locação, backup multi-destino/OAuth, depreciação flags. |

## Fase 3D / Lote 3 — Estado

| Item | Status | Evidência |
|---|---|---|
| Medição/alinhamento/aperto delete prod | ✅ | `docs/EVIDENCIA-FASE3D-LOTE3-CORTE-PROD-20261203.md` |
| Corte `PERMISSIONS_MODE=crud` | ✅ | deploy `dpl_6QcitLbKmjy3Mahmqu4RmzLnQMP8`, smoke ok |
| Fase D RLS prod ondas 1-6F | ✅ | VERIFYs reportados pelo usuário (ver evidência Fase D/E) |
| 6G notifications + onboarding | ✅ mitigado | v2 por `claims.sub`; grant EXECUTE; onboarding ok |
| 6H auth sensível | ✅ | VERIFY 12/12, smoke ok |
| Lock-down backups/artifacts | ✅ | VERIFY 5 tabelas/20 policies |
| Organizations desenho próprio | ✅ | VERIFY OK 4 policies; smoke não reportado com falha |
| Fase E observação | ⏳ | Janela de observação pendente |
| Depreciação flags (COMMENT ON, sem DROP) | ⏳ | Preparar SQL; não executar sem aprovação |

## Próximas ações recomendadas

1. **Observação Fase E (produção):** monitorar 403 inesperados, login/sessão, notificações, onboarding, portal indicador, switcher de org. Se incidente, rollback pontual por onda ou `PERMISSIONS_MODE=flags`.
2. **Evidência formal:** confirmar smoke final organizations/switcher e registrar; anexar resultados de observação.
3. **Depreciação controlada:** preparar FORWARD/VERIFY/ROLLBACK só com `COMMENT ON`/documentação de legado (sem `DROP`).
4. **Multi-tenant produto:** Passo 10 onboarding org, Passo 11 restore banco novo, Passo 13 locação após pen test.
5. **Backlog:** rotina backup multi-destino + OAuth Google quando retomada; UX CRUD fina (Frente 5/Lote 6).

## Regras operacionais

- Agente não executa SQL; usuário executa no SQL Editor.
- Não marcar concluído sem VERIFY, smoke ou deploy evidenciado.
- Commit/push/deploy somente com pedido explícito; novo pedido para cada novo commit/deploy.
- Não commitar `mockup-inovejuris-permissoes.html` nem `tsconfig.tsbuildinfo`.