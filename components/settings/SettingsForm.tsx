'use client'

import React from 'react'
import { type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

// Padrão visual SYNAPSE dos formulários de configuração: seções em card com
// chip de ícone em gradiente azul → ciano, labels em caixa alta, inputs com
// foco azul suave e rodapé fixo de ações.
export const SETTINGS_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
export const SETTINGS_INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
export const SETTINGS_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
export const SETTINGS_SECONDARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'
export const SETTINGS_PRIMARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'
export const SETTINGS_FOOTER =
  'sticky bottom-0 z-10 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 py-3 backdrop-blur sm:py-4'
export const SETTINGS_MODAL_HEADER =
  'flex items-start justify-between gap-4 border-b border-slate-100 p-5 sm:p-6'

export function FormSection({
  title,
  icon: Icon,
  children,
  className,
}: {
  title: string
  icon: LucideIcon
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn('rounded-2xl border border-[#e3e8f2] bg-white p-4', className)}>
      <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
        <span className={SETTINGS_SECTION_ICON}>
          <Icon size={16} />
        </span>
        <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

export function ModalFooter({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return <div className={cn(SETTINGS_FOOTER, className)}>{children}</div>
}
