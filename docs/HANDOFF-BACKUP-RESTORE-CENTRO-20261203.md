# HANDOFF — Centro de Backup & Restore (InoveJuris) — 03/12/2026

> **Status:** implementação base entregue em código, build OK, **não validada em produção com infra completa**. Documento criado para retomar o desenvolvimento em casa.

## 1. Objetivo pedido

Implementar rotina de backup/restore “ipsis litteris” conforme mockup:
1. Dump único, completo, testado/integridade, arquivo único tipo `backup-03-12-2026-16-42-completo.dump`.
2. Backup em mídia local (PC/notebook/tablet/celular/pendrive escolhido pelo usuário) e em outra mídia/nuvem.
3. Nuvem: Google Drive (verificar viabilidade conta gratuita 15 GB), Hotmail/OneDrive ou outra.
4. Tela muito intuitiva e fácil.
5. Agendamento transparente, sem intervenção do usuário.

Mockup criado (não commitado): `mockup-backup-restore-inovejuris.html` na raiz do workspace.

## 2. O que foi implementado

### UI
- `components/settings/BackupCenterTab.tsx` — novo Centro de Backup & Restore.
  - Abas: Visão geral, Agendamento, Destinos, Histórico, Restore.
  - 1 clique para gerar backup, progresso, status, retenção, regras de agendamento, destinos, histórico, restore guiado.
  - Lê URL params `backup_oauth=success|error` para toast após callback Google.
- `app/configuracoes/page.tsx` — aba “Gestão de Dados & Backup” agora usa `BackupCenterTab`.
- `components/ui/Card.tsx` — passou a aceitar `className?: string`.

### APIs / Backend
- `app/api/backup/generate/route.ts` (atualizado)
  - `POST` body: `{ sendEmail?, format?: 'dump'|'zip', verifyIntegrity?, destinations? }`.
  - Nome: `backup-DD-MM-AAAA-HH-mm-completo.dump|zip` (fuso America/Sao_Paulo).
  - Se `format=dump`: tenta `pg_dump -Fc -f <tmp> <dbUrl>`.
    - DB URL: `DATABASE_URL || SUPABASE_DB_URL || DIRECT_URL || POSTGRES_URL`.
    - Procura `pg_dump` no PATH; no Windows tenta caminhos comuns PostgreSQL 15-18.
  - Fallback: ZIP JSON legado (tabelas de `lib/backup-tables.ts`) com `_manifest.json`.
  - SHA-256 calculado para o buffer final; headers `x-backup-sha256`, `x-backup-format`.
  - Registra `audit_logs`, `backup_logs`, `system_settings.backup_status`.
  - `maxDuration = 300`.
- `app/api/backup/history/route.ts` (novo)
  - `GET` lista `backup_logs` (até 50), filtrado por environment/organization quando possível.
  - Permissão: `backup.create` ou `backup.restore`.
- `app/api/backup/google/auth-url/route.ts` (novo)
  - Inicia OAuth Google Drive. Escopo: `https://www.googleapis.com/auth/drive.file email profile`.
  - Requer `settings.update`. Usa cookies `oauth_backup_state` e `oauth_backup_ctx`.
  - `GOOGLE_BACKUP_REDIRECT_URI` ou fallback `${origin}/api/backup/google/callback`.
- `app/api/backup/google/callback/route.ts` (novo)
  - Troca code por tokens, busca email, salva `system_settings.backup_google_drive` (refresh/access token, expiry, email).
  - Atualiza `system_settings.backup_config` com `googleDriveConnected`, `googleDriveEmail`, adiciona destino `google_drive`.
  - Redireciona para `/configuracoes?tab=data&backup_oauth=...`.
- `app/api/backup/run-scheduled/route.ts` (novo)
  - `GET` para cron/worker. Se `CRON_SECRET` definido, exige `Authorization: Bearer <CRON_SECRET>`.
  - Gera backup (tenta dump, fallback zip), grava `backup_logs` e `backup_status` com `scheduled: true`.
  - **Não** retorna arquivo para download; retorna JSON resumo.
- `vercel.json` (novo)
  - Cron diário: `0 5 * * *` (05:00 UTC ≈ 02:00 BRT) para `/api/backup/run-scheduled`.

### Já existentes (não reescritos, ainda usados)
- `app/api/backup/restore/route.ts` — restore do ZIP JSON legado; allowlist/bloqueios/auditoria. **Não faz pg_restore de .dump**.
- `lib/backup-tables.ts` — fonte de verdade das tabelas ZIP legado.
- `components/settings/DataBackupTab.tsx` — antigo, ainda existe mas não é mais usado pela tela de configurações.

## 3. Mapeamento dos 5 requisitos

| Requisito | Status | Detalhe |
|---|---:|---|
| 1. Dump único completo + integridade | Parcial/Infra | Código pronto para pg_dump `-Fc` + SHA-256 + nome padrão. Precisa `DATABASE_URL` e `pg_dump` no runner. Fallback ZIP funciona. |
| 2. Local + outra mídia | Parcial | Download local/pendrive pelo navegador OK. Google Drive: OAuth/conexão OK; **falta upload automático** do arquivo gerado. |
| 3. Google Drive gratuito 15 GB | Viável | OAuth com escopo `drive.file` funciona com conta Google gratuita. Precisa app OAuth configurado no Google Cloud. |
| 4. Tela intuitiva | OK | BackupCenterTab implementada conforme mockup. |
| 5. Agendamento transparente | Parcial/Infra | UI + config + endpoint cron + vercel.json. Precisa `CRON_SECRET` e ambiente capaz de executar pg_dump/dump grande; Vercel serverless pode limitar. |

