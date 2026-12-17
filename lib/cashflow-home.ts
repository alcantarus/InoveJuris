// Fase 2 itens 1.1+1.2 — KPI do Fluxo de Caixa vindo do banco
// (app_cashflow_home), sem teto de 100 transações, e regra única de
// previstas (próximos 30 dias) nas três telas: Fluxo, Contas a Receber
// e dashboard.
import { countableBalance, type InstallmentRow } from './contratos-synapse'

export const FORECAST_STATUSES = ['Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado'] as const
const FORECAST_STATUS_NORM = ['aberto', 'aberta', 'parcial', 'atrasada', 'atrasado', 'prorrogada', 'prorrogado', 'estornado', 'estornada']

export interface CashflowDayPoint {
  date: string
  entradas: number
  saidas: number
}

export interface CashflowHome {
  saldoTotal: number
  entradasMes: number
  saidasMes: number
  maiorSaidaMes: number
  receitasPrevistas30d: number
  saidasPrevistas30d: number
  serie30d: CashflowDayPoint[]
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Normaliza o jsonb da RPC; null quando a resposta não é utilizável. */
export function parseCashflowHome(data: unknown): CashflowHome | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d.success === false) return null
  const serie = Array.isArray(d.serie_30d) ? d.serie_30d : []
  return {
    saldoTotal: num(d.saldo_total),
    entradasMes: num(d.entradas_mes),
    saidasMes: num(d.saidas_mes),
    maiorSaidaMes: num(d.maior_saida_mes),
    receitasPrevistas30d: num(d.receitas_previstas_30d),
    saidasPrevistas30d: num(d.saidas_previstas_30d),
    serie30d: serie
      .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
      .map((p) => ({ date: String(p.date ?? ''), entradas: num(p.entradas), saidas: num(p.saidas) }))
      .filter((p) => p.date !== ''),
  }
}

/**
 * Saldo previsto de uma parcela na regra única: status elegível, fora
 * contrato Cancelado, nunca negativo (excedente não vira previsão
 * negativa). Usado onde o cálculo ainda é no navegador (dashboard e
 * degradação honesta sem a RPC aplicada).
 */
export function forecastInstallmentBalance(
  installment: { status?: string | null; amount?: unknown; amountPaid?: unknown },
  contractStatus?: string | null,
): number {
  if (!FORECAST_STATUS_NORM.includes(String(installment.status ?? '').trim().toLowerCase())) return 0
  if (String(contractStatus ?? '').trim().toLowerCase() === 'cancelado') return 0
  return Math.max(0, num(installment.amount) - num(installment.amountPaid))
}

/**
 * Saldos previstos com contexto da árvore residual (1 -> 1.1 -> 1.1.1):
 * só a folha ativa conta (countableBalance). Mãe Quitado desdobrada já
 * sai pelo status; mãe Parcial pré-saneamento com filhas e irmã
 * superada contam zero, sem duplicar a previsão. Linhas precisam
 * trazer id, contract_id, parent_installment_id, installment_path e
 * is_excess quando existirem.
 */
export function forecastInstallmentBalances<T extends {
  id?: number | null; contract_id?: number | null; status?: string | null
  amount?: number | null; amountPaid?: number | null
  parent_installment_id?: number | null; installment_path?: string | null
  is_excess?: boolean | null; kind?: string | null; type?: string | null
  installmentNumber?: number | null; dueDate?: string | null
}>(rows: T[], contractStatusOf?: (row: T) => string | null | undefined): Map<number, number> {
  const out = new Map<number, number>()
  for (const r of rows || []) {
    if (r.id == null) continue
    const cancelled = String(contractStatusOf?.(r) ?? '').trim().toLowerCase() === 'cancelado'
    const eligible = FORECAST_STATUS_NORM.includes(
      String(r.status ?? '').trim().toLowerCase())
    out.set(Number(r.id), cancelled || !eligible
      ? 0
      : countableBalance(rows as InstallmentRow[], r as InstallmentRow))
  }
  return out
}

export const CASHFLOW_HOME_UNAVAILABLE_MESSAGE =
  'Os indicadores do caixa estão parciais: a função app_cashflow_home ainda não foi aplicada no banco (SQL da Fase 2, Lote 1). Os valores abaixo somam só as transações exibidas.'

/**
 * Distingue função ausente de erro de chamada/recusa da função: o banner
 * não pode dizer "não aplicada" quando ela existe e recusou por escopo
 * ou permissão (success:false) ou a chamada falhou por outro motivo.
 */
export function cashflowHomeErrorMessage(error: any, data: unknown): string {
  const code = String(error?.code || '')
  const message = String(error?.message || '')
  if (code === 'PGRST202' || code === '42883' || /could not find the function|function .* does not exist/i.test(message)) {
    return CASHFLOW_HOME_UNAVAILABLE_MESSAGE
  }
  const recusado = data && typeof data === 'object' && (data as any).success === false
    ? String((data as any).error || '')
    : ''
  const motivo = recusado || message
  return `Os indicadores do caixa estão parciais: a consulta ao banco falhou${motivo ? ` (${motivo})` : ''}. Os valores abaixo somam só as transações exibidas.`
}

export interface AccountBalance {
  accountId: number
  previousBalance: number
  periodIncome: number
  periodExpense: number
  finalBalance: number
}

export function parseAccountBalances(data: unknown): AccountBalance[] | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d.success === false || !Array.isArray(d.accounts)) return null
  return d.accounts
    .filter((a): a is Record<string, unknown> => !!a && typeof a === 'object')
    .map((a) => ({
      accountId: num(a.account_id),
      previousBalance: num(a.previous_balance),
      periodIncome: num(a.period_income),
      periodExpense: num(a.period_expense),
      finalBalance: num(a.final_balance),
    }))
}

export function parseCategoryTotals(data: unknown): Record<number, number> | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (d.success === false || !Array.isArray(d.categories)) return null
  const totals: Record<number, number> = {}
  for (const c of d.categories) {
    if (c && typeof c === 'object') {
      const row = c as Record<string, unknown>
      totals[num(row.category_id)] = num(row.total)
    }
  }
  return totals
}

/** Série de saldo acumulado a partir da série diária e do saldo atual. */
export function cumulativeBalanceSeries(
  serie: CashflowDayPoint[],
  saldoAtual: number,
): Array<CashflowDayPoint & { saldo: number }> {
  const totalMovido = serie.reduce((acc, p) => acc + p.entradas - p.saidas, 0)
  let saldo = saldoAtual - totalMovido
  return serie.map((p) => {
    saldo += p.entradas - p.saidas
    return { ...p, saldo }
  })
}

/** Saldo após cada lançamento, andando do saldo atual para trás (lista desc). */
export function runningBalancesDesc<T extends { type?: string | null; amount?: unknown }>(
  rowsDesc: T[],
  saldoAtual: number,
): Array<T & { saldoApos: number }> {
  let saldo = saldoAtual
  return rowsDesc.map((row) => {
    const saldoApos = saldo
    const valor = Math.abs(num(row.amount))
    saldo += row.type === 'income' || row.type === 'entrada' ? -valor : valor
    return { ...row, saldoApos }
  })
}

/** CSV pt-BR com ponto e vírgula, escapando aspas. */
export function toCsv(headers: string[], rows: Array<Array<string | number>>): string {
  const cell = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`
  return [headers.map(cell).join(';'), ...rows.map((r) => r.map(cell).join(';'))].join('\r\n')
}
