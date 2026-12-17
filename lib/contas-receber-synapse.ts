// Helpers puros do Contas a Receber Synapse (mockup aprovado 16/12/2026).
// Sem número inventado: tudo deriva de parcelas/pagamentos reais escopados.
// Modelo restaurado (Al, 17/12/2026): recebimento parcial desdobra em
// árvore residual 1 -> 1.1 -> 1.1.1; mãe fecha Quitado, só a folha
// ativa conta saldo, entra na fila e recebe/prorroga. A árvore inteira
// aparece em lista/detalhe/extrato/CSV (mãe Desdobrada, saldo na
// folha); Reabsorvida/Cancelada(o) ficam fora. Estorno é por
// pagamento com colapso nível a nível (Desfazer desdobramento).
import {
  canProrrogarInstallment, canReceiveInstallment, canUndoDesdobramento,
  countableBalance, installmentKind, installmentPathLabel, isActiveLeaf,
  isDesdobrada, isLegacyResidualInstallment, isResidualChildInstallment,
  isSupersededSibling, isVisibleInstallment, reversalMode,
  sortInstallmentTree, treeLeafFor, type InstallmentRow,
} from './contratos-synapse'

export {
  canProrrogarInstallment, canReceiveInstallment, canUndoDesdobramento,
  countableBalance, installmentPathLabel, isActiveLeaf, isDesdobrada,
  isLegacyResidualInstallment, isResidualChildInstallment,
  isSupersededSibling, reversalMode, sortInstallmentTree, treeLeafFor,
}
export type ReceivableKind = ReturnType<typeof installmentKind>

export type ReceivableFilter = 'hoje' | 'atrasadas' | 'semana' | 'parciais' | 'quitadas' | 'todas'

export interface ReceivableRow {
  id: number
  contract_id?: number | null
  installmentNumber?: number | null
  dueDate?: string | null
  amount?: number | null
  amountPaid?: number | null
  status?: string | null
  kind?: string | null
  type?: string | null
  is_excess?: boolean | null
  parent_installment_id?: number | null
  installment_path?: string | null
  gps_guide_id?: number | null
  gps_competence?: string | null
  expense_id?: number | null
  expense_type?: string | null
  expense_description?: string | null
  environment?: string | null
  organization_id?: string | null
  contracts?: {
    status?: string | null
    commissionPercent?: number | null
    commissionValue?: number | null
    base_comissao?: number | null
    clients?: { name?: string | null; phone?: string | null } | null
    indicators?: { name?: string | null } | null
  } | null
}

const OPEN = ['aberto', 'aberta', 'parcial', 'atrasada', 'atrasado', 'prorrogada', 'prorrogado', 'estornado', 'estornada']
const CLOSED = ['quitado', 'quitada', 'pago', 'paga']

export const normStatus = (s?: string | null) => String(s ?? '').trim().toLowerCase()
export const isOpenInstallment = (r: ReceivableRow) => OPEN.includes(normStatus(r.status))
export const isPaidInstallment = (r: ReceivableRow) => CLOSED.includes(normStatus(r.status))
export const installmentBalance = (r: ReceivableRow) =>
  Math.max(0, Number(r.amount || 0) - Number(r.amountPaid || 0))

/**
 * Saldo que conta, com o contexto da árvore do contrato: só folha
 * ativa aberta. Sem contexto (linha isolada), a própria linha é o
 * conjunto — mãe desdobrada quitada conta zero pelo status.
 */
export const receivableBalance = (rows: ReceivableRow[], r: ReceivableRow): number =>
  countableBalance((rows && rows.length ? rows : [r]) as InstallmentRow[], r as InstallmentRow)

/** Rótulo da parcela na árvore: "Parcela 1.1.1". */
export const receivableLabel = (r: ReceivableRow): string =>
  `Parcela ${installmentPathLabel(r as InstallmentRow)}`
export const dueDay = (r: ReceivableRow) => String(r.dueDate || '').slice(0, 10)

/** Tipo da parcela: honorários, reembolso GPS, reembolso de despesa ou excedente. */
export const receivableKind = (r: ReceivableRow): ReceivableKind =>
  installmentKind(r as InstallmentRow)

export const RECEIVABLE_KIND_LABEL: Record<ReceivableKind, string> = {
  honorarios: 'Honorários',
  gps: 'Reembolso GPS',
  despesa: 'Reembolso de despesa',
  excedente: 'Excedente',
}
export const receivableKindLabel = (r: ReceivableRow): string =>
  RECEIVABLE_KIND_LABEL[receivableKind(r)]

