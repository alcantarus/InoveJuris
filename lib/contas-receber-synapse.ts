// Helpers puros do Contas a Receber Synapse (mockup aprovado 16/12/2026).
// Sem número inventado: tudo deriva de parcelas/pagamentos reais escopados.

export type ReceivableFilter = 'hoje' | 'atrasadas' | 'semana' | 'parciais' | 'quitadas' | 'todas'

export interface ReceivableRow {
  id: number
  contract_id?: number | null
  installmentNumber?: number | null
  dueDate?: string | null
  amount?: number | null
  amountPaid?: number | null
  status?: string | null
  is_excess?: boolean | null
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
export const dueDay = (r: ReceivableRow) => String(r.dueDate || '').slice(0, 10)

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00`)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Atrasada de verdade: aberta, vencida e contrato não cancelado. Prorrogada não atrasa. */
export function isOverdue(r: ReceivableRow, today: string): boolean {
  if (!isOpenInstallment(r)) return false
  if (['prorrogada', 'prorrogado'].includes(normStatus(r.status))) return false
  if (normStatus(r.contracts?.status) === 'cancelado') return false
  const due = dueDay(r)
  return Boolean(due) && due < today && installmentBalance(r) > 0.005
}

export function matchesFilter(r: ReceivableRow, filter: ReceivableFilter, today: string): boolean {
  const due = dueDay(r)
  switch (filter) {
    case 'hoje': return isOpenInstallment(r) && due === today
    case 'atrasadas': return isOverdue(r, today)
    case 'semana': return isOpenInstallment(r) && due >= today && due <= addDays(today, 7)
    case 'parciais': return normStatus(r.status) === 'parcial'
    case 'quitadas': return isPaidInstallment(r)
    default: return normStatus(r.status) !== 'reabsorvida' && normStatus(r.status) !== 'cancelada'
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
    if (!isOpenInstallment(r) || normStatus(r.contracts?.status) === 'cancelado') continue
    const bal = installmentBalance(r)
    const due = dueDay(r)
    if (due === today) { s.hoje += bal; s.filaHojeQtd += 1 }
    if (due >= today && due <= addDays(today, 7)) s.semana += bal
    if (due >= today && due <= monthEnd) s.mes += bal
    if (due > today && due <= addDays(today, 30)) {
      s.previstas30d += bal
      const diff = Math.floor((Date.parse(due) - Date.parse(today)) / 86400000)
      s.previstasSemanas[Math.min(3, Math.floor((diff - 1) / 7))] += bal
    }
    if (isOverdue(r, today)) {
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
    .filter((r) => isOverdue(r, today) || (isOpenInstallment(r) && dueDay(r) === today))
    .sort((a, b) => dueDay(a).localeCompare(dueDay(b)) || installmentBalance(b) - installmentBalance(a))
    .slice(0, limit)
}

/**
 * Prévia da comissão do indicador sobre um recebimento.
 * Regra de Al: excedente não gera comissão; comissão segue o contrato
 * (percentual sobre o valor recebido aplicado, nunca sobre o excedente).
 */
export function commissionPreview(
  row: ReceivableRow, receivedAmount: number,
): { indicatorName: string | null; percent: number; value: number } | null {
  const percent = Number(row.contracts?.commissionPercent || 0)
  const indicatorName = row.contracts?.indicators?.name ?? null
  if (!indicatorName || percent <= 0) return null
  const applied = Math.min(Math.max(0, receivedAmount), installmentBalance(row))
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

export function receivablesCsv(rows: ReceivableRow[], formatMoney: (v: number) => string): string {
  const head = ['Cliente', 'Parcela', 'Vencimento', 'Valor', 'Pago', 'Saldo', 'Situação']
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = rows.map((r) => [
    esc(r.contracts?.clients?.name || ''),
    r.installmentNumber ?? '',
    dueDay(r),
    formatMoney(Number(r.amount || 0)),
    formatMoney(Number(r.amountPaid || 0)),
    formatMoney(installmentBalance(r)),
    esc(r.status || ''),
  ].join(';'))
  return ['\uFEFF' + head.join(';'), ...lines].join('\n')
}
