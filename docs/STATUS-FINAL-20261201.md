# STATUS DO SISTEMA InoveJuris — 01/12/2026

## 📁 Arquivos Modificados / Criados (Git)

| Status | Caminho | Descrição |
|---|---|---|
| **Modified** | `docs/PENDENCIAS-MULTITENANT-20261130.md` | Documentação de pendências multitenant (já existia). |
| **New** | `docs/DOC-MENSAGEM-LOGIN-EXPIRACAO-ACESSO-20261201.md` | Documento detalhado sobre mensagem de login expirado (causa raiz, soluções, verificação). |
| **New** | `docs/FORWARD-LOGIN-EXPIRED-MESSAGE-20261201.sql` | Script `FORWARD` que recria `public.app_authenticate` com ordem senha→expiração, `error`/`code` corretos e `login_attempts`. |
| **New** | `docs/VERIFY-LOGIN-EXPIRED-MESSAGE-20261201.sql` | Script de verificação somente leitura; confere flags `senha_antes_de_expiracao`, `msg_expirada`, `code_account_expired`, etc. |
| **New** | `docs/ROLLBACK-LOGIN-EXPIRED-MESSAGE-20261201.sql` | Script de rollback que restaura a definição original de `app_authenticate`. |
| **Edited** | `app/api/auth/session/route.ts` | Função `fail(error, status, code?)` + chamada `fail(data?.error || ..., 401, typeof data?.code === 'string' ? data.code : undefined)`. |
| **Edited** | `lib/auth.tsx` | - `AuthResponse` agora tem `code?: string`.<br>- `AuthRequestError` class com `code` e `status`.<br>- `postAuth` lança `AuthRequestError` com `code` quando houver.<br>- `validateCredentials` devolve `code` tanto no sucesso quanto no erro. |
| **Edited** | `app/login/page.tsx` | Mensagem de erro agora verifica `result.code === 'account_expired'` ⇒ exibe **"Usuário com data de acesso expirada."**. |
| **New** | `mockup-inovejuris-permissoes.html` | Mockup de permissões (já existia). |
| **New** | `docs/DOC-CORRECAO-PERMISSOES-CRUD-SISTEMA.md` | Documento sobre correções de permissões CRUD (já existia). |
| **New** | `docs/DOC-CORRECAO-5-PENDENCIAS-20261201.md` | Documento das cinco pendências de tenant/segurança (configurações, SMTP, backup, logs, `exec_sql`). |
| **New** | `docs/FORWARD-SYSTEM-SETTINGS-SECRETS-20261201.sql` + `VERIFY` + `ROLLBACK` | Fecha `SELECT` de `system_settings` para `anon`/`authenticated` e mantém `service_role`. |
| **New** | `docs/FORWARD-BACKUP-LOGS-TENANT-20261201.sql` + `VERIFY` + `ROLLBACK` | Adiciona `environment`/`organization_id`/`actor_user_id` em `backup_logs`, índice e lockdown. |
| **New** | `lib/backup-tables.ts`, `lib/smtp-config.ts` | Fonte única de tabelas de backup e leitura server-side da SMTP. |
| **New** | `app/api/settings/route.ts` | GET de configurações com allowlist e máscara de segredo. |
| **Edited** | `app/api/settings/update/route.ts`, `app/api/settings/smtp/test/route.ts` | Gravação/teste SMTP no servidor, preservando a senha salva. |
| **Edited** | `app/api/backup/generate/route.ts`, `app/api/backup/restore/route.ts` | Backup isolado por ambiente/organização, manifesto e restore com validação cruzada. |
| **Edited** | `app/api/db/status/route.ts` | Leitura de status com `service_role`. |
| **Edited** | `components/providers/SettingsProvider.tsx`, `components/settings/IntegrationsApiTab.tsx`, `components/settings/DataBackupTab.tsx` | Consumo de `/api/settings` e UI sem hidratar senha. |
| **Moved** | `fix_rpc_script*.js`, `query_function*.js`, `run_sql*.js`, `supabase_migrations*.sql` | Movidos para `docs/legacy/` com `git mv`. |

## ✅ O Que Foi Concluído Nesta Sessão

### Frontend (deploy pronto)
1. **Propagação do `code`** do `app_authenticate` até a tela de login.
   - `app/api/auth/session/route.ts` agora inclui `code` na resposta JSON.
   - `lib/auth.tsx` agora preserva `code` em `AuthResponse`, `AuthRequestError` e `validateCredentials`.
   - `app/login/page.tsx` exibe mensagem própria quando `result.code === 'account_expired'`.