/** Parcela que aparece na lista/resumo/detalhe e entra nos totais. */
export const isVisibleReceivable = (r: ReceivableRow): boolean =>
  isVisibleInstallment(r as InstallmentRow)
export const visibleReceivables = (rows: ReceivableRow[]): ReceivableRow[] =>
  (rows || []).filter(isVisibleReceivable)

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Atrasada de verdade: aberta, vencida e contrato não cancelado. Prorrogada não atrasa. */
export function isOverdue(r: ReceivableRow, today: string, rows?: ReceivableRow[]): boolean {
  if (!isVisibleReceivable(r)) return false
  if (['prorrogada', 'prorrogado'].includes(normStatus(r.status))) return false
  if (normStatus(r.contracts?.status) === 'cancelado') return false
  const due = dueDay(r)
  return Boolean(due) && due < today && receivableBalance(rows || [r], r) > 0.005
}

export function matchesFilter(
  r: ReceivableRow, filter: ReceivableFilter, today: string, rows?: ReceivableRow[],
): boolean {
  if (!isVisibleReceivable(r)) return false
  const ctx = rows && rows.length ? rows : [r]
  const due = dueDay(r)
  const folhaComSaldo = receivableBalance(ctx, r) > 0.005
  switch (filter) {
    // Hoje/semana/fila: só a folha ativa com saldo — mãe desdobrada e
    // irmã superada pré-saneamento não duplicam a cobrança.
    case 'hoje': return folhaComSaldo && due === today
    case 'atrasadas': return isOverdue(r, today, ctx)
    case 'semana': return folhaComSaldo && due >= today && due <= addDays(today, 7)
    // Parciais: árvores em desdobramento (mãe/nós/folha residual) e
    // parcela Parcial legada ainda sem filha.
    case 'parciais': return normStatus(r.status) === 'parcial' ||
      isResidualChildInstallment(r as InstallmentRow) ||
      isDesdobrada(ctx as InstallmentRow[], r as InstallmentRow)
    case 'quitadas': return isPaidInstallment(r)
    default: return true
  }
}

export interface ReceivablesSummary {
  hoje: number; semana: number; mes: number; atrasadas: number; atrasadasQtd: number
  previstas30d: number; previstasSemanas: number[]; maiorAtrasoDias: number
  filaHojeQtd: number
}

export function summarizeReceivables(rows: ReceivableRow[], today: string): ReceivablesSummary {
  const monthEnd = `${today.slice(0, 8)}${new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate()}`
  const s: ReceivablesSummary = {
    hoje: 0, semana: 0, mes: 0, atrasadas: 0, atrasadasQtd: 0,
    previstas30d: 0, previstasSemanas: [0, 0, 0, 0], maiorAtrasoDias: 0, filaHojeQtd: 0,
  }
  for (const r of rows) {
    if (!isVisibleReceivable(r)) continue
    if (normStatus(r.contracts?.status) === 'cancelado') continue
    const bal = receivableBalance(rows, r)
    if (bal <= 0.005) continue
    const due = dueDay(r)
    if (due === today) { s.hoje += bal; s.filaHojeQtd += 1 }
    if (due >= today && due <= addDays(today, 7)) s.semana += bal
    if (due >= today && due <= monthEnd) s.mes += bal
    if (due > today && due <= addDays(today, 30)) {
      s.previstas30d += bal
      const diff = Math.floor((Date.parse(due) - Date.parse(today)) / 86400000)
      s.previstasSemanas[Math.min(3, Math.floor((diff - 1) / 7))] += bal
    }
    if (isOverdue(r, today, rows)) {
      s.atrasadas += bal; s.atrasadasQtd += 1
      const days = Math.floor((Date.parse(today) - Date.parse(due)) / 86400000)
      s.maiorAtrasoDias = Math.max(s.maiorAtrasoDias, days)
    }
  }
  return s
}

/** Fila de cobrança do dia: atrasadas primeiro (mais antiga), depois vence hoje. */
export function collectionQueue(rows: ReceivableRow[], today: string, limit = 8): ReceivableRow[] {
  return rows
    .filter((r) => isVisibleReceivable(r) && receivableBalance(rows, r) > 0.005 &&
      (isOverdue(r, today, rows) || dueDay(r) === today))
    .sort((a, b) => dueDay(a).localeCompare(dueDay(b)) ||
      receivableBalance(rows, b) - receivableBalance(rows, a))
    .slice(0, limit)
}