## 4. Gaps / próximos passos (retomar em casa)

### P0 — fechar para MVP usável em produção
1. **Upload automático Google Drive**
   - Após gerar backup (manual e agendado), se `backup_google_drive` conectado e destino inclui `google_drive`, enviar arquivo para pasta `InoveJuris/Backups`.
   - Usar refresh token para obter access token; criar pasta se não existir; upload `multipart` ou resumable (arquivos grandes).
   - Gravar no histórico/manifesto: `drive_file_id`, `drive_web_view_link`, status por destino.
   - Tratar expiração/revogação de token.
2. **Retenção automática**
   - Apagar backups antigos locais/nuvem conforme `retentionDays`.
   - Cuidado: no modelo atual, “local” é download do usuário; retenção automática aplica-se a destinos gerenciados (Drive, storage servidor).
3. **Validação pg_dump real**
   - Configurar `DATABASE_URL`/`DIRECT_URL` seguro (Supabase direct connection).
   - Garantir `pg_dump` disponível onde o job roda.
   - Testar restore real com `pg_restore --list` e restore em ambiente de homologação.

### P1 — robustez
4. **Restore .dump**
   - Hoje restore aceita ZIP legado. Para `.dump`, criar fluxo: upload para storage seguro + worker com `pg_restore`, ou execução controlada em ambiente admin.
   - Exigir reautenticação, confirmação forte, backup pré-restore automático.
5. **Agendamento real confiável**
   - Se Vercel não suportar pg_dump/timeout, usar worker: VPS cron, GitHub Actions self-hosted, contêiner, ou agente local Windows.
   - Endpoint `/api/backup/run-scheduled` já existe; basta chamador confiável + `CRON_SECRET`.
6. **Catálogo de jobs**
   - Criar tabela `backup_jobs` (ou evoluir `backup_logs`) com: id, tipo manual/agendado, formato, tamanho, sha256, destinos, status por destino, manifesto, erro, iniciado/concluído, actor.
7. **OneDrive/S3**
   - OneDrive: OAuth Microsoft Graph, upload para pasta app. S3: endpoint/bucket/key/secret (criptografados).

### P2 — segurança/operação
8. **Criptografia de tokens no DB** (refresh tokens Google hoje em `system_settings.value` JSON; avaliar criptografia em repouso/app-level).
9. **RBAC específico**: hoje usa `backup.create/restore` e `settings.update/read`; revisar separação.
10. **Observabilidade**: alerta e-mail em falha, resumo, último sucesso, espaço Drive.

## 5. Variáveis de ambiente necessárias

```env
# Banco para pg_dump (runner/servidor que executa backup)
DATABASE_URL=postgresql://...
# ou SUPABASE_DB_URL / DIRECT_URL / POSTGRES_URL

# Google Drive OAuth
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_BACKUP_REDIRECT_URI=https://inove-juris.vercel.app/api/backup/google/callback

# Cron
CRON_SECRET=...
```

## 6. Arquivos alterados/criados nesta entrega

### Modificados
- `app/api/backup/generate/route.ts`
- `app/configuracoes/page.tsx`
- `components/ui/Card.tsx`

### Criados
- `components/settings/BackupCenterTab.tsx`
- `app/api/backup/history/route.ts`
- `app/api/backup/google/auth-url/route.ts`
- `app/api/backup/google/callback/route.ts`
- `app/api/backup/run-scheduled/route.ts`
- `vercel.json`
- `docs/HANDOFF-BACKUP-RESTORE-CENTRO-20261203.md` (este doc)

### Não commitar
- `mockup-backup-restore-inovejuris.html`
- `mockup-inovejuris-permissoes.html`
- `tsconfig.tsbuildinfo`

## 7. Como validar localmente

```powershell
npx tsc --noEmit
npm run build
npm run dev
```

- Abrir `/configuracoes` → aba “Gestão de Dados & Backup”.
- Testar “Gerar backup completo”: deve baixar arquivo. Se não houver `DATABASE_URL`+`pg_dump`, cai para ZIP com aviso.
- Testar Histórico: `/api/backup/history` deve responder.
- Google Drive: só funciona com env vars OAuth configuradas e redirect URI cadastrado no Google Cloud Console.
- Cron local: `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/backup/run-scheduled`

## 8. Riscos/caveats

- **Vercel serverless**: pode não ter `pg_dump`, e dumps grandes podem estourar timeout/memória/disco. Para produção, preferir worker dedicado.
- **Supabase**: backup lógico do app deve considerar schemas/roles/extensões gerenciadas. `pg_dump` completo pode exigir ajustes (`--no-owner --no-privileges`, filtros de schema). Validar em homologação.
- **Storage buckets**: arquivos do Supabase Storage não entram no `pg_dump`; precisa rotina separada.
- **Tokens OAuth**: sensíveis; considerar criptografia app-level e rotação.
- **Restore**: operação destrutiva. Manter allowlist e pré-restore.

## 9. Estado git no momento do handoff

- Branch: `main`
- Build: OK (`npm run build`)
- TS: OK (`npx tsc --noEmit`)
- Pendente: commit/push/deploy desta entrega (conforme pedido do usuário).