2. **Mensagem de expiração de acesso** — tela mostra **"Usuário com data de acesso expirada."** quando a conta está expirada + senha correta; senha errada continua com `"E-mail ou senha inválidos."` (não revela expirada).
3. **Commit + push + deploy** — `7c4eb60` no Git, produção no Vercel (`https://inove-juris.vercel.app`), status **READY**.

### Banco de Dados (script pronto, não executado por agente)
4. **`FORWARD-LOGIN-EXPIRED-MESSAGE`** — script completo que:
   - Reordena validação: **senha primeiro**, depois `expiration_date`.
   - Retorna `error='Usuário com data de acesso expirada.'` + `code='account_expired'`.
   - Grava `login_attempts reason='Conta expirada'`.
   - Mantém `rate_limited`, `invalid_credentials`, etc.
5. **`VERIFY-LOGIN-EXPIRED-MESSAGE`** — todos os checks retornaram `true`:
   - `senha_antes_de_expiracao = true`
   - `msg_expirada = true`
   - `code_account_expired = true`
   - `login_attempts_conta_expirada = true`
   - `mantém_invalid_credentials = true`
   - `mantém_rate_limited = true`
   - `mantém_genérico = true`
6. **`ROLLBACK-LOGIN-EXPIRED-MESSAGE`** — script de restauração caso necessário.
7. **Pré-requisito**: O usuário deverá executar o `FORWARD` no SQL Editor do Supabase (agente não executa SQL). Depois, rodar o `VERIFY` para confirmar.

### Documentação
8. **`DOC-MENSAGEM-LOGIN-EXPIRACAO-ACESSO-20261201.md`** — causa raiz, 5 soluções comparadas, recomendação (Solução 2: SQL + frontend), verificação passo a passo.
9. **`STATUS-FINAL-20261201.md`** — este arquivo de resumo geral.

### Correção das 5 pendências de tenant/segurança
10. **`system_settings`/`42501`** — leitura via `GET /api/settings` com
    `service_role`, allowlist de chaves e máscara de segredo. `FORWARD` aplicado
    em 01/12/2026 às 18:41 UTC: `anon`/`authenticated` sem `SELECT`,
    `service_role` com `SELECT`, RLS ligada (`situacao=OK`).
11. **Segredo SMTP** — o navegador recebe apenas `has_password`; senha em
    branco preserva a salva; teste e envio usam o segredo do servidor; TLS
    seguro por padrão.
12. **`backup_logs`/`backup_status`** — geração com lista fixa, filtro de
    `environment`/`organization_id`, manifesto e log com fallback para as
    colunas antigas. `FORWARD` aplicado em 01/12/2026 às 18:43 UTC:
    `colunas_novas=3`, `constraints_novas=3`, `indice_criado=1`,
    `linhas_sem_ambiente=0`; `VERIFY` de grants/RLS `OK`.
13. **Backup multi-destino/Google Drive** — ZIP + e-mail pelo servidor
    prontos; multi-destino e Drive continuam pendentes de arquitetura e
    credenciais. Outlook descartado.
14. **`exec_sql`** — nenhum endpoint em `app/`; scripts legados movidos para
    `docs/legacy/`. `VERIFY-EXEC-SQL-GRANTS-20261127.sql` executado em 01/12:
    `anon`, `authenticated` e `public` com 0 execuções; `service_role` = 1
    (informativo).
15. **Validação** — `npx tsc --noEmit` sem erros e ESLint sem avisos nos
    arquivos alterados. Os dois `FORWARD` de segurança foram aplicados pelo
    usuário e conferidos; nada commitado/publicado.

### Confirmação do `kid` ECC (R3, pré-requisito do F4b-2c)
16. **Vercel** — `SUPABASE_JWT_KID` e `SUPABASE_JWT_PRIVATE_JWK` têm uma única
    entrada cada, com alvo `production,preview,development` (tipo `sensitive`,
    sem override por ambiente); `SUPABASE_JWT_SECRET` tem 0 entradas. **JWKS**
    publica apenas `6c2af4e9-bacc-45af-8527-138df3cd8169` (ES256/P-256);
    Production já emitiu header `kid=6c2af4e9…`. Preview/Development herdam a
    mesma entrada. Detalhes em `docs/PLANO-EXECUCAO-ECC-20261128.md`.

### Recálculo de ambiente após revogação (R6) — executado e verificado
17. **`FORWARD-RECALC-AMBIENTE-REVOGACAO-20261201.sql`** aplicado em 01/12/2026 e
    verificado (`VERIFY-RECALC-AMBIENTE-20261201.sql` → `OK`):
    - Trigger `trg_recalc_environment` ativo em `public.user_organizations`;
    - Função `public._recalc_user_environment(bigint)` criada;
    - Tabela `public.backup_recalc_ambiente_20261201` com linhas;
    - Heitor: `canAccessProdEnv = false` + apenas vínculo demo ativo
      (`vinculos_producao=0`, `vinculos_demo=1`).
    - Interação confirmada com `trg_enforce_demo_environment` (FORWARD-TRAVA-AMBIENTE-DEMO-2026121.sql, aplicado): os dois triggers coexistem sem conflito (tabelas distintas).


