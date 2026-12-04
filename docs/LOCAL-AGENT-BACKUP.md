# Agente local de backup (`local-agent.js`)

Agendador local de backup por `pg_dump`, executado fora da Vercel. Ele lê as
regras configuradas na tela **Configurações → Backup → Agendamento** e grava o
resultado em `backup_status`.

> Desde 01/12/2026 (**R2**) ele exige `SUPABASE_SERVICE_ROLE_KEY`. A chave
> `anon` **não** funciona mais: `system_settings` foi fechado para
> `anon`/`authenticated` em 01/12/2026.

## Diferença em relação a `/api/backup/generate`

| | `local-agent.js` | `/api/backup/generate` |
|---|---|---|
| Onde roda | máquina local/servidor próprio | Vercel (rota Next.js) |
| Escopo | **dump completo** do banco (todas as empresas/ambientes) | ZIP por tenant (`environment` + `organization_id`) |
| Saída | `.dump.enc` / `.sql.enc` em `C:\Backups` (Windows) ou `./backups` | download/ZIP com `_manifest.json` |
| Uso | DR local | backup/restauração por tenant |

O agente é um **DR local** e **não substitui** o backup por tenant. Desde
03/12/2026 ele também envia o dump real para `InoveJuris/Backups` no Google
Drive, usando o token OAuth salvo em `system_settings` (ver
[`GOOGLE-DRIVE-UPLOAD.md`](./GOOGLE-DRIVE-UPLOAD.md)).

## Requisitos

- Node.js com as dependências do projeto (`@supabase/supabase-js`, `dotenv`,
  `node-cron`).
- `pg_dump` instalado. No Windows o agente procura automaticamente em
  `C:\Program Files\PostgreSQL\18\bin\pg_dump.exe` (e versões 15–17); nos
  demais sistemas usa o `PATH`.
- Variáveis de ambiente (não versionar valores reais). O agente carrega
  `.env.local` (precedência) e depois `.env`:

```env
# URL do projeto Supabase
NEXT_PUBLIC_SUPABASE_URL_PROD=      # ou NEXT_PUBLIC_SUPABASE_URL
# OBRIGATÓRIA — a chave anon não lê system_settings
SUPABASE_SERVICE_ROLE_KEY=
# Conexão do pg_dump: prefira a direta (porta 5432).
# O agente tenta DATABASE_URL -> DIRECT_URL -> SUPABASE_DB_URL -> DB_URL_POOLER.
DATABASE_URL=
# DB_URL_POOLER=                    # fallback legado
# Ambiente padrão quando a regra não informa um (production|test)
NEXT_PUBLIC_APP_ENV=production
# Formato do dump: plain (.sql) ou custom (.dump com -Fc, restore via pg_restore)
BACKUP_FORMAT=custom
# Criptografia LGPD (gere com: node scripts/backup-key.js init)
BACKUP_ENCRYPTION_KEY_ID=k1
BACKUP_ENCRYPTION_KEY=
# BACKUP_ENCRYPTION_KEYS={"k1":"..."}   # rotação; mantém backups antigos
# OAuth do Google Drive (mesmos valores da Vercel, para o upload da fase 2)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# Opcional (padrão: InoveJuris/Backups)
# GOOGLE_DRIVE_BACKUP_FOLDER=InoveJuris/Backups
```

As mesmas chaves estão documentadas em `.env.example`.

Para preencher o `.env.local` sem digitar tudo à mão, rode:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\local-agent-env-setup.ps1
```

O script baixa o que a Vercel permitir, mescla sem sobrescrever valores
existentes, pede os segredos com entrada oculta, aceita importar
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` do JSON do Google Cloud e nunca
imprime os valores.

## Como executa

```bash
node local-agent.js
```

- A cada 60 s ele relê `backup_schedules` em `system_settings`.
- Cada regra tem `days` (0–6, domingo = 0) e `time` (`HH:MM`, fuso
  `America/Sao_Paulo`).
- As regras são agrupadas pela expressão cron resultante; como um único
  `pg_dump` já cobre todo o banco, a mesma expressão não roda em duplicidade.
- Um `pg_dump` por vez: se o anterior ainda estiver em andamento, o novo
  disparo é ignorado.
- O comando é chamado com `execFile` (sem shell), evitando que caracteres da
  URL de conexão sejam interpretados.
- O status (`SUCCESS`/`FAILURE`, data e erro) é gravado em `backup_status` no
  **mesmo** `environment`/`organization_id` da regra de origem, usando
  `onConflict: 'key,environment,organization_id'`.
- Se o Google Drive estiver conectado e `google_drive` estiver nos destinos, o
  dump é enviado para `InoveJuris/Backups` e o resultado (`drive_*`) entra no
  `backup_status`. Falha no Drive **não** invalida o backup local.
- A limpeza de backups antigos no Drive usa `backup_config.retentionDays`
  (padrão 30 dias) e só apaga arquivos com prefixo `backup-`.