/**
 * Prévia da comissão do indicador sobre um recebimento.
 * Regra de Al: excedente não gera comissão; comissão segue o contrato
 * (percentual sobre o valor recebido aplicado, nunca sobre o excedente).
 */
export function commissionPreview(
  row: ReceivableRow, receivedAmount: number, rows?: ReceivableRow[],
): { indicatorName: string | null; percent: number; value: number } | null {
  // Comissão só sobre honorários: GPS, despesa e excedente nunca geram.
  // Na árvore, só a folha ativa recebe — mãe desdobrada não gera prévia.
  if (receivableKind(row) !== 'honorarios') return null
  const percent = Number(row.contracts?.commissionPercent || 0)
  const indicatorName = row.contracts?.indicators?.name ?? null
  if (!indicatorName || percent <= 0) return null
  const applied = Math.min(Math.max(0, receivedAmount), receivableBalance(rows || [row], row))
  if (applied <= 0.005) return null
  return { indicatorName, percent, value: (applied * percent) / 100 }
}

/** Link de lembrete WhatsApp com mensagem pronta. Sem disparo automático. */
export function whatsappReminderUrl(
  phone: string | null | undefined, clientName: string, amountLabel: string, dueLabel: string,
): string | null {
  const digits = String(phone || '').replace(/\D/g, '')
  if (digits.length < 10) return null
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`
  const first = String(clientName || '').trim().split(/\s+/)[0] || ''
  const text = `Olá${first ? `, ${first}` : ''}! Passando para lembrar da parcela de ${amountLabel} com vencimento em ${dueLabel}. Qualquer dúvida, estamos à disposição.`
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(text)}`
}

export function receivablesCsv(
  rows: ReceivableRow[], formatMoney: (v: number) => string, context?: ReceivableRow[],
): string {
  const head = ['Cliente', 'Parcela', 'Tipo', 'Vencimento', 'Valor', 'Pago', 'Saldo', 'Situação']
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const visible = visibleReceivables(rows)
  const ctx = context && context.length ? visibleReceivables(context) : visible
  const lines = visible.map((r) => {
    const desdobrada = isDesdobrada(ctx as InstallmentRow[], r as InstallmentRow)
    const folha = desdobrada
      ? treeLeafFor(ctx as InstallmentRow[], r as InstallmentRow) : null
    return [
      esc(r.contracts?.clients?.name || ''),
      esc(installmentPathLabel(r as InstallmentRow)),
      esc(receivableKindLabel(r)),
      dueDay(r),
      formatMoney(Number(r.amount || 0)),
      formatMoney(Number(r.amountPaid || 0)),
      // Saldo só na folha ativa; mãe desdobrada exporta zero.
      formatMoney(receivableBalance(ctx, r)),
      esc(desdobrada
        ? `Desdobrada (saldo na ${folha ? installmentPathLabel(folha) : 'folha'})`
        : (r.status || '')),
    ].join(';')
  })
  return ['\uFEFF' + head.join(';'), ...lines].join('\n')
}

/**
 * Extrato de recebimentos de um contrato, escopado por environment +
 * organization da sessão. Regras da árvore residual:
 *  - pagamento de qualquer nó visível entra (mãe 1, nó 1.1, GPS);
 *    Reabsorvida/Cancelada(o) e outra base/organização ficam fora;
 *  - parcela quitada real sem pagamento no histórico ganha lançamento
 *    gerado (legado) pelo valor pago nela — mãe desdobrada quitada
 *    gera o pago dela (500), nunca o amount cheio;
 *  - "Parcelas Pagas" conta parcelas quitadas reais distintas (por
 *    id): no 144 saneado, parcela 1 + 1.1 + GPS = 3, com a folha
 *    1.1.1 aberta fora da contagem.
 */
export interface StatementScope {
  environment: string
  organizationId: string
}

export interface StatementEntry {
  id: string | number
  type: string
  amount: number
  payment_date: string | null
  payment_method: string | null
  financial_categories: { name: string } | null
  installments: ReceivableRow | null
  installment_id: number | null
  isGenerated: boolean
  isReversal: boolean
  kind: ReceivableKind
  kindLabel: string
}

export interface ContractStatement {
  entries: StatementEntry[]
  totalReceived: number
  grossReceived: number
  totalReversed: number
  openBalance: number
  contractTotal: number
  progressPercent: number
  paidInstallmentsCount: number
}

