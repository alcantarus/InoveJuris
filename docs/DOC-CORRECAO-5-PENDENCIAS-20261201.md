# Correção das cinco pendências de tenant/segurança — 01/12/2026

**Status:** código preparado e compilando. Os dois `FORWARD` foram aplicados
pelo usuário no SQL Editor em 01/12/2026 (18:41 e 18:43 UTC) e os `VERIFY`
retornaram `situacao = OK`.
**Regra:** um único banco; `production`/`test` são valores de `environment`.
**Nada foi commitado ou publicado.** Os SQLs não foram executados pelo agente.

---

## 1. `system_settings` / RLS / erro `42501`

### Problema
O `SettingsProvider` lia `system_settings` direto do navegador com a chave
`anon`. Com `anon_select=false` e policies de sessão, a leitura podia falhar
com `42501` (permission denied) e, pior, quando funcionava entregava o valor
cru de `smtp_config` (senha) e `email_oauth_*` (tokens).

### Correção
- **Nova rota `GET /api/settings`** (`app/api/settings/route.ts`):
  - valida o ambiente pelo cookie `app_env`;
  - lê `system_settings` no servidor com `service_role`;
  - usa allowlist de chaves que o cliente realmente consome;
  - **nunca devolve `email_oauth_*`**;
  - mascara `smtp_config`: remove `password`/`pass` e devolve
    `has_password: true|false`.
- **`SettingsProvider`** passou a consumir `/api/settings` com
  `cache: 'no-store'` e `credentials: 'same-origin'`; não há mais leitura
  direta da tabela no cliente.
- **`/api/db/status`** também passou a ler com `service_role`, pois a tabela
  deixou de ser legível pelo navegador.
- **`POST /api/settings/update`** grava com `service_role`, valida a sessão no
  servidor, define `environment`/`updated_by` a partir da sessão e rejeita
  chaves reservadas (`backup_status`, prefixo `email_oauth_`).

### SQL
- `docs/FORWARD-SYSTEM-SETTINGS-SECRETS-20261201.sql`
  - revoga `SELECT` de `PUBLIC`, `anon` e `authenticated`;
  - mantém `SELECT/INSERT/UPDATE/DELETE` para `service_role`;
  - liga RLS como segunda barreira;
  - `notify pgrst, 'reload schema'`.
- `docs/VERIFY-SYSTEM-SETTINGS-SECRETS-20261201.sql`
  - confere grants, RLS, contagem por ambiente e presença de segredo
    (apenas booleanos, sem valores).
- `docs/ROLLBACK-SYSTEM-SETTINGS-SECRETS-20261201.sql`
  - reabre `SELECT` para `anon`/`authenticated` (**use só em emergência**,
    pois volta a expor o segredo).

**Aplicado em 01/12/2026 às 18:41 UTC.** Retorno do `FORWARD`:
`anon_select=false`, `authenticated_select=false`,
`service_role_select=true`, `rls_ligada=true`, `situacao=OK`.

### Efeito esperado
O navegador deixa de ter qualquer caminho de leitura para senha SMTP e tokens
OAuth. A aplicação continua funcionando porque toda leitura/gravação de
configuração passa por rotas de servidor.

### Scripts de setup não reabrem a tabela
Os scripts SQL embutidos em `components/settings/SystemTab.tsx` e
`app/setup/page.tsx` criavam, para toda tabela pública,
`CREATE POLICY "Allow all access ..." USING (true)`, inclusive em
`system_settings`. Numa instalação nova isso anularia o endurecimento.
Agora os dois scripts:

- pulam `system_settings` no laço de policies permissivas;
- removem as policies antigas `"Everyone can read settings"` e
  `"Authenticated users can update settings"` (SystemTab);
- fazem `REVOKE SELECT ... FROM PUBLIC/anon/authenticated` e
  `GRANT SELECT, INSERT, UPDATE, DELETE ... TO service_role` na própria
  criação da tabela;
- não verificam a existência de `system_settings` pelo navegador:
  `SystemTab` usa `/api/db/status` (service role) e a tela de setup
  removeu a tabela da checagem feita com a chave anon.

---

## 2. Segredo em `smtp_config`

### Problema
A senha SMTP era enviada ao navegador no carregamento das configurações e
podia ser reenviada pelo cliente. O teste de SMTP também aceitava a senha do
corpo e a devolvia em mensagens de erro.

### Correção
- **`lib/smtp-config.ts`** centraliza a leitura no servidor
  (`loadSmtpConfig`), aceita o formato novo (`password`) e o legado (`pass`) e
  cria o transporter (`createSmtpTransport`).
- **TLS seguro por padrão**: `rejectUnauthorized` só é desligado com
  `SMTP_ALLOW_INSECURE_TLS=true`, reservado a servidor interno com certificado
  autoassinado.
- **`/api/settings/smtp/test`**: usa a senha salva no servidor quando o campo
  vem vazio; não devolve a senha na resposta.
