# Política de Retenção (LGPD) — rascunho operacional

Data: 2026-12-04
Status: rascunho técnico para validação jurídica/negócio

## 1. Logs técnicos (automatizado)
- `login_attempts`: 90 dias.
- `audit_logs`: 180 dias.
- `integration_logs` (quando existir): 90 dias.
- Limpeza: `cleanup_old_logs_with_evidence()` + endpoint `/api/maintenance/cleanup-logs` (Vercel Cron diário).

## 2. Backups
- Retenção operacional: conforme configuração do ambiente (GFS/30 dias etc.).
- Backups criptografados (AES-256-GCM). Chaves no cofre/kit local; não armazenar segredo em texto puro no banco.
- Exclusão/expurgo de backup deve considerar obrigação legal, recuperação de incidente e janela de retenção definida.

## 3. Documentos e anexos (storage)
- `client_documents`, `templates`, `marketing`: manter enquanto houver finalidade contratual/operacional ou obrigação legal.
- Ao excluir registro, remover também o objeto do storage (correção aplicada no marketing; manter padrão nos demais módulos).

## 4. Dados de titulares/clientes
- Dados cadastrais/contratuais/financeiros: manter pelo prazo necessário à execução contratual e obrigações legais/regulatórias.
- Após fim da finalidade/prazo legal: anonimizar ou excluir, conforme base legal.
- DSAR (acesso/exportação/anonimização): atender por fluxo controlado e auditado.

## 5. Prazos legais/contratuais (a definir pelo jurídico)
- Contratos e documentos fiscais/tributários: definir prazo.
- Processos judiciais e documentos correlatos: definir prazo.
- Registros de consentimento/auditoria: definir prazo mínimo.

## 6. Responsáveis
- Técnico: aplicar rotinas de limpeza, controle de acesso, criptografia e auditoria.
- Jurídico/negócio: definir prazos por categoria e aprovar descarte/anonimização.