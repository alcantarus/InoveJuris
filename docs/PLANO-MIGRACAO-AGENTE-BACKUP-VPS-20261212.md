# Plano de migração do agente de backup para VPS (Hostinger)

> Documento de planejamento. Complementa [`LOCAL-AGENT-BACKUP.md`](./LOCAL-AGENT-BACKUP.md)
> (documentação do agente em si) e [`GOOGLE-DRIVE-UPLOAD.md`](./GOOGLE-DRIVE-UPLOAD.md).
> Criado em 12/12/2026.

## 1. Contexto

Hoje o agente de backup (`local-agent.js`) roda numa máquina Windows, com
`C:\Backups` como staging local, iniciado por atalho de logon (VBS) e mantido
por uma tarefa agendada de watchdog.

O objetivo é mover essa rotina para uma VPS Linux na Hostinger. Importante:

- **O Supabase não vai para a VPS.** O banco continua no Supabase (SaaS,
  supabase.com). A VPS é apenas o **executor** do backup.
- A VPS roda o `pg_dump` **conectando de fora** no Postgres do Supabase,
  criptografa o resultado, grava temporariamente em disco e envia ao
  **Google Drive** pela API.

```
          leitura (pg_dump, porta 5432/6543)
 Supabase  <──────────────────────────────  VPS Hostinger  ──────────────────>  Google Drive
 (banco SaaS)                               (executa o agente)   upload API     (destino dos backups)
```

## 2. O que NÃO muda

- O código do agente (`local-agent.js`), a criptografia AES-256-GCM e o
  formato dos artefatos (`*.dump.enc`, `*.sql.enc`, `*.zip.enc`, manifesto).
- As tabelas em `system_settings`: `backup_schedules`, `backup_agent`
  (heartbeat), `backup_status` (último resultado), fila de backups e kit.
- A pasta `InoveJuris/Backups` no Google Drive e a retenção GFS.
- O fluxo OAuth do Google Drive: o consentimento inicial é feito na UI do
  app ("reconecte o Google Drive"); depois o agente na VPS só renova o
  `refresh_token` (armazenado em `system_settings`) sozinho, sem navegador.
- Os backups por tenant em `/api/backup/generate` (Vercel) continuam como são.
  O agente é o DR local/completo e não substitui aquele fluxo.

## 3. Pré-requisitos na VPS

- Linux (ex.: Ubuntu 22.04/24.04), acesso root/sudo.
- Node.js 20+.
- Cliente PostgreSQL (`pg_dump`/`pg_restore`) com **major igual ou superior**
  à do Postgres do Supabase. `pg_dump` mais novo que o servidor funciona;
  mais antigo não.
- Acesso de **saída** para:
  - `*.supabase.co` na porta do banco (5432 direta ou 6543 pooler);
  - `*.supabase.co` / storage (HTTPS 443) para os buckets;
  - `googleapis.com` / `oauth2.googleapis.com` (HTTPS 443).
  Nenhuma porta de entrada precisa ser aberta.
- Disco para o staging (dumps completos criptografados + kits). Dimensionar
  pelo tamanho do dump × retenção local desejada.
- Usuário dedicado (ex.: `inovebackup`) sem login interativo.

## 4. Conexão com o Supabase

A `DATABASE_URL` sai do painel do Supabase (Connect → connection string).

- **Conexão direta** (porta 5432): preferida para `pg_dump`.
- **Session pooler** (porta 6543, IPv4): usar se a VPS não tiver IPv6, pois
  projetos novos podem expor a conexão direta apenas em IPv6. Funciona, só é
  mais lenta.
- Se o projeto tiver restrição de rede, liberar o IP da VPS no painel.
- O agente resolve na ordem: `DATABASE_URL` → `DIRECT_URL` → `SUPABASE_DB_URL`
  → `DB_URL_POOLER`.

## 5. Variáveis de ambiente

As mesmas do agente atual (ver `LOCAL-AGENT-BACKUP.md` §Requisitos). Resumo:

```env
NEXT_PUBLIC_SUPABASE_URL_PROD=   # ou NEXT_PUBLIC_SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=                   # string do Supabase (5432 ou pooler 6543)
NEXT_PUBLIC_APP_ENV=production
BACKUP_FORMAT=custom
BACKUP_ENCRYPTION_KEY_ID=k1
BACKUP_ENCRYPTION_KEY=
# BACKUP_ENCRYPTION_KEYS={"k1":"..."}   # rotação
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# GOOGLE_DRIVE_BACKUP_FOLDER=InoveJuris/Backups
```

O agente carrega `.env.local` (precedência) e depois `.env`.

