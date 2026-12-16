/**
 * Tabelas de dados que entram no backup e podem ser restauradas.
 *
 * A ordem e a ordem de restauracao: pais antes dos filhos, para respeitar as
 * chaves estrangeiras. E a unica fonte de verdade — generate e restore usam
 * esta mesma lista para nao divergirem.
 *
 * Ficam FORA de proposito:
 * - identidade/credenciais: users (exportado apenas para leitura, nunca
 *   restaurado), user_sessions, login_challenges, trusted_devices;
 * - permissao: roles, permissions, role_permissions, user_roles;
 * - configuracao e segredo: system_settings (contem smtp_config e tokens
 *   OAuth), backup_settings;
 * - auditoria: audit_logs, backup_logs;
 * - tokens de link publico: client_onboarding_tokens, indicator_tokens.
 *
 * Ao criar uma tabela de dominio nova, adicione aqui. Caso contrario ela nao
 * entra no backup nem pode ser restaurada.
 */
export const BACKUP_DATA_TABLES = [
  'law_areas',
  'lawyers',
  'diseases',
  'products',
  'product_diseases',
  'indicators',
  'clients',
  'client_roles',
  'partner_supplier_profiles',
  'partner_payables',
  'shared_custody_waivers',
  'partner_alerts',
  'client_tags',
  'client_relationships',
  'client_interactions',
  'client_documents',
  'contracts',
  'contract_diseases',
  'installments',
  'installment_history',
  'payments',
  'commission_payments',
  'bank_accounts',
  'financial_categories',
  'financial_transactions',
  'processes',
  'process_deadlines',
  'process_deadline_history',
  'process_sync_log',
  'publications',
  'publication_sync_log',
  'document_templates',
  'template_variables',
  'tasks',
  'task_history',
  'kanban_boards',
  'kanban_columns',
  'leads',
  'notifications',
  'birthday_templates',
  'birthday_messages',
  'marketing_logs',
] as const

/** Exportado no ZIP para leitura/DR, mas bloqueado no restore. */
export const BACKUP_EXPORT_ONLY_TABLES = ['users'] as const

/** Ordem usada ao gerar o ZIP. */
export const BACKUP_TABLES: readonly string[] = [
  ...BACKUP_DATA_TABLES,
  ...BACKUP_EXPORT_ONLY_TABLES,
]

/** Allowlist do restore. `users` nao entra: identidade nunca e sobrescrita. */
export const RESTORE_ALLOWED_TABLES = new Set<string>(BACKUP_DATA_TABLES)

/** Ordem de restauracao (pais antes dos filhos). */
export const RESTORE_ORDER = BACKUP_DATA_TABLES

/**
 * Tabelas conhecidas por nao terem coluna `environment`. O generate ainda
 * tenta filtrar e, se o banco recusar a coluna, cai para leitura sem filtro e
 * registra o aviso no manifesto.
 */
export const TABLES_WITHOUT_ENVIRONMENT = new Set<string>([
  'contract_diseases',
  'task_history',
])
