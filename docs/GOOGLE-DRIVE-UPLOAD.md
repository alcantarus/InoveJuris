# Upload automático de backups para o Google Drive

> Implementado em 03/12/2026. Complementa
> [`CONFIG-GOOGLE-DRIVE-OAUTH-2026.md`](./CONFIG-GOOGLE-DRIVE-OAUTH-2026.md)
> (como criar o client OAuth) e [`LOCAL-AGENT-BACKUP.md`](./LOCAL-AGENT-BACKUP.md)
> (dump completo fora da Vercel).

## O que faz

Depois de conectar o Google Drive em **Configurações → Gestão de Dados & Backup
→ Destinos**, todo backup gerado com o destino `google_drive` ativo é enviado
para a pasta:

```
InoveJuris/Backups
```

O arquivo continua sendo baixado normalmente pelo navegador. O envio ao Drive
é adicional.

## Onde o upload acontece

| Origem | Arquivo | Formato |
|---|---|---|
| Botão **Gerar backup completo** | `app/api/backup/generate/route.ts` | `.dump` se houver `pg_dump`; senão `.zip` |
| Cron / agendador | `app/api/backup/run-scheduled/route.ts` | idem |
| Agente local (recomendado para DR) | `local-agent.js` | `.dump` real (`-Fc`) ou `.sql` |

O helper compartilhado fica em `lib/google-drive.ts` (rotas Next.js) e a
implementação equivalente em CommonJS fica dentro de `local-agent.js`.

## Fluxo

1. Lê `backup_google_drive` em `system_settings` (refresh/access token).
2. Renova o `access_token` se estiver a menos de 60s de expirar.
3. Garante a árvore de pastas `InoveJuris/Backups`.
4. Sobe o arquivo:
   - **até 5 MB**: `uploadType=multipart`;
   - **acima de 5 MB**: `uploadType=resumable` (uma sessão, `PUT` único).
5. Remove backups antigos da pasta conforme `backup_config.retentionDays`.
6. Registra o resultado em `backup_status`, `backup_logs` e `audit_logs`.

## Escopo e segurança

- Escopo OAuth: `https://www.googleapis.com/auth/drive.file`.
- O app só enxerga arquivos/pastas que ele mesmo criou.
- Tokens ficam em `system_settings` (service role). Não há criptografia em
  repouso além da proteção do banco; se necessário, rotacione/reconecte.
- Nenhum segredo é exibido na UI.

## Retenção

A limpeza usa `backup_config.retentionDays` (padrão **30 dias**).

- Só apaga arquivos com prefixo `backup-` dentro da pasta configurada.
- A exclusão é **permanente** (não vai para a lixeira).
- Para desativar, configure `retentionDays` como `0` no `backup_config`.
- O campo `drive_deleted_old` em `backup_status` mostra quantos foram removidos.

## Variáveis de ambiente

```env
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_BACKUP_REDIRECT_URI=https://inove-juris.vercel.app/api/backup/google/callback
# Opcional (padrão: InoveJuris/Backups)
# GOOGLE_DRIVE_BACKUP_FOLDER=InoveJuris/Backups
```

O `local-agent.js` também precisa de:

```env
NEXT_PUBLIC_SUPABASE_URL_PROD=...
SUPABASE_SERVICE_ROLE_KEY=...
DB_URL_POOLER=...
BACKUP_FORMAT=custom
```

## Como saber se funcionou

### Na UI

- Toast: **“Backup gerado e enviado ao Google Drive.”**
- Histórico: coluna **Drive** com link **Abrir**.
- Destinos: link **Abrir último backup no Drive** e, em caso de falha, a
  mensagem do erro.

### Na API

`POST /api/backup/generate` devolve os headers:

```
x-backup-drive: uploaded | skipped | failed
x-backup-drive-link: <url codificada>
```

`GET /api/backup/run-scheduled` devolve `drive: { uploaded, file_id, link, error }`.

### No banco

`system_settings` → `backup_status`:

```json
{
  "drive_uploaded": true,
  "drive_file_id": "...",
  "drive_link": "https://drive.google.com/file/d/.../view",
  "drive_error": null,
  "drive_deleted_old": 0
}
```

## Limitações importantes

1. **A Vercel não tem `pg_dump`.** O upload feito lá será do ZIP/JSON. Para o
   dump completo, use `local-agent.js` em um computador/VPS.
2. **Limite de corpo da função serverless** (~4,5 MB, conforme o plano). Dumps
   grandes podem falhar antes do upload. O agente local não tem esse limite.
3. **Timeout** da função (300s na configuração, sujeito ao plano).
4. **Cota do Drive**: 15 GB gratuitos compartilhados com Gmail/Photos. A
   retenção evita acúmulo.
5. **O download espera o upload.** A resposta HTTP só é liberada depois do
   envio ao Drive; em arquivos grandes isso aumenta o tempo de espera. Se
   virar problema, o próximo passo é separar o upload em uma fila/worker.
5. **Refresh token revogado** (`invalid_grant`) exige reconectar pela UI. O
   código marca `revoked: true` e mostra o erro no status.
6. **Client OAuth sem uso por 6 meses** é excluído pelo Google. Faça backups
   periódicos para manter o client ativo.

## Erros comuns

| Sintoma | Causa provável | Correção |
|---|---|---|
| `drive=skipped` | destino não ativo ou Drive não conectado | Ativar destino e conectar |
| `Google Drive nao conectado` | sem linha `backup_google_drive` no escopo | Reconectar em Destinos |
| `Token ... revogado/expirado` | `invalid_grant` | Reconectar |
| `GOOGLE_CLIENT_ID/... nao configurados` | env ausente no host | Configurar e redeploy/reiniciar |
| `Falha ao criar pasta` | escopo/permissão | Reconectar aceitando o escopo `drive.file` |
| `HTTP 403` no upload | Drive API desabilitada | Ativar em `console.cloud.google.com/apis/library/drive.googleapis.com` |

## Teste rápido

1. Conecte o Drive em **Destinos**.
2. Gere um backup pequeno com o destino Google Drive ativo.
3. Confira a pasta `InoveJuris/Backups` e o histórico.
4. Para testar o agente local:

```powershell
cd C:\InoveTecnologia\InoveJuris
$env:BACKUP_FORMAT='custom'
node local-agent.js
```

O agente roda o `pg_dump` no horário agendado e envia o `.dump` ao Drive.

## Arquivos relacionados

- `lib/google-drive.ts` — helper das rotas Next.js
- `app/api/backup/generate/route.ts` — backup manual
- `app/api/backup/run-scheduled/route.ts` — cron
- `local-agent.js` — dump real + upload
- `components/settings/BackupCenterTab.tsx` — UI
- `docs/CONFIG-GOOGLE-DRIVE-OAUTH-2026.md` — criação do client OAuth
