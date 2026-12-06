/**
 * Registro unico de modulos do painel (ordem = ordem do menu lateral).
 * Usado pelas abas de trabalho (WorkspaceTabs) e disponivel para novos modulos:
 * ao criar um modulo, basta adicionar aqui e no menu do Sidebar.
 */
export const MODULE_ORDER: string[] = [
  '/',
  '/clientes',
  '/advogados',
  '/processos',
  '/documentos',
  '/contratos',
  '/contas-a-receber',
  '/fluxo-caixa',
  '/prazos',
  '/calendario',
  '/publicacoes',
  '/notificacoes',
  '/produtos',
  '/indicadores',
  '/leads',
  '/relatorios',
  '/auditoria',
  '/organizacao',
  '/configuracoes',
]

/**
 * Evento disparado pela navegação (Sidebar) quando o usuário escolhe um módulo.
 * As abas de trabalho escutam para abrir a aba mesmo quando a rota já é a
 * atual (ex.: fechar a aba Dashboard estando nela e reabrir pelo menu).
 */
export const WORKSPACE_OPEN_EVENT = 'ij-workspace-open'

export const MODULE_LABELS: Record<string, string> = {
  '/': 'Dashboard',
  '/clientes': 'Clientes',
  '/advogados': 'Advogados',
  '/processos': 'Processos',
  '/documentos': 'Documentos',
  '/contratos': 'Contratos',
  '/contas-a-receber': 'Contas a Receber',
  '/fluxo-caixa': 'Fluxo de Caixa',
  '/prazos': 'Prazos',
  '/calendario': 'Calendário',
  '/publicacoes': 'Publicações',
  '/notificacoes': 'Notificações',
  '/produtos': 'Produtos',
  '/indicadores': 'Indicadores',
  '/leads': 'Gestão de Leads',
  '/relatorios': 'Relatórios',
  '/auditoria': 'Auditoria',
  '/organizacao': 'Usuários & Organizações',
  '/configuracoes': 'Configurações',
  '/usuarios': 'Usuários',
}

/** Reduz uma rota (ex.: /processos/123) ao modulo raiz correspondente. */
export function resolveModulePath(pathname: string): string {
  if (!pathname || pathname === '/') return '/'
  const candidates = MODULE_ORDER.filter((path) => path !== '/').sort(
    (a, b) => b.length - a.length
  )
  const match = candidates.find(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  )
  return match || pathname
}

export function moduleLabel(path: string): string {
  return MODULE_LABELS[path] || path
}