O arquivo gerado é `backup-<timestamp>-completo.dump.enc` (ou
`...-completo.sql.enc` com `BACKUP_FORMAT=plain`) em `C:\Backups` (Windows) ou
`./backups` (demais sistemas). O sufixo `.enc` indica que o conteúdo está
criptografado com AES-256-GCM; veja a seção
[Criptografia e LGPD](#criptografia-e-lgpd).

## V3 — fila, preferências, progresso e kit portátil

Desde 04/12/2026 o agente também é o **executor dos backups solicitados pela
interface** (inclusive celular/tablet), sem abrir porta na máquina do cliente:

1. A UI grava `system_settings.backup_request` com status `pending` e um
   snapshot das opções em `options`.
2. O agente consulta a fila a cada 30 s, muda para `running` e executa.
3. Grava `progress` com `{ stage, percent, detail, updated_at }` a cada etapa
   (`prep`, `dump`, `storage`, `integrity`, `upload`, `done`). A barra só chega
   a 100% quando o status final é `done`.
4. No fim grava `done`/`error`, `file_name`, `drive_link`, `warnings`,
   `integrity_verified`, `attempts` e `progress`.

Preferências persistidas ficam em `system_settings.backup_preferences`
(`backup_preferences` na UI) e valem para o próximo backup manual **e** para os
agendados:

- `mode`: `completo`, `banco` ou `storage`;
- `include_storage`, `upload_drive`, `email_on_failure`, `retry_failures`,
  `retry_limit`;
- `schedule_enabled` (interruptor mestre da agenda), `retention`,
  `retention_days`, `alert_email`;
- `verify_integrity` é sempre `true` (requisito de segurança).

Os horários em si ficam em `system_settings.backup_schedules` (aba
**Agendamento**), não mais em `frequency`/`time`. Ver
[Agenda múltipla](#agenda-múltipla).

Retenção:

- `gfs` (padrão): todos os backups dos últimos 7 dias + o mais novo de cada uma
  das 4 últimas semanas + o mais novo de cada um dos 12 últimos meses,
  agrupando arquivos pelo carimbo `backup-DD-MM-AAAA-HH-mm-*`. Vários backups no
  mesmo dia são preservados;
- `30d`, `90d`, `365d`: dias corridos.

Integridade e conferência:

- SHA-256 do dump, globais e ZIP do Storage;
- leitura do dump custom com `pg_restore -l` e teste do ZIP;
- MD5 do arquivo local comparado com `md5Checksum` devolvido pelo Drive;
- falha no Drive/Storage não invalida o dump local, mas gera `warnings` no
  manifesto e no `backup_request`.

Catálogo e histórico:

- `system_settings.backup_catalog` guarda os últimos 100 backups com tipo,
  modo, tamanho, integridade, destinos, `drive_link` e contagens do Storage;
- o histórico da UI mescla o catálogo com `backup_logs` antigos.

Kit portátil de restauração:

- a UI grava `backup_kit_request`; o agente monta um único
  `kit-<carimbo>.zip` com os artefatos `.enc`, manifesto sanitizado,
  `CHECKSUMS.sha256` (do ciphertext), `descriptografar.js`, `RESTAURAR.ps1` e
  `LEIA-ME.txt`, envia ao Drive e devolve `kit_link`;
- o kit nunca contém a chave nem caminhos do Storage; `RESTAURAR.ps1` pede a
  chave em memória, confere os hashes, descriptografa em `%TEMP%` e restaura;
- substitui o antigo “Baixar cópia portátil” (ZIP/JSON parcial).

Agenda múltipla:

- `backup_schedules` é uma lista; cada item tem `id`, `name`, `time`, `days`
  (0–6), `mode` (`padrao`, `completo`, `banco`, `storage`) e `enabled`;
- `mode: padrao` usa as preferências globais; os demais sobrescrevem só aquele
  horário;
- o interruptor mestre é `backup_preferences.schedule_enabled`; quando a chave
  existe e está `false`, o agente não agenda nada. Regras antigas sem a chave
  continuam valendo;
- regras antigas (`cron` e/ou `days` como texto) são lidas, expandidas em
  horários e convertidas para o novo formato quando a UI salva;
- a fila é única: se um backup atrasar, o próximo horário espera em vez de ser
  descartado. Disparos do mesmo `schedule_id` no mesmo minuto são deduplicados;
- os horários são agrupados por `cron|mode` para o mesmo `pg_dump` não rodar em
  duplicidade.

Cópia local:

- o agente mantém os arquivos na pasta local (`C:\Backups` no Windows) e
  reporta `local_backup` no heartbeat (`backup_agent`), exibido na UI.

Operação contínua:

- `scripts/start-local-agent.cmd` entra na pasta do projeto e inicia o agente
  anexando o log em `C:\Backups\agent.log`;
- `scripts/start-local-agent-hidden.vbs` inicia sem janela e está copiado para
  a pasta **Inicializar** do usuário, então o agente sobe a cada logon;
- `garantirInstanciaUnica()` usa `C:\Backups\agent.lock` para impedir dois
  agentes na mesma máquina (atalho manual + logon). A segunda instância sai
  sozinha com código 0;
- o progresso do dump usa **tabelas despejadas ÷ total de tabelas** (linhas
  `dumping contents of table` do `pg_dump --verbose`), com os bytes como
  detalhe. Comparar o dump comprimido com `pg_database_size` fazia a barra
  saltar de ~7% para ~62%.

## Criptografia e LGPD

Os backups contêm dados pessoais e sensíveis. Desde a V6, **todo** artefato de
dados (dump, globais e ZIP do Storage) sai do agente criptografado com
**AES-256-GCM**. O manifesto fica em JSON e não carrega a chave, a URL do banco
nem caminhos do Storage.

### Chave mestra

A chave fica somente na máquina do agente, no `.env.local`:

```env
BACKUP_ENCRYPTION_KEY_ID=k1
BACKUP_ENCRYPTION_KEY=<base64 de 32 bytes>
# Opcional, para rotação: mantém as chaves antigas
BACKUP_ENCRYPTION_KEYS={"k1":"...","k2":"..."}
```

Geração e conferência (nunca imprimem o segredo):

```powershell
node scripts/backup-key.js init          # cria k1
node scripts/backup-key.js fingerprint   # mostra key_id + fingerprint
node scripts/backup-key.js rotate --id k2
```

Guarde a chave no gerenciador de senhas da empresa. **Sem ela não existe
restauração.** Não envie a chave por chat, e-mail ou WhatsApp. Em caso de
rotacão, mantenha as chaves antigas em `BACKUP_ENCRYPTION_KEYS` até que todos os
backups antigos saiam da retenção.

### Formato do arquivo

```
"IJBKP1\n" + uint32(headerLen) + header JSON + ciphertext + tag GCM (16 bytes)
```

- a chave de cada arquivo é derivada da chave mestra com **HKDF-SHA256**
  (`salt` aleatório de 16 bytes e `key_id` como info);
- o header JSON (salt, IV, key_id, tamanho e SHA-256 do conteúdo original) entra
  como **AAD**: qualquer alteração invalida o GCM;
- o SHA-256 do ciphertext também é registrado no manifesto;
- o plaintext é apagado do disco assim que a criptografia termina.

### Migração de backups antigos

Na inicialização, o agente varre `C:\Backups` (ou `./backups`) e criptografa
qualquer `.dump`, `.sql` ou `.zip` legado, apagando o texto puro. Manifestos
antigos são reescritos no formato novo, sem `database` e sem a lista de
caminhos do Storage. Se a chave não estiver configurada, o agente avisa e não
apaga nada.

### Restauração

Use o kit portátil (`RESTAURAR.ps1`), que:

1. confere `CHECKSUMS.sha256` do ciphertext;
2. pede `BACKUP_ENCRYPTION_KEY` em memória (nunca grava em disco);
3. descriptografa para `%TEMP%` com `descriptografar.js` (Node.js 18+);
4. valida o SHA-256 do plaintext e restaura com `pg_restore` (dump) ou `psql`
   (SQL);
5. aplica globais e deixa o Storage pronto para conferência manual.

Também dá para descriptografar um arquivo avulso:

```powershell
$env:BACKUP_ENCRYPTION_KEY = "<chave>"
node descriptografar.js backup-...-completo.dump.enc saida.dump
Remove-Item Env:BACKUP_ENCRYPTION_KEY
```

## Segurança e limites

- `service_role` bypassa RLS: o agente não deve ser exposto como serviço de
  rede nem receber entrada de usuário.
- O dump é **completo**: contém todas as empresas e ambientes. Mantenha a pasta
  local com ACL restrita e a chave separada dos arquivos.
- A chave de criptografia fica apenas no `.env` local; nunca no chat, no banco,
  no Drive, no kit ou no bundle. O agente falha o backup se não houver chave.
- O manifesto é sanitizado: sem URL de conexão e sem caminhos/nomes de arquivos
  do Storage.

## Histórico

- 27/11/2026: duplicatas da raiz movidas para `docs/legacy/`.
- 01/12/2026 (R2): migração para `service_role` (sem fallback anon), leitura de
  todas as regras, agrupamento por cron, `execFile` e `onConflict` de 3 colunas.
  A duplicata `local-agent-1.js` foi movida para `docs/legacy/`.
- 03/12/2026: upload do dump real ao Google Drive (fase 2), retenção no Drive e
  detecção automática do `pg_dump` no Windows.
- 04/12/2026 (V3): fila `backup_request` com progresso real, preferências
  persistidas, modos completo/banco/storage, retenção GFS, MD5 pós-upload,
  alerta por e-mail, catálogo `backup_catalog`, cópia local reportada e kit
  portátil (`backup_kit_request`).
- 04/12/2026: progresso do dump por tabelas, instância única via lock e
  inicialização automática no logon (`scripts/start-local-agent-hidden.vbs`).
- 04/12/2026 (V6): agenda múltipla por horário (`backup_schedules`), fila única
  sem descartar horários atrasados, criptografia AES-256-GCM com HKDF, chave
  mestra fora do backup, migração dos backups legados em texto puro, manifesto
  sanitizado e kit portátil apenas com `.enc` + `descriptografar.js`.