## 6. Execução como serviço systemd

Substitui atalho de logon + watchdog + VBS. Exemplo `/etc/systemd/system/inovejuris-backup.service`:

```ini
[Unit]
Description=InoveJuris Backup Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=inovebackup
WorkingDirectory=/opt/inovejuris-agent
Environment=TZ=America/Sao_Paulo
ExecStart=/usr/bin/node local-agent.js
Restart=always
RestartSec=15
StandardOutput=append:/var/log/inovejuris-backup/agent.log
StandardError=append:/var/log/inovejuris-backup/agent.log

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now inovejuris-backup
sudo systemctl status inovejuris-backup
```

Notas:

- `TZ=America/Sao_Paulo` é obrigatório na prática: o cron interno do agente
  segue o fuso da máquina e os horários do painel são de Brasília.
- O `Restart=always` cobre o papel do watchdog atual.
- `pastaBackup()` no Linux usa `./backups` (no Windows é `C:\Backups`).

## 7. Passo a passo da migração

1. Instalar Node e `postgresql-client` na VPS; criar o usuário `inovebackup`
   e `/opt/inovejuris-agent`.
2. Copiar `local-agent.js`, `package.json` e instalar dependências
   (`npm ci --omit=dev`), ou copiar o projeto inteiro.
3. Criar `.env.local` na VPS com os valores atuais (nunca versionar).
4. Teste em primeiro plano:
   ```bash
   cd /opt/inovejuris-agent && node local-agent.js
   ```
   Conferir no log:
   - `Agente de Backup (InoveJuris) iniciado`;
   - heartbeat em `system_settings.backup_agent` com o hostname da VPS;
   - um backup manual disparado pela UI executando ponta a ponta;
   - arquivo no Google Drive e manifesto íntegro.
5. Criar e habilitar o serviço systemd (§6).
6. **Só então** desligar o agente do Windows:
   - parar o processo `local-agent.js`;
   - desabilitar/remover a tarefa `InoveJuris-AgenteBackup-Watchdog`;
   - remover o VBS da pasta Startup.
7. Monitorar alguns dias pelo heartbeat e pelos alertas de e-mail.

## 8. Riscos e pontos de atenção

1. **Uma única instância.** O lock (`agent.lock`) é por filesystem e não
   coordena entre máquinas. Dois agentes ativos disputariam a fila, o
   heartbeat e a pasta do Drive. Desligar o Windows antes de subir a VPS, ou
   evoluir para um lease no banco.
2. **Custódia da chave de criptografia.** Se a VPS for comprometida, backups
   + chave juntos são decifráveis. Guardar a chave em secret manager/local
   separado, com permissão restrita no `.env`.
3. **Rede.** Garantir saída para 5432/6543 e 443; testar `pg_dump` antes de
   confiar no agendamento.
4. **Versão do `pg_dump`.** Precisa ser >= à do servidor Supabase.
5. **Disco da VPS.** Monitorar espaço; dumps completos podem ser grandes.
6. **Fuso.** Sem `TZ`, agendamentos de 00:00, 08:00 etc. rodam no horário UTC.
7. **Storage buckets** (`client_documents`, `templates`, `marketing`) entram
   no backup pelo service role; nada muda em relação ao Windows.

## 9. Verificação

- `system_settings.backup_agent`: `status = online`, `last_seen` recente,
  `hostname` da VPS.
- `system_settings.backup_status`: `status = SUCCESS`, arquivos com
  `integrity: verified` e links do Drive.
- Disparo manual pela UI (fila) e geração de kit de restauração
  (`RESTAURAR.ps1` / `descriptografar.js` dentro do ZIP).
- `systemctl status inovejuris-backup` estável, sem restarts em loop.

## 10. Rollback

Reativar o agente do Windows (VBS/startup + watchdog) e parar o serviço da
VPS. O lock é tomado automaticamente quando o PID antigo não existe mais.

## 11. Alternativa: Docker

Container `node:20` + `postgresql-client`, volume para o staging e
`--env-file`. Útil para reprodutibilidade, mas não é obrigatório: o agente é
Node puro e roda direto no systemd.

## 12. Estado em 12/12/2026

- O agente do projeto (`C:\InoveTecnologia\InoveJuris`) foi reiniciado nesta
  máquina e o heartbeat voltou a ficar online.
- Uma cópia antiga v2.2 em `C:\BackupAgent` gerenciada pelo pm2 (chave anon
  legada, desativada em 18/11/2026) foi parada, removida do pm2
  (`pm2 delete` + `pm2 save --force`) e a pasta apagada.
- A tarefa `InoveJuris-AgenteBackup-Watchdog` foi reativada.
