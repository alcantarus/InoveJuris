'use client'

import React from 'react'
import { formatCurrency } from '@/lib/utils'
import { badges, type ContractRow, type Situacao } from '@/lib/contratos-synapse'

export const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
export const INPUT =
  'min-h-11 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:bg-[#f6faff] disabled:text-slate-400'
export const CARD = 'rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_6px_20px_rgba(20,35,70,.06)]'
export const BTN_GRAD =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45'
export const BTN_GHOST =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm font-bold text-[#16263f] transition hover:bg-[#f6faff] disabled:cursor-not-allowed disabled:opacity-45'
export const BTN_SOFT =
  'inline-flex min-h-11 lg:min-h-10 items-center justify-center gap-1.5 rounded-[10px] bg-[#edf5ff] px-3.5 py-2 text-[13px] font-bold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-45'
export const BTN_DANGER =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45'

export const fmt = (v: number) => formatCurrency(v)
export const fmtDate = (s?: string | null) => {
  const d = String(s || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '—'
  const [y, m, dd] = d.split('-')
  return `${dd}/${m}/${y}`
}

export function CurrencyField({
  value, onChange, disabled, placeholder,
}: {
  value: number; onChange: (v: number) => void; disabled?: boolean; placeholder?: string
}) {
  const [text, setText] = React.useState('')
  React.useEffect(() => {
    setText(value ? value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
  }, [value])
  return (
    <input
      type="text" inputMode="decimal" className={INPUT} value={text} disabled={disabled}
      placeholder={placeholder || '0,00'}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '')
        const num = digits ? Number(digits) / 100 : 0
        setText(digits ? num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
        onChange(num)
      }}
    />
  )
}

const PILL_TONES: Record<string, string> = {
  ativo: 'border-blue-200 bg-blue-50 text-blue-700',
  atrasado: 'border-rose-200 bg-rose-50 text-rose-700',
  quitado: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  cancelado: 'border-slate-300 bg-slate-100 text-slate-500 line-through',
  paga: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  aberta: 'border-blue-200 bg-blue-50 text-blue-700',
  aguardando: 'border-amber-200 bg-amber-50 text-amber-700',
  honorarios: 'border-blue-200 bg-[#edf5ff] text-blue-700',
  gps: 'border-cyan-200 bg-cyan-50 text-cyan-700',
  despesa: 'border-amber-200 bg-amber-50 text-amber-700',
  excedente: 'border-slate-200 bg-slate-50 text-slate-500',
  neutro: 'border-[#e3e8f2] bg-[#f6faff] text-[#6f83a0]',
  warn: 'border-amber-200 bg-amber-50 text-amber-700',
}

export function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full sm:whitespace-nowrap border px-2.5 py-1 text-[11.5px] font-bold ${PILL_TONES[tone] || PILL_TONES.neutro}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  )
}

export function SituacaoPill({ situacao }: { situacao: Situacao }) {
  const label = { ativo: 'Ativo', atrasado: 'Com atraso', quitado: 'Quitado', cancelado: 'Cancelado' }[situacao]
  return <Pill tone={situacao}>{label}</Pill>
}

export function Badges({ contract }: { contract: ContractRow }) {
  const list = badges(contract)
  if (!list.length) return null
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {list.map((b) => (
        <Pill key={b} tone={b.includes('assinatura') ? 'warn' : b.includes('GPS') ? 'gps' : b.includes('Despesa') ? 'despesa' : 'neutro'}>{b}</Pill>
      ))}
    </span>
  )
}

export function Subhead({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <h4 className="mb-3 mt-6 flex flex-wrap items-baseline gap-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#16263f] first:mt-0">
      {children}
      {hint && <span className="text-[11px] font-semibold normal-case tracking-normal text-[#6f83a0]">{hint}</span>}
    </h4>
  )
}

export function Kv({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</div>
      <div className="ij-break mt-0.5 break-words text-sm font-semibold text-[#16263f]">{value}</div>
    </div>
  )
}

export function SumBox({ label, value, hint, destaque }: {
  label: string; value: React.ReactNode; hint?: string; destaque?: boolean
}) {
  return (
    <div className={`min-w-0 rounded-2xl border p-3 sm:p-3.5 ${destaque ? 'border-blue-200 bg-[#edf5ff]' : 'border-[#e3e8f2] bg-[#f9fbfe]'}`}>
      <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</div>
      <div className="mt-1 break-words text-base font-extrabold leading-snug tracking-tight text-[#16263f] sm:text-lg">{value}</div>
      {hint && <div className="mt-0.5 break-words text-[11px] text-[#6f83a0]">{hint}</div>}
    </div>
  )
}

export function Note({ children, warn }: { children: React.ReactNode; warn?: boolean }) {
  return (
    <div className={`ij-break mt-4 rounded-2xl border p-3.5 text-[13px] leading-relaxed ${
      warn ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-[#e3e8f2] bg-[#f6faff] text-[#40597a]'
    }`}>
      {children}
    </div>
  )
}

export function EmptyState({ icon, title, text, action }: {
  icon: React.ReactNode; title: string; text: string; action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center sm:px-6 sm:py-12">
      <span className="grid h-14 w-14 place-items-center rounded-[14px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
        {icon}
      </span>
      <h3 className="mt-4 text-base font-extrabold text-[#16263f]">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-[#6f83a0]">{text}</p>
      {action && <div className="mt-5 flex w-full flex-wrap justify-center gap-2 [&>*]:w-full sm:w-auto sm:[&>*]:w-auto">{action}</div>}
    </div>
  )
}
