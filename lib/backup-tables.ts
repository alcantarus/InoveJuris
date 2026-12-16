/**
 * Tabelas de dados que entram no backup e podem ser restauradas.
 *
 * A ordem e a ordem de restauracao: pais antes dos filhos, para respeitar as
 * chaves estrangeiras. E a unica fonte de verdade — generate e restore usam
 * esta mesma lista para nao divergirem.
 *
 * Ficam FORA de proposito:
 * - identidade/credenciais: users (exportado apenas para leitura, só com a
 *   allowlist BACKUP_USER_SAFE_COLUMNS — sem hash/MFA — e nunca restaurado),
 *   user_sessions, login_challenges, trusted_devices;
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

/**
 * Contenção Fase 0 (16/12/2026): o ZIP de backup NÃO carrega segredo de acesso.
 *
 * Antes, `users` ia inteira (hash de senha em `password`, `mfa_secret` em
 * claro) e `clients` ia com a senha do Meu INSS em texto puro: quem pegasse o
 * ZIP clonava login + segundo fator + senha INSS de todo mundo. Agora:
 * - `users` exporta só a allowlist abaixo (leitura/DR, nunca restaurado);
 * - `clients` exporta sem `inssPassword` (a senha mora no Cofre auditado);
 * - qualquer coluna com cara de segredo (password/secret/hash/token) é
 *   removida de qualquer tabela, na exportação E no restore — um ZIP antigo
 *   restaurado não reintroduz segredo nem sobrescreve o legado já limpo.
 *
 * O backup cifrado do agente local/cofre (.dump.enc) é outro fluxo, de DR
 * completo e criptografado; este ZIP é exportação legível e por isso sanitizada.
 */

/** Allowlist de `users` no ZIP: identidade legível, nenhum segredo de acesso. */
export const BACKUP_USER_SAFE_COLUMNS = [
  'id', 'name', 'email', 'expiration_date', 'created_by', 'updated_by', 'created_at',
  'environment', 'is_superadmin', 'organization_id', 'mfa_required', 'mfa_enabled',
  'mfa_confirmed_at', 'max_concurrent_sessions', 'is_shared_account',
] as const

/** Colunas proibidas por tabela, mesmo que um dia saiam do padrão de nome. */
export const BACKUP_FORBIDDEN_COLUMNS: Record<string, readonly string[]> = {
  users: ['password', 'mfa_secret', 'auth_id'],
  clients: ['inssPassword'],
}

/** Padrão de nome de coluna que nunca entra em exportação legível nem volta no restore. */
const SECRET_COLUMN_PATTERN = /password|secret|_hash$|^hash_|_token$|^token$/i

export function isBackupForbiddenColumn(table: string, column: string): boolean {
  if (BACKUP_FORBIDDEN_COLUMNS[table]?.includes(column)) return true
  return SECRET_COLUMN_PATTERN.test(column)
}

/**
 * Sanitiza linhas para exportação/restauração. `users` é allowlist estrita
 * (coluna nova de segredo não vaza por esquecimento); nas demais tabelas,
 * remove as colunas proibidas e preserva o resto (restore continua completo).
 * Retorna também quantas colunas foram removidas, para aviso/manifesto.
 */
export function sanitizeBackupRows(
  table: string,
  rows: Record<string, unknown>[],
): { rows: Record<string, unknown>[]; removedColumns: string[] } {
  const removed = new Set<string>()
  const sanitized = rows.map((row) => {
    const copy: Record<string, unknown> = {}
    for (const [column, value] of Object.entries(row)) {
      const allowed = table === 'users'
        ? (BACKUP_USER_SAFE_COLUMNS as readonly string[]).includes(column)
        : !isBackupForbiddenColumn(table, column)
      if (allowed) copy[column] = value
      else removed.add(column)
    }
    return copy
  })
  return { rows: sanitized, removedColumns: [...removed].sort() }
}

/**
 * O que este backup NÃO reconstrói — mostrado na tela, no manifesto do ZIP e
 * na resposta do restore, para ninguém descobrir na hora do desastre.
 */
export const BACKUP_NOT_RESTORED = [
  'organizações (organizations) e vínculos usuário↔organização (user_organizations)',
  'acessos: usuários, senhas, MFA, papéis/permissões e convites — ninguém volta a logar só com este ZIP',
  'senha do Meu INSS e segredos do Cofre por área',
  'configurações e segredos de integração (system_settings: SMTP, tokens OAuth)',
  'tokens de link público (portal do indicador, onboarding)',
  'auditoria e sessões',
] as const

export const BACKUP_NOT_RESTORED_NOTICE =
  'Este backup guarda os dados do escritório (clientes, contratos, processos, financeiro etc.), ' +
  'sem senhas, sem segredo de MFA e sem a senha do Meu INSS. Ele NÃO reconstrói organizações nem ' +
  'acessos: restaurar o ZIP não recria usuários, permissões ou convites — isso é refeito à parte, ' +
  'pela tela de Organização/Acessos. Para recuperação completa do banco, use o backup cifrado do agente local.'
