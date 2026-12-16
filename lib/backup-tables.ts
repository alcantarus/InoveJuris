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
 * - tokens de link publico: client_onboarding_tokens, indicator_tokens;
 * - acesso por area/auditoria/idempotencia: organization_member_area_*,
 *   partner_vault_audit, partner_access_audit, app_idempotency_keys
 *   (concessao e trilha nao voltam por ZIP; ver BACKUP_NOT_RESTORED).
 *
 * M8 (auditoria 16/12/2026): GPS (contract_gps_*), Acervo (files,
 * document_template_versions, template_variable_bindings,
 * generated_documents) e Cofre (partner_area_field_defs/values) entraram
 * na lista — antes o restore nao trazia essas tabelas. O ciphertext do
 * cofre NUNCA entra no ZIP legivel (sanitizeBackupRows remove
 * ciphertext/iv/tag): volta a estrutura e os valores normais/sensiveis,
 * o segredo cifrado e recadastrado/revelado pelo Cofre auditado.
 *
 * Ao criar uma tabela de dominio nova, adicione aqui. Caso contrario ela nao
 * entra no backup nem pode ser restaurada.
 */
import {
  TABLES_WITHOUT_ENVIRONMENT as TENANT_TABLES_WITHOUT_ENVIRONMENT,
  tenantScopeKind,
  type TenantScopeKind,
} from './tenant-scope'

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
  'partner_area_field_defs',
  'partner_area_values',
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
  'contract_gps_guides',
  'contract_gps_movements',
  'contract_gps_events',
  'contract_expenses',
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
  'files',
  'document_template_versions',
  'template_variable_bindings',
  'generated_documents',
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

/**
 * Escopo de cada tabela do backup (environment + organization), da mesma
 * classificacao do Proxy (lib/tenant-scope.ts). Generate filtra e restore
 * forca/conferere por esta classificacao — nunca por fallback sem escopo:
 * - 'organization': filtra/forca environment E organization_id;
 * - 'environment-pending-organization': filtra/forca environment; a coluna
 *   organization_id ainda nao e confirmada, entao nao e inventada na
 *   escrita, mas linha/existente com organization_id divergente e recusada;
 * - 'global' (contract_diseases, juncao sem colunas de escopo): o escopo vem
 *   do pai (contracts) — generate/restore conferem o pai, nunca leem/gravam
 *   a juncao inteira sem filtro.
 */
export function backupTableScope(table: string): TenantScopeKind {
  return tenantScopeKind(table)
}

/** Tabelas-juncao sem escopo proprio: escopo conferido pelo pai. */
export const BACKUP_PARENT_SCOPED_TABLES: Record<
  string,
  { parentTable: string; foreignKey: string }
> = {
  contract_diseases: { parentTable: 'contracts', foreignKey: 'contract_id' },
  task_history: { parentTable: 'tasks', foreignKey: 'task_id' },
}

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
 * Tabelas conhecidas por nao terem coluna `environment` (classificacao de
 * lib/tenant-scope.ts). M8: o generate NAO cai mais para leitura sem filtro
 * quando a coluna de escopo falta — tabela escopada sem a coluna vira erro
 * da tabela no manifesto (fail-closed), nunca dado de outro tenant no ZIP.
 */
export const TABLES_WITHOUT_ENVIRONMENT = new Set<string>(
  TENANT_TABLES_WITHOUT_ENVIRONMENT
)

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
  // Segredo do Cofre: nem o ciphertext trafega no ZIP legivel (a chave
  // mestra nao vai junto, mas ciphertext exportado e superficie a toa).
  // No restore, a ausencia preserva o ciphertext existente (upsert so
  // grava as colunas enviadas); linha nova nasce sem segredo.
  partner_area_values: ['ciphertext', 'iv', 'tag'],
}

/**
 * Padrão de nome de coluna que nunca entra em exportação legível nem volta
 * no restore. M8: o padrão antigo não pegava `senha*` (senha_inss,
 * senhaMeuInss), `api_key`/`apiKey` nem chave PIX (`pix_key`/`chave_pix`),
 * que iam no ZIP. A comparação é por segmento (snake_case e camelCase
 * viram segmentos), para não apagar coluna inocente como `secretaria`
 * ou `author`.
 */
const SECRET_SEGMENTS = new Set([
  'senha', 'password', 'passwd', 'pwd', 'secret', 'segredo',
  'token', 'hash', 'credential', 'credentials', 'credencial',
  'ciphertext',
])
const SECRET_SEGMENT_PAIRS = new Set([
  'api_key', 'apikey', 'private_key', 'access_key', 'secret_key',
  'pix_key', 'chave_pix', 'mfa_secret',
])

function columnSegments(column: string): string[] {
  return column
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

export function isBackupForbiddenColumn(table: string, column: string): boolean {
  if (BACKUP_FORBIDDEN_COLUMNS[table]?.includes(column)) return true
  const segments = columnSegments(column)
  if (segments.some((segment) => SECRET_SEGMENTS.has(segment))) return true
  for (let i = 0; i + 1 < segments.length; i += 1) {
    if (SECRET_SEGMENT_PAIRS.has(`${segments[i]}_${segments[i + 1]}`)) return true
  }
  // apiKey/apikey colado, sem separador nem camelCase detectavel.
  const joined = segments.join('')
  return joined === 'apikey' || joined.endsWith('apikey')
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
  'senha do Meu INSS e segredos do Cofre por área (volta a estrutura dos campos e os valores normais; o segredo cifrado não vai no ZIP)',
  'acesso por área jurídica (organization_member_area_*) e trilhas de auditoria do cofre/parceiros',
  'configurações e segredos de integração (system_settings: SMTP, tokens OAuth)',
  'tokens de link público (portal do indicador, onboarding)',
  'auditoria e sessões',
] as const

export const BACKUP_NOT_RESTORED_NOTICE =
  'Este backup guarda os dados do escritório (clientes, contratos, processos, financeiro etc.), ' +
  'sem senhas, sem segredo de MFA e sem a senha do Meu INSS. Ele NÃO reconstrói organizações nem ' +
  'acessos: restaurar o ZIP não recria usuários, permissões ou convites — isso é refeito à parte, ' +
  'pela tela de Organização/Acessos. Para recuperação completa do banco, use o backup cifrado do agente local.'
