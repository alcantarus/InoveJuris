/**
 * Fase 3 — fonte única de verdade das permissões no cliente.
 *
 * Regra:
 *   - na HOMOLOGACAO (usuário logado na empresa demo) o acesso vem do CRUD
 *     (`permissions`, calculado no servidor por `user_permissions_for`);
 *   - em PRODUCAO o comportamento continua nas flags `canAccess*` até a
 *     Fase 3D (dual-read). Assim nenhum acesso de produção muda agora.
 */

/** Rota do menu -> chave CRUD (mesma nomenclatura de `permissions.slug`). */
export const MENU_PERMISSION: Record<string, string> = {
  '/': 'dashboard.read',
  '/clientes': 'clients.read',
  '/advogados': 'lawyers.read',
  '/processos': 'processes.read',
  '/documentos': 'documents.read',
  '/contratos': 'contracts.read',
  '/contas-a-receber': 'receivables.read',
  '/fluxo-caixa': 'cashflow.read',
  '/prazos': 'prazos.read',
  '/calendario': 'calendario.read',
  '/publicacoes': 'publicacoes.read',
  '/produtos': 'products.read',
  '/doencas': 'products.read',
  '/indicadores': 'indicators.read',
  '/leads': 'leads.read',
  '/relatorios': 'reports.read',
  '/auditoria': 'audit.read',
  '/usuarios': 'users.read',
  '/organizacao': 'users.read',
  '/configuracoes': 'settings.read',
}

/** Flag global -> chave CRUD (usada só em produção até a Fase 3D). */
export const FLAG_PERMISSION: Record<string, string> = {
  canAccessDashboard: 'dashboard.read',
  canAccessClients: 'clients.read',
  canAccessLawyers: 'lawyers.read',
  canAccessProcesses: 'processes.read',
  canAccessContracts: 'contracts.read',
  canAccessReceivables: 'receivables.read',
  canAccessCashFlow: 'cashflow.read',
  canAccessProducts: 'products.read',
  canAccessIndicators: 'indicators.read',
  canAccessReports: 'reports.read',
  canAccessPrazos: 'prazos.read',
  canAccessCalendario: 'calendario.read',
  canAccessPublicacoes: 'publicacoes.read',
  canAccessDocuments: 'documents.read',
  canAccessDocTemplates: 'doc_templates.read',
  canAccessDocGeneration: 'doc_generation.create',
  canAccessLeads: 'leads.read',
  canAccessUsers: 'users.read',
  canAccessSettings: 'settings.read',
  canAccessAudit: 'audit.read',
  // Legado: `canAccessFinance` e o nome antigo do mesmo direito de
  // `canAccessReceivables`. Fica por ultimo para nao sobrescrever o canonico.
  canAccessFinance: 'receivables.read',
}

/**
 * Chave CRUD -> flag global (inverso de FLAG_PERMISSION, primeiro vence).
 * Mantem `receivables.read -> canAccessReceivables`, nao o alias antigo.
 */
export const PERMISSION_FLAG: Record<string, string> = Object.entries(FLAG_PERMISSION).reduce(
  (acc, [flag, slug]) => {
    if (!acc[slug]) acc[slug] = flag
    return acc
  },
  {} as Record<string, string>
)

/**
 * Escrita administrativa -> flag de modulo (ponte ate o Lote 3 da Fase 3D).
 *
 * Em producao o RBAC ainda e coarse: quem tem acesso ao modulo administra.
 * Sem esta ponte, `users.create`/`members.manage`/`settings.update` nao teriam
 * flag e o servidor passaria a negar tudo (fail-closed) antes do switch.
 * Na homologacao o CRUD granular continua sendo a fonte de verdade.
 */
export const ADMIN_WRITE_FLAG: Record<string, string> = {
  'users.create': 'canAccessUsers',
  'users.update': 'canAccessUsers',
  'users.delete': 'canAccessUsers',
  'members.manage': 'canAccessUsers',
  'settings.update': 'canAccessSettings',
  'backup.create': 'canAccessSettings',
  // Documentos: em produção o módulo libera a escrita até o Lote 3, como já
  // acontecia com as abas. Em homologação vale o CRUD granular (documents.*).
  'documents.create': 'canAccessDocuments',
  'documents.update': 'canAccessDocuments',
  'documents.delete': 'canAccessDocuments',
}

/** Avalia a permissão pelas flags antigas (produção). */
export function canFromFlags(
  user: Record<string, unknown> | null | undefined,
  slug: string
): boolean {
  if (!user) return false
  if (user.is_superadmin === true) return true
  const flag = PERMISSION_FLAG[slug] ?? ADMIN_WRITE_FLAG[slug]
  return flag ? user[flag] === true : false
}
