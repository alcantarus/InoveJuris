import type { PortalProcess } from './types'

export const CARD =
  'rounded-2xl border border-slate-200/80 bg-white shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]'

export const EMPTY_STATE =
  'rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center text-xs font-semibold text-slate-400'

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join('')
      .toUpperCase() || 'IJ'
  )
}

export function progressOf(process: PortalProcess): number {
  if (!process.total_commission) return 0
  return Math.min(100, Math.round((process.total_paid / process.total_commission) * 100))
}

const STATUS_CHIP: Record<string, string> = {
  Cancelado: 'bg-rose-50 text-rose-700',
  Estornado: 'bg-rose-100 text-rose-800',
  Quitado: 'bg-emerald-50 text-emerald-700',
  'Concluído': 'bg-emerald-50 text-emerald-700',
  Paga: 'bg-emerald-50 text-emerald-700',
  'Em andamento': 'bg-blue-50 text-blue-700',
  Aberto: 'bg-blue-50 text-blue-700',
  Ativo: 'bg-blue-50 text-blue-700',
  Prorrogado: 'bg-amber-50 text-amber-700',
  Atrasada: 'bg-rose-50 text-rose-700',
  Financiado: 'bg-cyan-50 text-cyan-700',
  'Pro Bono': 'bg-yellow-50 text-yellow-800',
}

export function chipClass(status: string): string {
  return STATUS_CHIP[status] ?? 'bg-slate-100 text-slate-600'
}

export function avatarClass(status: string): string {
  if (status === 'Cancelado' || status === 'Estornado') return 'bg-rose-50 text-rose-700'
  if (status === 'Quitado' || status === 'Concluído' || status === 'Paga') return 'bg-emerald-50 text-emerald-700'
  return 'bg-blue-50 text-blue-700'
}

const shortDateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })
const fullDateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const monthYearFmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })

function toDate(value: string): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function shortDate(value: string): string {
  const date = toDate(value)
  return date ? shortDateFmt.format(date) : '—'
}

export function fullDate(value: string): string {
  const date = toDate(value)
  return date ? fullDateFmt.format(date) : '—'
}

export function monthLabel(value: string): string {
  const date = toDate(value)
  return date ? monthYearFmt.format(date) : 'Sem data'
}

export function monthKey(value: string): string {
  const date = toDate(value)
  if (!date) return 'sem-data'
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function sortPaymentsDesc<T extends { created_at: string }>(payments: T[]): T[] {
  return payments
    .slice()
    .sort((a, b) => (toDate(b.created_at)?.getTime() ?? 0) - (toDate(a.created_at)?.getTime() ?? 0))
}