- **`/api/settings/update`**:
  - `sanitizeSmtp` só aceita campos conhecidos;
  - senha em branco **preserva a senha já salva**;
  - `has_password` e `pass` nunca viram coluna.
- **UI**:
  - `IntegrationsApiTab` inicia o campo de senha vazio, mostra o aviso
    “senha salva” e envia branco para manter;
  - `SettingsProvider` recarrega o estado mascarado após salvar SMTP;
  - `DataBackupTab` não hidrata mais `password` no estado local.

### Efeito esperado
O segredo só existe no servidor e no banco. O navegador recebe, no máximo,
`has_password`.

---

## 3. `backup_logs` / `backup_status`

### Problema
- `backup_logs` não tinha `environment`, `organization_id` nem
  `actor_user_id`; o log era global.
- `user_id` é `uuid`, mas o usuário da sessão é numérico (`bigint`), então o
  vínculo ficava nulo ou incompatível.
- `backup_status` e o log podiam falhar sem separar ambiente/organização.

### Correção de código
- **`lib/backup-tables.ts`** virou fonte única:
  - `BACKUP_DATA_TABLES` (dados de domínio);
  - `BACKUP_EXPORT_ONLY_TABLES` (`users`, só exportação);
  - `RESTORE_ALLOWED_TABLES` / `RESTORE_ORDER`;
  - `TABLES_WITHOUT_ENVIRONMENT` (`contract_diseases`, `task_history`).
- **`/api/backup/generate`**:
  - lê a lista fixa (sem `information_schema` em tempo de execução);
  - filtra `environment` e `organization_id` em todas as tabelas, inclusive
    `users`;
  - grava `_manifest.json` com ambiente, organização, contagem e avisos;
  - não aceita mais credencial SMTP do navegador: lê do servidor;
  - grava `backup_logs` com `environment`, `organization_id`,
    `actor_user_id` e mantém fallback para as colunas antigas enquanto o SQL
    não for aplicado;
  - grava `backup_status` em `system_settings` com ambiente/organização.
- **`/api/backup/restore`**:
  - valida `_manifest.json`;
  - rejeita ZIP de outro ambiente/organização;
  - rejeita linhas cruzadas antes de qualquer `upsert`;
  - mantém allowlist e bloqueia identidade/permissões/configuração/auditoria;
  - registra auditoria com hash SHA-256 do arquivo.

### SQL
- `docs/FORWARD-BACKUP-LOGS-TENANT-20261201.sql`
  - adiciona `environment` (backfill por `file_name`), `organization_id`
    (FK `organizations`) e `actor_user_id` (FK `users`, `bigint`);
  - cria índice `(environment, organization_id, created_at desc)`;
  - liga RLS e revoga acesso de `anon`/`authenticated`/`PUBLIC`;
  - mantém `service_role`.
- `docs/VERIFY-BACKUP-LOGS-TENANT-20261201.sql`
  - confere colunas, constraints, índice, RLS, grants e contagens por
    ambiente/organização.
- `docs/ROLLBACK-BACKUP-LOGS-TENANT-20261201.sql`
  - remove as colunas/índice/constraints e restaura `SELECT/INSERT` para
    `authenticated` (par da policy p12).

**Aplicado em 01/12/2026 às 18:43 UTC.** Retorno do `FORWARD`:
`colunas_novas=3`, `constraints_novas=3`, `indice_criado=1`,
`linhas_sem_ambiente=0`, `situacao=OK`. `VERIFY` de grants:
`anon_select=false`, `authenticated_select=false`,
`authenticated_insert=false`, `service_role_select=true`,
`service_role_insert=true`, `rls_ligada=true`, `situacao=OK`.

### Observação
O código já funciona antes do SQL: se as colunas novas não existirem, o insert
cai para o formato legado e registra aviso. Depois do SQL, passa a gravar
tenant/ambiente/autor de verdade.

---

## 4. Backup multi-destino / Google Drive

### O que foi corrigido agora
- O backup manual gera um ZIP único, com manifesto, isolado por
  `environment`/`organization_id`.
- O envio por e-mail é opcional e usa a configuração SMTP **do servidor**.
- O restore é bloqueado entre ambientes/organizações.
- `backup_logs`/`backup_status` passam a ter tenant/ambiente.

### O que continua pendente
- **Multi-destino** (Google Drive, S3, etc.) exige decisão de arquitetura,
  credenciais e um local de armazenamento fora do banco. Não foi implementado
  nesta etapa para não introduzir segredo novo sem definição.
- **OAuth Google** só deve ser usado para Google Drive, conforme decisão
  registrada. Outlook está descartado.
- Enquanto isso, os destinos disponíveis são: download do ZIP pelo navegador
  e envio por e-mail (quando `sendEmail=true` e SMTP configurado).

---

## 5. Endpoints e scripts `exec_sql`

### Diagnóstico
- `/api/fix-db` e `/api/diagnose-db` **não existem** em `app/`.
- Os grants de `exec_sql` já foram revogados de `anon`/`authenticated`/`public`
  pelo F3; a função pode continuar existindo para `service_role`.
