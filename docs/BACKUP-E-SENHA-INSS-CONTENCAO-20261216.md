# Contenção Fase 0 — senha do Meu INSS e backup sem segredos (16/12/2026)

Branch: `homologacao/documentos-parceiros`. Origem: diagnóstico completo
(itens P1 `clients.inssPassword` em listagem e P2 backup exportando `users`
inteira). Nada foi apagado do banco e nenhum SQL foi executado nesta frente.

## 1. Senha do Meu INSS nunca chega ao navegador

Antes: `app/documentos/page.tsx` e `app/clientes-v2/page.tsx` faziam
`clients.select('*')`, então `inssPassword` (texto puro legado) ia na resposta
de rede para qualquer usuário com acesso à tela, contornando o Cofre por área.
`stripSensitiveFields` existia e não era chamada.

Agora, em camadas:

1. **Guarda central no Proxy** (`lib/supabase.ts` + `lib/parceiros/privacy.ts`):
   todo `select` do navegador é reescrito **antes de sair** — `select('*')` ou
   `select()` em `clients`/`users` vira lista explícita de colunas seguras
   (`CLIENT_COLUMNS_SEM_SENHA_INSS` / `USER_COLUMNS_SEM_SEGREDOS`), pedido
   explícito de `inssPassword`/`password`/`mfa_secret`/`auth_id` é removido, e
   join embutido `clients(*)`/`users(*)` (inclusive alias e `!inner`) é
   sanitizado recursivamente. Vale também para as tabelas sem escopo automático
   do Proxy (ex.: `users`). Escrita do navegador em `clients`
   (insert/update/upsert) nunca carrega `inssPassword`.
   Como a reescrita é anterior à consulta, o segredo não vem nem na resposta
   de rede — não é remoção cosmética depois do download.
2. **Correções pontuais**: ficha `app/clientes/[id]` com colunas explícitas;
   `lib/clients.ts` sanitiza colunas pedidas pelo chamador e aplica
   `stripSensitiveFields` em toda pessoa listada; interface do
   `ClientStatsWidget` sem o campo.
3. **`clientes-v2` aposentada**: era órfã (sem link, fora de menu/permissões)
   com CRUD duplicado que editava a senha INSS fora do Cofre. A rota continua
   existindo como redirecionamento para `/clientes` (Parceiros), sem quebrar
   favorito/link antigo.

O único caminho de leitura da senha continua sendo o **Cofre auditado**
(`lib/cofre`, server-side: permissão por área + confirmação + auditoria antes
de devolver; migração do legado e limpeza auditada). O valor legado em
`clients.inssPassword` **não foi apagado** nesta frente — ele some pelo fluxo
de migração/limpeza do Cofre, cliente a cliente, com conferência.

Fora do alcance desta frente (outras frentes/pendências): consultas
server-side de Documentos (`lib/documents/service.ts` lê a linha inteira do
cliente/responsável com service_role para montar variáveis; as chaves de
segredo já são bloqueadas em `lib/documents/bindings.ts`, mas a leitura pode
ser estreitada para colunas explícitas) e a RLS legada sem `organization_id`.

## 2. Backup (ZIP) sem usuários inteiros nem segredos

Antes: `lib/backup-tables.ts` exportava `users` inteira — hash de senha
(`password`) e `mfa_secret` em claro — e `clients` com a senha do Meu INSS.
Além disso, `POST /api/backup/generate` com `format: 'dump'` rodava `pg_dump`
do banco inteiro, **sem filtro de `environment`/`organization_id`**, para
download/e-mail/Google Drive.

Agora (`lib/backup-tables.ts`, rotas `generate`/`restore`):

- `users` exporta só a allowlist `BACKUP_USER_SAFE_COLUMNS` (identidade
  legível; sem hash, sem MFA, sem `auth_id`) e continua **fora do restore**.
- `clients` exporta com colunas explícitas sem `inssPassword`.
- Segunda barreira `sanitizeBackupRows`: qualquer coluna com cara de segredo
  (`password`/`secret`/`*_hash`/`*_token`) sai de qualquer tabela, na
  exportação **e no restore** — ZIP antigo restaurado não reintroduz segredo
  nem sobrescreve o legado já limpo pelo Cofre. O manifesto do ZIP (versão 4)
  registra `removed_sensitive_columns` por tabela.
- `format: 'dump'` nesta rota foi **desativado**: devolve o ZIP sanitizado com
  aviso legível. Dump completo continua existindo só como backup **cifrado**
  do agente local/cofre (`.dump.enc`), que é o fluxo de recuperação total.
- Restore segue bloqueando identidade/permissões/configuração/auditoria, agora
  também com motivo explícito para `organizations`, `user_organizations`,
  `member_invites` e `user_mfa_recovery_codes` (a allowlist já os barrava).

### O que este backup NÃO reconstrói

Aviso idêntico na tela (aba Restaurar do BackupCenter), no manifesto do ZIP e
na resposta do restore (`BACKUP_NOT_RESTORED_NOTICE`):

> Este backup guarda os dados do escritório (clientes, contratos, processos,
> financeiro etc.), sem senhas, sem segredo de MFA e sem a senha do Meu INSS.
> Ele NÃO reconstrói organizações nem acessos: restaurar o ZIP não recria
> usuários, permissões ou convites — isso é refeito à parte, pela tela de
> Organização/Acessos. Para recuperação completa do banco, use o backup
> cifrado do agente local.

Fora do ZIP, de propósito: organizações e vínculos, usuários/senhas/MFA,
papéis/permissões/convites, segredos do Cofre, `system_settings` (SMTP/tokens
OAuth), tokens de link público, auditoria e sessões.

### Atenção: backups antigos

ZIPs gerados **antes** desta contenção contêm hash de senha, segredo MFA e
senha do Meu INSS em texto puro. Eles devem ser apagados/expirados onde
estiverem (Drive, e-mail, pen drive) — a correção de código não limpa arquivo
já gerado. Se algum ZIP antigo tiver circulado fora do controle do escritório,
tratar como vazamento: trocar senhas e recadastrar MFA dos usuários afetados.

## Testes

- `tests/parceiros/privacy-select.test.ts` — reescrita de select
  (clients/users/join/alias/hint), escrita sem `inssPassword`, minimização.
- `tests/backup/backup-tables.test.ts` — allowlist de `users`, `clients` sem
  senha INSS, padrão de segredo, restore sem acesso, aviso de não-reconstrução.