## 📋 Plano de Padronização UI/UX + Permissões (Esboço)

Fases resumidas (não executadas ainda, para retomada futura):

| Fase | Atividade | Dependência |
|------|-----------|-------------|
| **Fase 0 – Inventário** | Listar todas as páginas/botões que verificam permissão (`role_key`, `canX`, verificações manuais). | Git status atual. |
| **Fase 1 – Recursos/Ações** | Definir lista de `resource` (`users`, `clients`, `contracts`, etc.) e `action` (`create`, `edit`, `delete`, `view`). Garantir existência nas tabelas `permissions`/`role_permissions`. | Banco dado como single; `production`/`test` só são `environment`. |
| **Fase 2 – Hook `useCan`** | Criar `lib/permissions.ts` com `useCan(resource, action)` que lê `user.roles[].permissions`. | Frontend. |
| **Fase 3 – Componente `BtnAcao`** | Criar `components/BtnAcao.tsx` que recebe `resource`/`action` e aplica `disabled` + `aria-disabled` + tooltip. | Fase 2. |
| **Fase 4 – Substituir botões manuais** | Substituir botões de editar/excluir em `/organizacao`, `/usuarios`, `/clients`, `/contracts` pelo `<BtnAcao>`. | Fase 3. |
| **Fase 5 – Menus laterais** | Garantir que `Sidebar.tsx` use política consistente (já usa `show: user?.canAccessUsers`); remover itens “fantasma”. | Fase 2. |
| **Fase 6 – Testes E2E** | Cypress specs que simulam login como cada `role_key` e verificam botões habilitados/desabilitados. | Fase 4. |
| **Fase 7 – Deploy** | Commit/push/deploy do frontend. | Fase 6. |
| **Fase 8 – Documentação** | Atualizar `docs/` com novo padrão de permissões UI/UX. | Fase 7. |

## ⏳ Próximos Passos (Quando o Usuário Retomar)

1. **Aplicar o `FORWARD` de login** no SQL Editor do Supabase (usuário executa).
2. **Rodar o `VERIFY` de login** para confirmar que a função no banco reflete os `true` vistos acima.
3. ~~**Aplicar os FORWARDs de segurança**~~ — aplicados em 01/12/2026
   (18:41 e 18:43 UTC) e verificados:
   - `FORWARD-SYSTEM-SETTINGS-SECRETS-20261201.sql` → `OK`;
   - `FORWARD-BACKUP-LOGS-TENANT-20261201.sql` → `OK`;
   - falta apenas `VERIFY-EXEC-SQL-GRANTS-20261127.sql` (somente leitura).
4. **Testar cenários de login** (senha certa/errada, expirada passada, null, futura, current_date).
5. **Testar configurações/backup**: salvar SMTP sem senha, testar SMTP, gerar
   backup e conferir `_manifest.json`, `backup_logs` e `backup_status`.
6. **Retomar o plano UI/UX**:
   - Fase 0: inventário de permissões em todas as páginas.
   - Fase 1: definir `resource`/`action` no banco.
   - Fase 2: criar `useCan` e `BtnAcao`.
   - Fases subsequentes conforme cronograma.
7. **Multitenant roadmap 8‑13** — decidir próximo passo (provavelmente passos de UI de seletor de ambiente/tenant).
8. **CRUD permissions** — retomar Fase 3D quando as duas anterioridades acima estiverem concluídas.
9. **Decidir** arquitetura de multi-destino/Google Drive (pendência E5).
   ~~Destino do `local-agent*.js`~~ — resolvido em 01/12/2026 (R2):
   `local-agent.js` migrado para service role; duplicata em `docs/legacy/`.

## 🛠 Como Retomar

- O usuário tem os scripts `FORWARD/VERIFY/ROLLBACK` prontos em `docs/`.
- O frontend já está deployado com a propagação de `code` e mensagem de expiração.
- Para avançar o plano UI/UX, basta executar as fases descritas, começando pelo inventário (Fase 0).
- Novos commits/push/deploy só ocorrerão após pedido explícito (regra do agente: sem commit/push/deploy sem pedido do usuário).

---
*Documento gerado automaticamente em 01/12/2026. Para atualizações futuras, criar nova versão com data ou acrescentar ao final.*