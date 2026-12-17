// Fase 2 item 3.2 — relatórios que fecham: total e linhas vêm da mesma
// consulta filtrada no banco, então KPI = soma da lista filtrada, sem teto
// silencioso. Sem a função aplicada, a tela mantém a lista antiga rotulada
// como parcial (aviso de truncamento), nunca número errado silencioso.

export interface ReportPage<T = any> {
  rows: T[]
  totalCount: number
  totals: Record<string, number>
}

export function parseReportPage(data: any): ReportPage | null {
  if (!data || typeof data !== 'object' || data.success === false) return null
  const rows = Array.isArray(data.rows) ? data.rows : []
  const totals: Record<string, number> = {}
  if (data.totals && typeof data.totals === 'object') {
    for (const [k, v] of Object.entries(data.totals)) totals[k] = Number(v || 0)
  }
  return { rows, totalCount: Number(data.total_count ?? rows.length), totals }
}

/**
 * Id de conta/categoria vai para o banco EXATAMENTE como veio da lista
 * (UUID). Converter com Number() vira NaN e o filtro some em silêncio —
 * ou estoura 22P02 quando o parâmetro espera outro tipo.
 */
export function idFilterArg(filter: string | null | undefined): string | null {
  return !filter || filter === 'all' ? null : filter
}

export const REPORTS_V2_MISSING_MESSAGE =
  'Relatórios agregados ainda não aplicados no banco (Fase 2 Lote 3). Totais exibidos são parciais até rodar o SQL do lote.'

/**
 * Status reais de parcela ainda em aberto (masculino e feminino, como
 * gravados no banco). É a mesma lista do app_report_a_receber: parcela
 * nesses status, sem excedente e com saldo, entra no A Receber.
 */
export const OPEN_INSTALLMENT_STATUSES = [
  'Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Prorrogado',
  'Estornado', 'Estornada', 'Antecipado', 'Antecipada',
] as const

export type OpenInstallmentStatus = (typeof OPEN_INSTALLMENT_STATUSES)[number]

/**
 * Rótulo do tipo da parcela, igual ao type_label das RPCs:
 * despesa financiada vence o kind (a parcela dela nasce gps_reembolso);
 * sem kind = recebimento avulso, sem parcela.
 */
export function installmentTypeLabel(
  kind: string | null | undefined,
  expenseId?: number | string | null,
): string {
  if (expenseId !== null && expenseId !== undefined && expenseId !== '' && Number(expenseId) !== 0) {
    return 'Despesa financiada'
  }
  switch ((kind || '').trim()) {
    case 'gps_reembolso': return 'Reembolso GPS'
    case 'excedente': return 'Excedente'
    case 'honorarios': return 'Honorários'
    case '': return 'Avulso'
    default: return 'Honorários'
  }
}

/**
 * Chave única de linha de relatório: relatório + fonte/tipo + id +
 * índice. Sem isso, guia/despesa/legado com o mesmo id (e linhas de
 * relatórios diferentes) reaproveitam a linha errada na tela.
 */
export function reportRowKey(report: string, item: any, index: number): string {
  const source = item?.source ?? item?.type_label ?? item?.typeLabel
    ?? item?.kind ?? item?.expense_type ?? 'linha'
  const id = item?.id ?? item?.contract_id ?? 'sem-id'
  return `${report}:${source}:${id}:${index}`
}

/**
 * Mensagem de erro legível em pt-BR, sem vazar detalhe técnico
 * (código SQL, nome de tabela/função, stack) para a tela.
 */
export function reportErrorMessage(error: unknown): string {
  const raw = (
    error instanceof Error ? error.message
    : typeof error === 'string' ? error
    : error && typeof error === 'object'
      ? String((error as any).message || (error as any).error || (error as any).code || '')
      : ''
  ).toLowerCase()
  const code = error && typeof error === 'object' ? String((error as any).code || '') : ''

  if (code === '42501' || raw.includes('reports.read') || raw.includes('sem permissão')
      || raw.includes('permission denied') || raw.includes('não tem permissão')) {
    return 'Você não tem permissão para ver este relatório.'
  }
  if (raw.includes('escopo divergente') || raw.includes('sessão sem')
      || raw.includes('jwt') || raw.includes('not authenticated')
      || raw.includes('unauthorized')) {
    return 'Sua sessão não confere com a organização/ambiente selecionado. Recarregue a página e tente de novo.'
  }
  if (code === 'PGRST202' || code === '42883' || raw.includes('does not exist')
      || raw.includes('schema cache') || raw.includes('could not find the function')
      || raw.includes('indisponível no banco') || raw.includes('rode o sql')) {
    return 'Este relatório ainda não foi atualizado no banco. Rode o SQL de correção dos relatórios e tente de novo.'
  }
  if (raw.includes('timeout') || raw.includes('timed out')) {
    return 'O relatório demorou demais para carregar. Tente de novo em instantes.'
  }
  if (raw.includes('fetch') || raw.includes('network') || raw.includes('failed to fetch')) {
    return 'Não foi possível carregar o relatório. Verifique sua conexão e tente de novo.'
  }
  return 'Não foi possível carregar o relatório. Tente de novo; se continuar, avise o suporte.'
}
