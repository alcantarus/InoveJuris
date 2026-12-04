# Segurança/LGPD — pendências residuais (atualizado)

Data: 2026-12-04

## Fechado
- M3: headers de segurança, HSTS, `X-Frame-Options: DENY`, COOP, `poweredByHeader: false`, CSP em **enforcement** (`Content-Security-Policy`), rate limit best-effort em rotas sensíveis, `run-scheduled` fail-closed por `CRON_SECRET`.
- M1: `audit_logs` redige/mascara campos sensíveis via trigger no DB; util `lib/redact.ts`.
- M2 (técnico): `cleanup_old_logs_with_evidence()` + `/api/maintenance/cleanup-logs` + cron Vercel diário.
- M4: RBAC com rollout `flags -> shadow -> crud` concluído em produção (`PERMISSIONS_MODE=crud`).
- Correção de integridade: exclusão de template de marketing remove objeto do Storage antes do registro (evita órfãos).
- Correção de acesso: `/usuarios` legado desativado; fluxo canônico em `/organizacao`.
- Dump quebrado local `C:\Backups\backup-04-12-2026-11-40-completo.dump.enc` removido.

## Pendente (não bloqueante / externo)
- **Segredo no histórico git (`check_key.js`)**: arquivo atual saneado, mas o segredo antigo permanece no histórico git. Ação necessária: rotacionar/invalidar credencial exposta e, se exigido, reescrever histórico remoto (force-push coordenado).
- **Padronização de erros internos (gradual)**: continuar removendo `error.message` cru de respostas em rotas legadas.
- **Política formal de retenção por categoria**: ver `docs/POLITICA-RETENCAO-LGPD.md` (rascunho; validar com jurídico/negócio).
- **A4 DSAR**: draft SQL + endpoint/UI self-service commitados; falta revisão jurídica, aplicar SQL, testar e fluxo admin para titular terceiro.
- **M6**: consolidar migrations/CI/testes.