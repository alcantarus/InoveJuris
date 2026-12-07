# Checkpoint · 07-08/12/2026 · estado consolidado

> Documento de retomada. Substitui `docs/ESTADO-ATUAL-20261203.md` e a primeira versão
> deste checkpoint. Produção: https://inove-juris.vercel.app

## 1. Concluído nesta série

### RBAC / RLS / multi-tenant
- CRUD como única fonte de permissão; modos `flags`/`shadow`, ponte `ADMIN_WRITE_FLAG` e `canFromFlags` removidos.
- 59 ações mutáveis de UI envolvidas em `BtnAcao`; `serverCan` 100% via `user_can_for` (fail-closed).
- RLS consolidada: 144/144 tabelas com RLS (63 após a limpeza), 464 policies, **0 permissivas**; tabelas internas de backup revogadas de `anon`.
- Colunas `users.canAccess*` removidas (backup em `backup_users_canaccess_20261207`); acesso a ambiente derivado de vínculos.
- Isolamento multi-tenant testado com 2 tenants fictícios: **0 vulnerabilidades** (`docs/PENTEST-MULTITENANT-20261207.md`).

### Segurança de aplicação
- MFA (TOTP) configurável por usuário: cadastro em Segurança & Acessos, chave "MFA no login" em Organização → Pessoas, login em 2 etapas, códigos de recuperação.
- Sessões ativas reais (listar/encerrar) substituindo card decorativo.
- Modo de Manutenção aplicado no login (superadmin passa).
- Favicon e ícone da marca.
- Dependências: `npm audit` de 1 crítica/4 altas para 0 críticas/1 alta (postcss interno do Next).

### Banco de dados
- FKs reais fechadas (`legal_contracts`, `process_sync_log`, `user_permission_overrides`, `process_deadline_history`, etc.); restantes sem FK são intencionais (polimórficas/externas).
- 83 tabelas internas de backup removidas; `backup_logs` e `backup_logs_lixeira_20261205` restauradas após incidente (`docs/INCIDENTE-LIMPEZA-BACKUP-LOGS-20261207.md`).
- Relatório de integridade por etapas (`app_integrity_report`) + nova UI em Configurações.
- Validação: 49/49 scripts `VERIFY-FASE3D` OK (`docs/EVIDENCIA-FASE-E-VALIDACAO-20261207.md`).

### Testes
- Vitest + CI (GitHub Actions): 29 testes (19 unitários de `lib/`, 10 de integração de APIs críticas).

### UI / limpeza
- Família única de botões (`lib/button-styles.ts`), ~583 botões migrados.
- Removidos: página legada `/usuarios`, `/setup`, abas "Importação de Dados" e "Perfis e Permissões", cards Webhooks/API Keys/Matriz de Notificações e "Solicitação por titular".
- Login sem a chave "Manter conectado"; limite de inatividade até 60 min.

## 2. Pendências

### Dependem do usuário / serviço externo
| Item | Precisa |
|---|---|
| Pen test externo | contratação (escopo pronto) |
| Monitoramento externo (Sentry/uptime/alertas) | contas + e-mail de destino |
| Passo 11 · DR/restore | projeto Supabase vazio + custódia da chave |
| Next 16 | janela de migração com regressão |
| Autocadastro de convidados | decisão de produto |
| Rotação da senha do pooler | execução no painel Supabase + Vercel |

### Adiados por decisão
E2E Playwright · Retenção LGPD funcional · Dark mode · Metas · Severidade da auditoria · Prévia regional.

### Em observação (uso real)
Fase E: 403 inesperados, troca de organização, notificações, expiração de sessão.

## 3. Onde está a evidência
`docs/EVIDENCIA-CONSOLIDACAO-RLS-20261207.md` · `docs/EVIDENCIA-FASE-E-VALIDACAO-20261207.md` · `docs/PENTEST-MULTITENANT-20261207.md` · `docs/INCIDENTE-LIMPEZA-BACKUP-LOGS-20261207.md` · `docs/IMPLEMENTACAO-CONVITES-REAIS-20261206.md`
