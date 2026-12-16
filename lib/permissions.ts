/**
 * Mapa de permissões do cliente.
 *
 * Desde o Lote 7 (07/12/2026) o CRUD (`permissions.slug`) é a única fonte de
 * decisão: as flags legadas `canAccess*`, a ponte `ADMIN_WRITE_FLAG` e os
 * modos `flags`/`shadow` foram depreciados e removidos.
 */

/** Rota do menu -> chave CRUD (mesma nomenclatura de `permissions.slug`). */
export const MENU_PERMISSION: Record<string, string> = {
  '/': 'dashboard.read',
  '/clientes': 'clients.read',
  '/parceiros': 'clients.read', // Parceiros: clientes, fornecedores e responsáveis usam clients.*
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
  '/indicadores': 'indicators.read', // redirect p/ aba Indicadores de Parceiros
  '/leads': 'leads.read',
  '/relatorios': 'reports.read',
  '/auditoria': 'audit.read',
  '/organizacao': 'users.read',
  '/configuracoes': 'settings.read',
}

