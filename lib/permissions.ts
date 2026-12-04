/**
 * Compatibilidade das permissões legadas no cliente.
 *
 * Regra atual:
 *   - na HOMOLOGACAO (empresa demo) e em producao no modo `crud`, o acesso
 *     vem do CRUD (`permissions`, calculado no servidor);
 *   - em producao nos modos `flags`/`shadow`, continuam valendo as flags
 *     `canAccess*` definidas abaixo.
 *
 * `PERMISSION_FLAG` e `ADMIN_WRITE_FLAG` permanecem como legado/depreciacao
 * ate o encerramento do Lote 3; nao devem voltar a ser fonte unica.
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
  '/doencas': 'diseases.read',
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
 * Chave CRUD sem flag propria -> flag do modulo (ponte ate o Lote 3 da Fase 3D).
 *
 * Em producao o RBAC ainda e coarse: quem tem acesso ao modulo administra.
 * Sem esta ponte, `users.create`/`members.manage`/`settings.update` e as
 * escritas de publicacoes/processos nao teriam flag e o servidor passaria a
 * negar tudo (fail-closed) antes do switch. Inclui tambem `tasks.*`, que vive
 * no dashboard. Na homologacao o CRUD granular continua sendo a fonte de
 * verdade.
 */
export const ADMIN_WRITE_FLAG: Record<string, string> = {
  'users.create': 'canAccessUsers',
  'users.update': 'canAccessUsers',
  'users.delete': 'canAccessUsers',
  'members.manage': 'canAccessUsers',
  'settings.update': 'canAccessSettings',
  'backup.create': 'canAccessSettings',
  'backup.restore': 'canAccessSettings',
  // Documentos: em produção o módulo libera a escrita até o Lote 3, como já
  // acontecia com as abas. Em homologação vale o CRUD granular (documents.*).
  'documents.create': 'canAccessDocuments',
  'documents.update': 'canAccessDocuments',
  'documents.delete': 'canAccessDocuments',
  // Modelos de documento: chaves granulares de templates (Lote 3 reauditoria).
  'doc_templates.create': 'canAccessDocTemplates',
  'doc_templates.update': 'canAccessDocTemplates',
  'doc_templates.delete': 'canAccessDocTemplates',
  // Lote 3: rotas que passaram a exigir a chave de escrita (sync de
  // publicações e sync de processos). Em `flags` a ponte mantém o RBAC
  // grosso por módulo; em `crud` vale a chave granular.
  'processes.update': 'canAccessProcesses',
  'publicacoes.create': 'canAccessPublicacoes',
  'publicacoes.update': 'canAccessPublicacoes',
  'audit.delete': 'canAccessAudit',
  // `tasks.*` vive no dashboard (kanban/tarefas). Sem flag própria, a ponte
  // usa `canAccessDashboard` até o encerramento do Lote 3.
  'tasks.read': 'canAccessDashboard',
  'tasks.create': 'canAccessDashboard',
  'tasks.update': 'canAccessDashboard',
  'tasks.delete': 'canAccessDashboard',
  // Reauditoria Lote 3: chaves faltantes com ponte por módulo em flags mode.
  'products.delete': 'canAccessProducts',
  'diseases.read': 'canAccessProducts',
  'diseases.create': 'canAccessProducts',
  'diseases.update': 'canAccessProducts',
  'diseases.delete': 'canAccessProducts',
  'indicators.create': 'canAccessIndicators',
  'indicators.update': 'canAccessIndicators',
  'indicators.delete': 'canAccessIndicators',
  'prazos.delete': 'canAccessPrazos',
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
