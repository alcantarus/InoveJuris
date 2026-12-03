# Evidência — Encerramento Fase D/E Lote 3 (Produção)

**Data:** 03/12/2026  
**Status:** Fase D (RLS produção) executada até ondas concluídas com VERIFY; Fase E preparada/encerrada documentalmente. **Nenhum SQL foi executado pelo agente.** Commit/push/deploy só com pedido explícito.

## 1. Contexto

- Corte Lote 3 CRUD em produção: `PERMISSIONS_MODE=crud`, deploy `dpl_6QcitLbKmjy3Mahmqu4RmzLnQMP8` READY. Evidência anterior: `docs/EVIDENCIA-FASE3D-LOTE3-CORTE-PROD-20261203.md`.
- Rollback operacional: `PERMISSIONS_MODE=flags` + redeploy.
- Regra: banco único; `production` e `test` são valores de `environment`.

## 2. Fase D — RLS restritiva produção (ondas aplicadas)

| Onda / Item | Escopo | VERIFY (usuário) | Smoke / Observação |
|---|---|---:|---|
| 1 | contracts, clients, processes, leads | `12/12` | ok |
| 2 | financeiro (installments/payments/receivables) | `6/6` | ok |
| 3 | cashflow (financial_transactions/bank_accounts/financial_categories) | `12/12` | ok |
| 3A | process_deadlines, publications | `7/7` | ok |
| 4A | leads/products/diseases/indicators/indicator_tokens (+ajustes prod) | `23/23` | ok |
| 4B | users, system_settings, audit_logs | `10/10` | ok |
| 5 | document_templates, template_variables, client_documents | `12/12` | ok |
| 6A | operacional | `16/16` | ok |
| 6B | clientes/relacionados | `12/12` | ok |
| 6C | fin-hist | `8/8` | ok |
| 6D | operacional complementar | `16/16` | ok |
| 6E | complementar | `12/12` | ok |
| 6F | complementar | `6/6` | ok |
| 6G v1 | notifications, client_onboarding_tokens | `8/8` | onboarding ok; notifications 403 por mapeamento identidade/cast |
| 6G unblock | remove RESTRICTIVE notifications | aplicado | desbloqueio emergencial |
| 6G v2 | notifications redesign por `claims.sub`/`is_superadmin` | `4/4` policies presentes (VERIFY textual marcou INVESTIGAR; inspeção confirmou) | 403 `permission denied for function _rls_claims` |
| Hotfix grant claims | GRANT EXECUTE `_rls_claims` e helpers RLS para anon/authenticated | `5/5` anon/auth exec true | notificações sem 403; ausência de notificação aniversário era falta de geração, não RLS |
| 6H | login_attempts, trusted_devices, user_sessions | `12/12`, backup 3 | smoke reportado OK pelo usuário |
| Lock-down backups | `_backfill_*` (ausentes), 5 tabelas backup/* existentes | `5 tabelas, 20 policies` | deny-all RESTRICTIVE; service_role bypassa RLS |
| Organizations | desenho próprio (sem `environment`) | `OK, 4 policies, anon_select/auth_select true, backup 1` | VERIFY OK; usuário prosseguiu para commit/push/deploy sem reportar falha de smoke |

## 3. Hotfixes / correções relevantes

- `indicators` SELECT portal: `id = (select public._rls_portal_indicator_id())`.
- `contracts`/`commission_payments` P0 portal indicador restaurado para `indicator_id = (select public._rls_portal_indicator_id())`.
- `client_onboarding_tokens` e `commission_payments` mantêm bypass por token onde aplicável.
- `notifications` 6G v2: sem `_rls_user_id()`/`user_can()`, usa `claims->>'sub'` e `is_superadmin`; grants EXECUTE aplicados.
- `organizations`: `GRANT SELECT` para `anon,authenticated` restaurado (preflight JWT); SELECT por superadmin/org da claim/is_demo; escrita direta restrita a superadmin (RPCs service_role continuam).

## 4. Incidentes tratados

| Incidente | Causa | Mitigação | Estado |
|---|---|---|---|
| 403 notifications após 6G | identidade/cast e função sem grant | rollback unblock, v2 por claims, grant EXECUTE | Mitigado; monitorar |
| Notificação aniversário Adriano ausente | fluxo de criação inexistente | rota `GET /api/check-birthdays` idempotente criada e deployada | Resolvido no código/deploy |

## 5. Código/deploy 03/12

- Commit `acf1aab`: `feat: check-birthdays, fix upload sanitization e docs RLS Lote 3 prod` (pushado). Deploy `dpl_7bjDWyeeYyVP3FXcUcghyjAPCnzY` READY.
- Commit `b9dc5cc`: `docs: RLS prod onda 6H, lockdown backups e organizations` (pushado). Deploy `dpl_91idiYLatDRhPtX52HdjMWGFg1Fa` READY.
- Não commitado: `mockup-inovejuris-permissoes.html` (proibido).

## 6. Fase E — observação e encerramento

### Concluído (documental/código)
- [x] Evidência de corte CRUD e Fase D atualizada.
- [x] FORWARD/VERIFY/ROLLBACK das ondas/hotfixes versionados em `docs/`.
- [x] Inventário de backups/artifacts com lock-down aplicado.

### Pendente (operacional/decisão)
- [ ] Observação pós-crud em produção (janela definida pelo time; monitorar 403 inesperados, login/sessão, notificações, onboarding, portal indicador).
- [ ] Confirmar smoke final de `organizations`/switcher em produção (VERIFY já OK).
- [ ] Atualizar `docs/ESTADO-ATUAL-*.md` como fonte de verdade consolidada (este encerramento cria `docs/ESTADO-ATUAL-20261203.md`).
- [ ] Depreciação formal de flags legado: `COMMENT ON` em colunas/funções/artefatos de flags, **sem DROP**. Preparar SQL específico antes de executar.
- [ ] Revisar necessidade de recriar RESTRICTIVE de `notifications` caso política futura exija isolamento mais estrito por `users.id` interno (hoje por `claims.sub`).
- [ ] Passo 10/11/13 multi-tenant produto (onboarding org, restore banco novo, locação/pen test).

## 7. Riscos residuais

- `membros_producao=0` limitou validação de perfis não-admin em produção no shadow.
- `notifications` depende do `sub` do JWT bater com `notifications.user_id`; validar em usuários antigos/importados.
- `organizations` agora esconde outras orgs de produção de usuários não-superadmin; fluxos que dependiam de listar todas as orgs devem usar RPC service_role.
- Tabelas backup/artifact com deny-all: acesso só por `service_role`/SQL interno.

## 8. Rollback

- Operacional CRUD: `PERMISSIONS_MODE=flags` + redeploy.
- RLS por onda: usar `docs/ROLLBACK-FASE3D-LOTE3-PROD-RLS-ONDA*.sql`, `...LOCKDOWN-BACKUPS...`, `...ORGANIZATIONS...`, hotfixes específicos.
- Código: reverter commit/deploy conforme necessário (pedido explícito).