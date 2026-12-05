-- ============================================================
-- InoveJuris - Otimização de performance (DB) - 2026-12-04
-- Seguro para rodar 1x (idempotente). Não altera dados.
-- Recomendado: rodar no Supabase SQL Editor (produção/homolog).
-- Observação: CREATE INDEX sem CONCURRENTLY é rápido aqui (tabelas pequenas),
-- mas bloqueia writes da tabela por instantes. Em janela tranquila é melhor.
-- ============================================================

-- NOTIFICATIONS (alto volume de seq scans / uso frequente no sino)
CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
  ON public.notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_org_env_created
  ON public.notifications (organization_id, environment, created_at DESC);

-- USER SESSIONS (heartbeat/validação)
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_logout
  ON public.user_sessions (user_id, logout_at, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_active_lookup
  ON public.user_sessions (id, logout_at);

-- LOGIN / AUTH
CREATE INDEX IF NOT EXISTS idx_login_challenges_user_expires
  ON public.login_challenges (user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_attempts_email_attempted
  ON public.login_attempts (email, attempted_at DESC);

-- CLIENTES / CRM
CREATE INDEX IF NOT EXISTS idx_clients_org_env_created
  ON public.clients (organization_id, environment, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_interactions_client_env
  ON public.client_interactions (client_id, environment, date DESC);
CREATE INDEX IF NOT EXISTS idx_client_documents_client_env
  ON public.client_documents (client_id, environment, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_client_tags_client_env
  ON public.client_tags (client_id, environment);

-- CONTRATOS / RECEBÍVEIS / FINANCEIRO
CREATE INDEX IF NOT EXISTS idx_contracts_org_env_created
  ON public.contracts (organization_id, environment, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contracts_org_env_status
  ON public.contracts (organization_id, environment, status);
CREATE INDEX IF NOT EXISTS idx_installments_org_env_due
  ON public.installments (organization_id, environment, "dueDate");
CREATE INDEX IF NOT EXISTS idx_installments_org_env_status
  ON public.installments (organization_id, environment, status);
CREATE INDEX IF NOT EXISTS idx_payments_org_env_date
  ON public.payments (organization_id, environment, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_financial_transactions_org_env_date
  ON public.financial_transactions (organization_id, environment, date DESC);
CREATE INDEX IF NOT EXISTS idx_commission_payments_org_env_date
  ON public.commission_payments (organization_id, environment, payment_date DESC);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_org_env
  ON public.bank_accounts (organization_id, environment);

-- PROCESSOS / PRAZOS / PUBLICAÇÕES
CREATE INDEX IF NOT EXISTS idx_processes_org_env_created
  ON public.processes (organization_id, environment, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_process_deadlines_org_env_date
  ON public.process_deadlines (organization_id, environment, deadline_date);
CREATE INDEX IF NOT EXISTS idx_publications_org_env_created
  ON public.publications (organization_id, environment, created_at DESC);

-- LEADS / TAREFAS / MARKETING
CREATE INDEX IF NOT EXISTS idx_leads_env_updated
  ON public.leads (environment, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_env_status
  ON public.leads (environment, status);
CREATE INDEX IF NOT EXISTS idx_tasks_org_env_status
  ON public.tasks (organization_id, environment, status);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status_due
  ON public.tasks (user_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_marketing_logs_org_env_created
  ON public.marketing_logs (organization_id, environment, created_at DESC);

-- CONTRATOS JURÍDICOS / INDICADORES
CREATE INDEX IF NOT EXISTS idx_legal_contracts_org_env_created
  ON public.legal_contracts (organization_id, environment, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_legal_contract_workflow_org_env
  ON public.legal_contract_workflow (organization_id, environment);
CREATE INDEX IF NOT EXISTS idx_indicators_org_env
  ON public.indicators (organization_id, environment);
CREATE INDEX IF NOT EXISTS idx_indicator_tokens_indicator
  ON public.indicator_tokens (indicator_id);
CREATE INDEX IF NOT EXISTS idx_indicator_tokens_env_active
  ON public.indicator_tokens (environment, is_active);

-- RBAC / PERMISSÕES (consultas frequentes)
CREATE INDEX IF NOT EXISTS idx_role_permissions_role
  ON public.role_permissions (role_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_env
  ON public.user_roles (user_id, environment);
CREATE INDEX IF NOT EXISTS idx_roles_org_env
  ON public.roles (organization_id, environment);
CREATE INDEX IF NOT EXISTS idx_permissions_org_env_slug
  ON public.permissions (organization_id, environment, slug);
CREATE INDEX IF NOT EXISTS idx_demo_permissions_org_user_key
  ON public.demo_permissions (organization_id, user_id, permission_key);

-- CONFIG / OUTROS
CREATE INDEX IF NOT EXISTS idx_system_settings_org_env_key
  ON public.system_settings (organization_id, environment, key);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON public.audit_logs (organization_id, performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user_created
  ON public.audit_logs (performed_by, performed_at DESC);

-- Atualiza estatísticas do planner (seguro, rápido)
ANALYZE public.notifications;
ANALYZE public.user_sessions;
ANALYZE public.login_challenges;
ANALYZE public.login_attempts;
ANALYZE public.clients;
ANALYZE public.client_interactions;
ANALYZE public.client_documents;
ANALYZE public.client_tags;
ANALYZE public.contracts;
ANALYZE public.installments;
ANALYZE public.payments;
ANALYZE public.financial_transactions;
ANALYZE public.commission_payments;
ANALYZE public.bank_accounts;
ANALYZE public.processes;
ANALYZE public.process_deadlines;
ANALYZE public.publications;
ANALYZE public.leads;
ANALYZE public.tasks;
ANALYZE public.marketing_logs;
ANALYZE public.legal_contracts;
ANALYZE public.legal_contract_workflow;
ANALYZE public.indicators;
ANALYZE public.indicator_tokens;
ANALYZE public.role_permissions;
ANALYZE public.user_roles;
ANALYZE public.roles;
ANALYZE public.permissions;
ANALYZE public.demo_permissions;
ANALYZE public.system_settings;
ANALYZE public.audit_logs;


