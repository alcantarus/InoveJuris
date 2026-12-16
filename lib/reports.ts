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
