import React from 'react'
import Link from 'next/link'
import { motion } from 'motion/react'
import { cn, formatDate, formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { getNextDeadline, getResponsibleName } from '@/lib/processes'
import {
  ArrowUpRight,
  Calendar,
  DollarSign,
  Edit2,
  FileText,
  LockKeyhole,
  RefreshCw,
  Scale,
  Trash2,
  User,
} from 'lucide-react'
import { BtnAcao } from '@/components/BtnAcao'

interface Process {
  id: number
  number: string
  client: string
  court: string
  type: string
  status: string
  last_update?: string
  priority: string
  lawyer_id?: number | null
  responsible_name?: string | null
  lawyers?: any
  history?: any[]
  process_deadlines?: any[]
  case_value?: number
  phase?: string | null
  secret_justice?: boolean
}

interface BentoProcessGridProps {
  processes: Process[]
  onEdit: (p: Process) => void
  onDelete: (id: number) => void
  onSync: (p: Process) => void
  syncingId: number | null
  lawyers: any[]
  isVisible?: (key: string) => boolean
}

export function BentoProcessGrid({ processes, onEdit, onDelete, onSync, syncingId, lawyers, isVisible }: BentoProcessGridProps) {
  usePrivacyVersion()
  const showValues = isVisible ? isVisible('process_all') : true

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 lg:gap-6">
      {processes.length === 0 && (
        <div className="col-span-full rounded-2xl border border-dashed border-[#e3e8f2] bg-white p-10 text-center text-sm text-slate-500">
          Nenhum processo encontrado para os filtros selecionados.
        </div>
      )}
      {processes.map((process, index) => {
        const nextDeadline = getNextDeadline(process)
        const responsible = getResponsibleName(process, lawyers)
        const stages = ['Distribuição', 'Concluso', 'Julgado']
        const currentStage = Math.min(Math.max(process.history?.length || 0, 0), stages.length) - 1

        return (
          <motion.div
            key={process.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            className="flex flex-col rounded-2xl border border-[#e3e8f2] bg-white p-5 shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)] transition-all hover:border-[#cfe2ff] hover:bg-[#f6faff] hover:shadow-lg sm:p-6"
          >
            <div className="mb-4 flex items-start justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className={cn(
                  "shrink-0 rounded-[10px] p-2",
                  process.court === 'INSS' ? "bg-emerald-50 text-emerald-600" : "bg-[#edf5ff] text-blue-600"
                )}>
                  {process.court === 'INSS' ? <FileText size={20} /> : <Scale size={20} />}
                </div>
                <div className="min-w-0">
                  <Link href={`/processos/${process.id}`} className="font-bold text-slate-900 leading-tight hover:text-indigo-600 hover:underline block truncate">
                    {process.number}
                  </Link>
                  <p className="text-xs text-slate-500 truncate">{process.phase || process.court}</p>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className={cn(
                  "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase",
                  process.priority?.toLowerCase() === 'alta' ? "border-rose-200 bg-rose-50 text-rose-700" :
                  process.priority?.toLowerCase() === 'média' ? "border-amber-200 bg-amber-50 text-amber-700" : "border-blue-200 bg-blue-50 text-blue-700"
                )}>
                  {process.priority}
                </span>
                {process.secret_justice && (
                  <span title="Segredo de justiça" className="text-rose-500"><LockKeyhole size={12} /></span>
                )}
              </div>
            </div>

            <div className="mb-6 grid flex-grow grid-cols-1 gap-3">
              <div className="mb-2 flex items-center gap-1">
                {stages.map((stage, i) => (
                  <div key={stage} className={cn(
                    "h-1 flex-1 rounded-full",
                    i <= currentStage ? "bg-gradient-to-r from-blue-600 to-cyan-500" : "bg-slate-200"
                  )} />
                ))}
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-[#e8eef5] bg-[#f6faff] p-2 text-sm text-slate-600">
                <User size={16} className="shrink-0 text-blue-500" />
                <span className="truncate font-medium text-slate-800">{process.client}</span>
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-[#e8eef5] bg-[#f6faff] p-2 text-sm text-slate-600">
                <Scale size={16} className="shrink-0 text-blue-500" />
                <span className="truncate">{responsible}</span>
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-[#e8eef5] bg-[#f6faff] p-2 text-sm text-slate-600">
                <Calendar size={16} className="shrink-0 text-blue-500" />
                <span className="syn-pill truncate border border-slate-200 bg-white text-slate-600">{process.status}</span>
              </div>

              {process.case_value ? (
                <div className="flex items-center justify-between rounded-lg border border-[#e8eef5] bg-[#f6faff] p-2 text-sm text-slate-600">
                  <div className="flex items-center gap-2">
                    <DollarSign size={16} className="text-emerald-500" />
                    <span className="text-xs font-medium uppercase text-slate-400">Valor da Causa</span>
                  </div>
                  <span className="font-bold text-slate-900">{formatCurrency(Number(process.case_value), showValues)}</span>
                </div>
              ) : null}

              {nextDeadline && (
                <div className="mt-2 rounded-xl border border-[#dbeafe] bg-[#f6faff] p-3">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-blue-500">Próximo Prazo</p>
                  <div className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900">
                    <span className="truncate">{nextDeadline.description}</span>
                    <span className="shrink-0">{formatDate(nextDeadline.deadline_date)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-auto flex items-center justify-between border-t border-[#e8eef5] pt-4">
              <div className="flex gap-1">
                <Link
                  href={`/processos/${process.id}`}
                  title="Abrir processo"
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-100 bg-blue-50 px-2 py-1.5 text-xs font-bold text-blue-600 transition-colors hover:bg-blue-100"
                >
                  Abrir <ArrowUpRight size={12} />
                </Link>
                <BtnAcao slug="processes.update" onClick={() => onEdit(process)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-all hover:bg-[#edf5ff] hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40" title="Editar"><Edit2 size={16} /></BtnAcao>
                <BtnAcao slug="processes.delete" onClick={() => onDelete(process.id)} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-all hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40" title="Excluir"><Trash2 size={16} /></BtnAcao>
              </div>
              <button
                onClick={() => onSync(process)}
                disabled={syncingId === process.id}
                className="flex items-center gap-1.5 rounded-lg border border-blue-100 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-600 transition-colors hover:bg-blue-100 disabled:opacity-50"
              >
                <RefreshCw size={12} className={syncingId === process.id ? "animate-spin" : ""} />
                {syncingId === process.id ? '...' : 'Sinc'}
              </button>
            </div>
          </motion.div>
        )
      })}
    </div>
  )
}
