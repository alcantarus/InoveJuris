# Segurança/LGPD — sobras fechadas (M1/M2/M3)

Data: 2026-12-04

## M3 (hardening HTTP)
- Fechado: headers de segurança (nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy, COOP same-origin-allow-popups, HSTS), `poweredByHeader: false`, CSP em **Report-Only** (não bloqueante), rate limit best-effort em auth/sync/backup/OAuth, `run-scheduled` fail-closed por `CRON_SECRET`.
- Decisão: CORS permanece padrão same-origin (sem wildcard). Só abrir CORS se surgir cliente externo explícito.
- Decisão: CSP fica em Report-Only até revisão de relatórios; promover para enforcement em mudança separada.
- Pendente gradual (não bloqueante): padronizar respostas de erro internas em rotas legadas (evitar `error.message` cru).

## M1 (minimização de logs)
- Fechado: `audit_logs` redige/mascara campos sensíveis via trigger (`_audit_redact_jsonb` + `log_audit_event`, aplicado no DB). Util `lib/redact.ts` disponível para logs de aplicação.
- Regra: não registrar tokens/senhas/segredos/payload bruto com PII. Usar `redactForLog()` quando houver log de integração.

## M2 (retenção)
- Fechado técnico: `cleanup_old_logs_with_evidence()` (DB) + endpoint `/api/maintenance/cleanup-logs` protegido por `CRON_SECRET` + cron Vercel diário.
- Retenção atual (logs): `login_attempts` 90 dias; `audit_logs` 180 dias; `integration_logs` 90 dias (quando existir).
- Política formal pendente (negócio/jurídico): retenção por categoria para documentos, backups, dados de titular/contratos/financeiro e prazos de descarte/anonimização.