const inScope = (row: any, scope: StatementScope): boolean =>
  String(row?.environment ?? '') === scope.environment &&
  String(row?.organization_id ?? '') === String(scope.organizationId)

/** Parcelas quitadas reais distintas (visíveis, por id). */
export function countPaidInstallments(rows: ReceivableRow[]): number {
  const ids = new Set<string>()
  ;(rows || []).forEach((r, idx) => {
    if (isVisibleReceivable(r) && isPaidInstallment(r)) {
      ids.add(r.id != null ? `id:${r.id}` : `row:${idx}`)
    }
  })
  return ids.size
}

export function buildContractStatement(
  installments: ReceivableRow[],
  payments: any[],
  scope: StatementScope,
): ContractStatement {
  const scoped = (installments || []).filter((i) => inScope(i, scope))
  const visible = scoped.filter(isVisibleReceivable)
  const byId = new Map<number, ReceivableRow>()
  for (const i of visible) if (i.id != null) byId.set(Number(i.id), i)

  const entries: StatementEntry[] = []
  for (const p of payments || []) {
    if (!inScope(p, scope)) continue
    const inst = p?.installment_id != null ? byId.get(Number(p.installment_id)) : undefined
    // Pagamento de reabsorvida/cancelada ou de outra base não entra;
    // pagamento de nó da árvore (mãe, intermediário) é recebimento real.
    if (!inst) continue
    const kind = receivableKind(inst)
    entries.push({
      ...p,
      id: p.id,
      type: String(p.type || 'payment'),
      amount: Number(p.amount || 0),
      payment_date: p.payment_date ?? null,
      payment_method: p.payment_method ?? null,
      financial_categories: p.financial_categories ?? null,
      installments: inst,
      installment_id: Number(p.installment_id),
      isGenerated: false,
      isReversal: normStatus(p.type) === 'reversal',
      kind,
      kindLabel: RECEIVABLE_KIND_LABEL[kind],
    })
  }

  // Parcela quitada real sem pagamento registrado: lançamento gerado do
  // legado pelo amountPaid do nó. Reabsorvida/cancelada nunca ganham
  // esse lançamento porque não estão em `visible`.
  for (const i of visible) {
    if (!isPaidInstallment(i)) continue
    // Mãe desdobrada sem valor pago registrado não inventa recebimento
    // pelo amount cheio: o saldo dela mora na folha.
    if (isDesdobrada(visible as InstallmentRow[], i as InstallmentRow) &&
      Number(i.amountPaid || 0) <= 0.005) continue
    const hasPayment = entries.some(
      (e) => !e.isReversal && e.installment_id != null && Number(e.installment_id) === Number(i.id),
    )
    if (hasPayment) continue
    const kind = receivableKind(i)
    entries.push({
      id: `gen-${i.id}`,
      type: 'payment',
      amount: Number(i.amountPaid || 0) > 0 ? Number(i.amountPaid) : Number(i.amount || 0),
      payment_date: i.dueDate ?? null,
      payment_method: null,
      financial_categories: { name: 'Recebimento (Parcela Quitada)' },
      installments: i,
      installment_id: i.id != null ? Number(i.id) : null,
      isGenerated: true,
      isReversal: false,
      kind,
      kindLabel: RECEIVABLE_KIND_LABEL[kind],
    })
  }

  entries.sort((a, b) =>
    String(b.payment_date || '').localeCompare(String(a.payment_date || '')))

  const grossReceived = entries.filter((e) => !e.isReversal)
    .reduce((acc, e) => acc + Number(e.amount || 0), 0)
  const totalReversed = entries.filter((e) => e.isReversal)
    .reduce((acc, e) => acc + Number(e.amount || 0), 0)
  const totalReceived = grossReceived - totalReversed
  // Saldo em aberto só das folhas ativas (árvore residual): mãe/nó
  // desdobrado não duplica. Excedente fora do total do contrato.
  const openBalance = visible.reduce(
    (acc, i) => acc + receivableBalance(visible, i), 0)
  const contractTotal = Math.max(0, totalReceived + openBalance)
  return {
    entries,
    totalReceived,
    grossReceived,
    totalReversed,
    openBalance,
    contractTotal,
    progressPercent: contractTotal > 0.005
      ? Math.min(100, Math.max(0, (totalReceived / contractTotal) * 100)) : 0,
    paidInstallmentsCount: countPaidInstallments(visible),
  }
}
