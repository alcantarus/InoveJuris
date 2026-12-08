# Central de Acessos v2

Trilha de auditoria de acessos do InoveJuris: imutável, encadeada por hash, multiambiente e multiempresa. Substitui a leitura antiga da aba "Acessos do Sistema" (`/auditoria`) sem remover a RPC antiga (há fallback).

## Por que o acesso "sumia"

O painel antigo (`app_get_security_data`) só enxergava o ambiente da sessão logada: quem estava em **produção** nunca via os acessos de **homologação** (e vice-versa). O caso de 08/12/2026 foi exatamente isso: o login do usuário de demonstração estava gravado em `user_sessions` no ambiente `test`, mas a tela aberta em produção filtrava por `production`.

Além disso, `user_sessions` é uma tabela operacional: `last_seen_at` é sobrescrito a cada heartbeat e sessões podem ser encerradas/apagadas. Ela não é uma trilha confiável por si só.

## Arquitetura

```
login / logout / troca de ambiente / falha / dispositivo / impersonaç��o
        │
        ▼
user_sessions, login_attempts, trusted_devices, audit_logs
        │  (triggers no banco)
        ▼
access_events  ── append-only, prev_hash + event_hash (sha256)
        │
        ▼
app_get_access_center()  ── audit.read + escopo por empresa
        │
        ▼
AccessCenter (React)  ── /auditoria → "Acessos do Sistema"
```

Pontos-chave:

- **O registro não depende do frontend.** Triggers no banco capturam qualquer caminho de código, atual ou futuro.
- **Atividade em sessão existente** gera um evento `session_access` no máximo a cada 30 min por sessão. Assim um acesso de hoje aparece mesmo quando o login foi dias atrás (o caso que mais confunde).
- **Multiambiente por padrão**: o filtro de ambiente é opcional; a sessão do leitor é validada sem prender a um ambiente.
- **Localização** vem dos headers da requisição (`x-vercel-ip-city`, `x-vercel-ip-country-region`, `x-vercel-ip-country`) lidos via `request.headers` do PostgREST. Sem esses headers (self-host), o campo fica vazio.

## Eventos

| Evento | Origem | Gravidade |
| --- | --- | --- |
| `login` | INSERT em `user_sessions` | info |
| `logout` | UPDATE de `logout_at` | info |
| `session_access` | UPDATE de `last_seen_at` (throttle 30 min) | info |
| `environment_switch` | UPDATE de `environment` | info |
| `organization_switch` | UPDATE de `organization_id` | info |
| `session_deleted` | DELETE em `user_sessions` | warning |
| `login_failed` | INSERT em `login_attempts` | warning |
| `device_trusted` / `device_revoked` | INSERT/DELETE em `trusted_devices` | info/warning |
| `impersonation` | INSERT em `audit_logs` com `action='impersonate'` | critical |
| `module_installed` | Marco da migração | info |

## Integridade

Cada evento guarda `prev_hash` (hash do evento anterior) e `event_hash = sha256(canonical || prev_hash)`. A inserção é serializada por advisory lock para a cadeia não bifurcar.

- `UPDATE` em `access_events` é **sempre bloqueado** por trigger.
- `DELETE` só é permitido dentro de `app_prune_access_events` (flag transacional interna).
- `app_verify_access_chain(session_id)` recalcula a cadeia e devolve `ok`, `checked` e `broken_at`.
- A tabela não tem policies de RLS: `anon`/`authenticated` não leem nada direto; a leitura é só via RPC `SECURITY DEFINER`.

## Permissões e escopo

- Leitura: `audit.read` (superadmin sempre).
- Retenção: `audit.delete` (mínimo de 90 dias, padrão 365).
- Revogar dispositivo: `users.read` via `_auth_require_admin` + o dispositivo precisa pertencer à empresa do administrador (superadmin vê todas).
- Escopo de leitura: administradores comuns veem apenas eventos das empresas ativas às quais pertencem; superadmin vê tudo.

## Como aplicar nas duas bases

O arquivo é idempotente e pode ser executado quantas vezes for necessário:

```
supabase/migrations/20261208130000_access_center_v2.sql
```

1. Em **homologação**: Supabase → SQL Editor → cole o arquivo → Run.
2. Em **produção**: repita o mesmo arquivo.
3. A migração termina com `NOTIFY pgrst, 'reload schema'`, então as novas RPCs ficam disponíveis sem reiniciar nada.

> Enquanto a migração não for aplicada, a tela continua funcionando em **modo compatibilidade** (RPC antiga, somente o ambiente atual).

Validação rápida (SQL Editor, com uma sessão viva):

```sql
select app_verify_access_chain('<session_id>');
select app_get_access_center('<session_id>')->'totals';
```

## Retenção

`access_events` cresce devagar (a atividade é limitada a 1 evento/30min por sessão). A rotina oficial:

```sql
select app_prune_access_events('<session_id_superadmin_ou_audit.delete>', 365);
```

Recomenda-se agendar (cron/Edge Function) uma execução mensal. O mínimo aceito é 90 dias.

## Rollback

Como nada existente foi alterado (apenas triggers novos e funções novas), o rollback é desmontar o módulo:

```sql
drop trigger if exists access_events_from_session on public.user_sessions;
drop trigger if exists access_events_from_attempt on public.login_attempts;
drop trigger if exists access_events_from_device on public.trusted_devices;
drop trigger if exists access_events_from_audit on public.audit_logs;
drop trigger if exists access_events_chain on public.access_events;
drop trigger if exists access_events_guard on public.access_events;
drop function if exists public.app_get_access_center(uuid,text,timestamptz,timestamptz,text,text,int,int);
drop function if exists public.app_verify_access_chain(uuid,int);
drop function if exists public.app_prune_access_events(uuid,int);
drop function if exists public.app_admin_revoke_device(uuid,uuid);
-- mantém access_events e a trilha já coletada; para remover de vez:
-- drop table public.access_events;
```

A UI volta ao modo compatibilidade automaticamente quando a RPC v2 não existe.

## Validação executada

- Migração aplicada e reaplicada (idempotência) em PostgreSQL 18 local.
- Eventos gerados para login, heartbeat (throttle), troca de ambiente/empresa, logout, falha, dispositivo, impersonação e exclusão de sessão.
- Verificação de cadeia: limpa → `ok: true`; adulterada → `broken_at` no evento correto.
- Retenção apaga evento antigo; `DELETE` direto é bloqueado.
- Leitura multiambiente retorna eventos de `production` e `test`.
- `tsc --noEmit` e `vitest` (9 testes de `lib/access-center.ts`) aprovados.