- Restavam scripts legados na raiz que criavam/chamavam `exec_sql` e uma
  chave `anon` hardcoded.

### Correção
- Movidos para `docs/legacy/` com `git mv` (histórico preservado):
  - `fix_rpc_script.js`, `fix_rpc_script-1.js`
  - `query_function.js`, `query_function-1.js`
  - `run_sql.js`, `run_sql-1.js`
  - `supabase_migrations.sql`, `supabase_migrations-1.sql`
- `docs/legacy/README.md` atualizado com o aviso e a lista.
- Verificação de grants: `docs/VERIFY-EXEC-SQL-GRANTS-20261127.sql`.

### Resultado do `VERIFY-EXEC-SQL-GRANTS` (01/12/2026)
- `exec_sql` presente: 1 (esperado 1) — `OK`.
- `exec anon = 0`, `exec authenticated = 0`, `exec public = 0` — `OK`.
- `exec service_role = 1` — `INFO` (uso exclusivo do servidor).
- Nenhum endpoint em `app/` expõe `exec_sql`.

### Resolvido em 01/12/2026 (R2)
`local-agent.js` foi migrado para `SUPABASE_SERVICE_ROLE_KEY` (sem fallback
para a chave anon), passou a ler todas as regras de `backup_schedules` e a
gravar `backup_status` no mesmo `environment`/`organization_id` da regra
(`onConflict: 'key,environment,organization_id'`). A duplicata
`local-agent-1.js` foi movida para `docs/legacy/`. Ver
`docs/LOCAL-AGENT-BACKUP.md`. O que ainda falta é a decisão de médio prazo:
substituir o agendador local por backup multi-destino no servidor
(pendência E5).

---

## Ordem de execução do SQL (usuário, no SQL Editor)

1. ~~`docs/FORWARD-SYSTEM-SETTINGS-SECRETS-20261201.sql`~~ — aplicado 01/12 18:41 UTC
2. ~~`docs/VERIFY-SYSTEM-SETTINGS-SECRETS-20261201.sql`~~ — OK
3. ~~`docs/FORWARD-BACKUP-LOGS-TENANT-20261201.sql`~~ — aplicado 01/12 18:43 UTC
4. ~~`docs/VERIFY-BACKUP-LOGS-TENANT-20261201.sql`~~ — OK (grants/RLS)
5. ~~`docs/VERIFY-EXEC-SQL-GRANTS-20261127.sql`~~ — OK em 01/12/2026:
   `anon/authenticated/public = 0`, `service_role = 1` (INFO).

Rollbacks, apenas em caso de problema:

- `docs/ROLLBACK-SYSTEM-SETTINGS-SECRETS-20261201.sql`
- `docs/ROLLBACK-BACKUP-LOGS-TENANT-20261201.sql`

**Nenhum desses scripts foi executado pelo agente.** A execução e a conferência
foram feitas pelo usuário no SQL Editor.

---

## Validação de código

Executado em 01/12/2026:

- `npx tsc --noEmit` — sem erros.
- `npx eslint` nos arquivos alterados — sem avisos.

## Arquivos alterados/criados

**Código**
- `app/api/settings/route.ts` (novo)
- `app/api/settings/update/route.ts`
- `app/api/settings/smtp/test/route.ts`
- `app/api/backup/generate/route.ts`
- `app/api/backup/restore/route.ts`
- `app/api/db/status/route.ts`
- `components/providers/SettingsProvider.tsx`
- `components/settings/IntegrationsApiTab.tsx`
- `components/settings/DataBackupTab.tsx`
- `components/settings/SystemTab.tsx` (setup SQL sem policy permissiva em `system_settings`)
- `app/setup/page.tsx` (idem + checagem de integridade sem leitura anon)
- `lib/backup-tables.ts` (novo)
- `lib/smtp-config.ts` (novo)

**SQL/documentação**
- `docs/FORWARD-SYSTEM-SETTINGS-SECRETS-20261201.sql`
- `docs/VERIFY-SYSTEM-SETTINGS-SECRETS-20261201.sql`
- `docs/ROLLBACK-SYSTEM-SETTINGS-SECRETS-20261201.sql`
- `docs/FORWARD-BACKUP-LOGS-TENANT-20261201.sql`
- `docs/VERIFY-BACKUP-LOGS-TENANT-20261201.sql`
- `docs/ROLLBACK-BACKUP-LOGS-TENANT-20261201.sql`
- `docs/legacy/README.md`
- este documento

## Próximos passos

1. Usuário executa os FORWARDs e os VERIFYs na ordem acima.
2. Testar: abrir configurações, salvar SMTP sem senha (preserva), testar SMTP,
   gerar backup e conferir o manifesto/`backup_logs`/`backup_status`.
3. Decidir arquitetura de multi-destino/Google Drive antes de implementar.
4. ~~Avaliar aposentadoria do `local-agent*.js`.~~ Resolvido: `local-agent.js`
   migrado para service role; duplicata em `docs/legacy/`.
5. Commit/push somente com pedido explícito.
