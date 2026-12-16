// Item 0.4 da Fase 2: aviso honesto de truncamento. Lista que bate no teto
// sem total real não pode fingir completude; KPI calculado sobre amostra é
// rotulado parcial até a paginação real do Lote 5.

export const FINANCIAL_LIST_CAP = 1000

export function truncationMessage(shown: number): string {
  return `Mostrando os primeiros ${shown.toLocaleString('pt-BR')} registros — pode haver mais. Refine a busca ou o período.`
}

export function partialKpiMessage(sample: number): string {
  return `Indicadores parciais: calculados sobre as ${sample.toLocaleString('pt-BR')} movimentações mais recentes — pode haver mais no período.`
}

/** Busca cap+1 linhas; se vier a extra, a lista truncou e ela é descartada. */
export function applyCap<T>(rows: T[] | null | undefined, cap: number): { rows: T[]; truncated: boolean } {
  const all = rows ?? []
  return all.length > cap
    ? { rows: all.slice(0, cap), truncated: true }
    : { rows: all, truncated: false }
}
