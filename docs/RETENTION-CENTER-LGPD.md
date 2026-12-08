# Central de Retenção & Expurgo de Logs (LGPD)

Local: **Configurações → Sistema & Banco de Dados**.

Substitui a antiga "Limpeza de Logs de Auditoria" e adiciona a limpeza dos logs de acesso. As duas seções seguem o mesmo padrão de segurança.

## Os dois alvos

| Alvo | Tabela | Critério | Padrão |
| --- | --- | --- | --- |
| Logs de auditoria | `audit_logs` | dias de retenção (ou período personalizado) | manter 180 dias |
| Logs de acesso | `access_events` | dias de retenção | 365 dias (mín. 90) |
| Sessões de usuário | `user_sessions` | dias desde a última atividade | 90 dias (mín. 30) |

A trilha de acessos é append-only e encadeada por hash: o expurgo remove apenas o **prefixo mais antigo**, então a cadeia restante continua verificável na aba Integridade da Central de Acessos.

## Modelo de segurança

- **Permissão**: `audit.read` para pré-visualizar; `audit.delete` para expurgar. Revalidado no servidor e na RPC.
- **Escopo**: superadmin enxerga todas as empresas e ambientes; administrador comum só a própria empresa e o ambiente da sessão.
- **Prévia obrigatória**: o botão de expurgo só habilita depois de contar os registros; qualquer mudança de filtro invalida a prévia.
- **Confirmação por digitação**: é preciso digitar `APAGAR` no diálogo final.
- **Prova de eliminação**: cada expurgo grava `retention_purged` em `access_events` com autor, alvo, período, quantidade e data (LGPD art. 16/18/37).
- **Imutabilidade**: `UPDATE` em `access_events` é bloqueado; `DELETE` só é permitido dentro da rotina de retenção.

## LGPD

- **Art. 15/16 (necessidade)**: manter apenas pelo tempo necessário às finalidades.
- **Art. 46 (segurança)**: acesso restrito por permissão, trilha imutável e escopo por empresa.
- **Art. 37 (registro)**: o próprio expurgo é auditado.
- **Art. 18 (titular)**: permite eliminar quando não houver obrigação legal de retenção.

O painel é informativo e não substitui parecer jurídico; os prazos devem ser validados pelo encarregado (DPO).

## API

`POST /api/settings/retention`

```json
{ "action": "preview", "target": "audit", "from": null, "to": "2026-06-11T23:59:59.999Z" }
{ "action": "purge",   "target": "access", "days": 365 }
```

RPCs no banco:

- `app_retention_preview(session_id, target, from, to, days)`
- `app_retention_purge(session_id, target, from, to, days)`
- `app_prune_access_events(session_id, days)` (legado, mantido e agora com escopo + registro)

## Como aplicar nas duas bases

```sql
-- Supabase SQL Editor, em homologação e em produção:
-- supabase/migrations/20261208160000_retention_center.sql
```

Depende da migração `20261208130000_access_center_v2.sql` já aplicada. Ambas são idempotentes e terminam com `NOTIFY pgrst, 'reload schema'`.

## Rollback

```sql
drop function if exists public.app_retention_preview(uuid,text,timestamptz,timestamptz,int);
drop function if exists public.app_retention_purge(uuid,text,timestamptz,timestamptz,int);
-- app_prune_access_events volta à definição anterior se necessário.
```

A UI mostra erro amigável se as RPCs não existirem.

## Validação executada

- Migração aplicada e reaplicada em PostgreSQL 18 descartável.
- Expurgo de auditoria: 3 registros antigos apagados, 2 recentes preservados.
- Expurgo de acessos: evento antigo apagado, recentes preservados.
- 2 eventos `retention_purged` gravados.
- `app_verify_access_chain` retornou `ok: true` após os expurgos.
- Prévia na base real: `can_purge: true`, 0 registros acima dos prazos padrão.
- `tsc --noEmit`, ESLint e build de produção aprovados.
