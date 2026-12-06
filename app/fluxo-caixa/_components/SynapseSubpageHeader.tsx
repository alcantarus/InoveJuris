import React from 'react'
import Link from 'next/link'
import { ArrowLeft, LucideIcon } from 'lucide-react'

interface SynapseSubpageHeaderProps {
  /** Nome da subpágina exibido no fim do breadcrumb. */
  page: string
  title: string
  description: string
  icon: LucideIcon
  /** Ação opcional exibida ao lado do h1 (ex.: alternar visibilidade dos valores). */
  action?: React.ReactNode
  /** Ações exibidas à direita do cabeçalho (ex.: novo registro, exportar). */
  actions?: React.ReactNode
}

/**
 * Cabeçalho SYNAPSE das subpáginas de Fluxo de Caixa:
 * breadcrumb curto + bloco de ícone em gradiente azul→ciano + h1 extrabold + subtítulo.
 */
export function SynapseSubpageHeader({ page, title, description, icon: Icon, action, actions }: SynapseSubpageHeaderProps) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:mb-8 md:flex-row md:items-start md:justify-between">
      <div className="min-w-0">
        <div className="mb-3 flex items-center gap-2">
          <Link
            href="/fluxo-caixa"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
            aria-label="Voltar para Fluxo de Caixa"
          >
            <ArrowLeft size={16} />
          </Link>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            <span>InoveJuris</span>
            <span className="text-slate-300">/</span>
            <Link href="/fluxo-caixa" className="transition-colors hover:text-slate-600">Fluxo de Caixa</Link>
            <span className="text-slate-300">/</span>
            <span className="text-slate-500">{page}</span>
          </div>
        </div>
        <div className="mb-1.5 flex items-start gap-3 sm:items-center">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
            <Icon size={21} />
          </div>
          <h1 className="flex flex-wrap items-center gap-2 break-words text-2xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-3xl">
            {title}
            {action}
          </h1>
        </div>
        <p className="text-sm text-slate-500 sm:text-base">{description}</p>
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
          {actions}
        </div>
      ) : null}
    </div>
  )
}
