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
| Saída | `.sql` em `C:\Backups` (Windows) ou `./backups` | download/ZIP com `_manifest.json` |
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

O arquivo gerado é `backup-<timestamp>.sql` em `C:\Backups` (Windows) ou
`./backups` (demais sistemas). Com `BACKUP_FORMAT=custom`, o arquivo passa a ser
`backup-<timestamp>.dump` (formato custom `-Fc`, restaurado com `pg_restore`).

## Segurança e limites

- `service_role` bypassa RLS: o agente não deve ser exposto como serviço de
  rede nem receber entrada de usuário.
- O dump é **completo**: contém todas as empresas e ambientes. Guarde o arquivo
  em local protegido e com retenção controlada.
- O segredo fica apenas no `.env` local; nunca no chat, no banco ou no bundle.

## Histórico

- 27/11/2026: duplicatas da raiz movidas para `docs/legacy/`.
- 01/12/2026 (R2): migração para `service_role` (sem fallback anon), leitura de
  todas as regras, agrupamento por cron, `execFile` e `onConflict` de 3 colunas.
  A duplicata `local-agent-1.js` foi movida para `docs/legacy/`.
- 03/12/2026: upload do dump real ao Google Drive (fase 2), retenção no Drive e
  detecção automática do `pg_dump` no Windows.
