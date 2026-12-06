'use client'

import React from 'react'
import Link from 'next/link'
import { ArrowUpRight, CalendarClock, Edit2, ExternalLink, LockKeyhole, RefreshCw, Trash2 } from 'lucide-react'
import { BtnAcao } from '@/components/BtnAcao'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { daysUntilDate, getNextDeadline, getResponsibleName, isActiveProcess } from '@/lib/processes'

interface Process {
  id: number
  number: string
  client: string
  court: string
  type: string
  status: string
  priority: string
  lawyer_id?: number | null
  responsible_name?: string | null
  lawyers?: any
  case_value?: number
  secret_justice?: boolean
  phase?: string | null
  process_deadlines?: any[]
  history?: any[]
}

interface ProcessTableProps {
  processes: Process[]
  lawyers: any[]
  isVisible?: (key: string) => boolean
  syncingId: number | null
  onEdit: (process: Process) => void
  onDelete: (id: number) => void
  onSync: (process: Process) => void
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || '—'
}

function deadlineLabel(process: Process): { text: string; className: string } {
  const next = getNextDeadline(process)
  if (!next) return { text: 'Sem prazo', className: 'text-slate-400' }
  const days = daysUntilDate(next.deadline_date)
  if (days < 0) return { text: `${formatDate(next.deadline_date)} · vencido`, className: 'text-rose-600' }
  if (days === 0) return { text: `${formatDate(next.deadline_date)} · hoje`, className: 'text-amber-600' }
  if (days <= 7) return { text: `${formatDate(next.deadline_date)} · ${days}d`, className: 'text-indigo-600' }
  return { text: formatDate(next.deadline_date), className: 'text-slate-600' }
}

const EMPTY_MESSAGE = 'Nenhum processo encontrado para os filtros selecionados.'

interface ProcessRowData {
  deadline: { text: string; className: string }
  responsible: string
  active: boolean
}

/** Dados derivados usados tanto na tabela quanto nos cards. */
function getRowData(process: Process, lawyers: any[]): ProcessRowData {
  return {
    deadline: deadlineLabel(process),
    responsible: getResponsibleName(process, lawyers),
    active: isActiveProcess(process.status),
  }
}

function StatusBadge({ active, status }: { active: boolean; status: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold',
        active
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
          : 'border-slate-200 bg-slate-100 text-slate-600'
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-emerald-500' : 'bg-slate-400')} />
      {active ? 'Ativo' : status}
    </span>
  )
}

function DeadlineInfo({ deadline, className }: { deadline: ProcessRowData['deadline']; className?: string }) {
  return (
    <div className={cn('flex items-center gap-1.5 font-semibold text-xs', className, deadline.className)}>
      <CalendarClock size={13} /> {deadline.text}
    </div>
  )
}

function ResponsibleInfo({ responsible, clamp = true }: { responsible: string; clamp?: boolean }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[10px] font-bold text-indigo-700">
        {initials(responsible)}
      </span>
      <span className={cn('text-slate-700', clamp && 'line-clamp-1')}>{responsible}</span>
    </div>
  )
}

function MobileField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</p>
      <div className="mt-0.5 min-w-0 break-words text-sm text-slate-700">{children}</div>
    </div>
  )
}

export function ProcessTable({ processes, lawyers, isVisible, syncingId, onEdit, onDelete, onSync }: ProcessTableProps) {
  usePrivacyVersion()
  const showValues = isVisible ? isVisible('process_all') : true

  return (
    <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]">
      {/* Visão desktop */}
      <div className="syn-scroll hidden overflow-x-auto md:block">
        <table className="min-w-[980px] w-full text-left text-sm">
          <thead>
            <tr className="bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] text-[9.5px] uppercase tracking-[0.1em] text-[#6f83a0]">
              <th className="px-4 py-3 font-bold">Cliente / CNJ</th>
              <th className="px-4 py-3 font-bold">Área / Vara</th>
              <th className="px-4 py-3 font-bold">Responsável</th>
              <th className="px-4 py-3 font-bold">Próximo prazo</th>
              <th className="px-4 py-3 font-bold">Valor da causa</th>
              <th className="px-4 py-3 font-bold">Situação</th>
              <th className="px-4 py-3 font-bold text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e8eef5]">
            {processes.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                  {EMPTY_MESSAGE}
                </td>
              </tr>
            )}
            {processes.map(process => {
              const row = getRowData(process, lawyers)

              return (
                <tr key={process.id} className="transition-colors hover:bg-[#f6faff]">
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/processos/${process.id}`}
                          className="font-semibold text-slate-900 hover:text-indigo-600 hover:underline line-clamp-1"
                        >
                          {process.client || 'Cliente não informado'}
                        </Link>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">{process.number}</p>
                      </div>
                      {process.secret_justice && (
                        <span title="Segredo de justiça" className="shrink-0 p-1 rounded-md bg-rose-50 text-rose-600">
                          <LockKeyhole size={12} />
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-slate-700 font-medium">{process.type || '—'}</p>
                    <p className="text-[11px] text-slate-500 line-clamp-1">{process.phase || process.court || '—'}</p>
                  </td>
                  <td className="px-4 py-3">
                    <ResponsibleInfo responsible={row.responsible} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <DeadlineInfo deadline={row.deadline} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-700">
                    {process.case_value ? formatCurrency(Number(process.case_value), showValues) : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge active={row.active} status={process.status} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <Link
                        href={`/processos/${process.id}`}
                        title="Abrir processo"
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-100 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100"
                      >
                        Abrir <ArrowUpRight size={13} />
                      </Link>
                      <button onClick={() => onSync(process)} disabled={syncingId === process.id} title="Sincronizar DataJud" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[#eafbff] hover:text-cyan-600 disabled:opacity-50">
                        <RefreshCw size={15} className={syncingId === process.id ? 'animate-spin' : ''} />
                      </button>
                      <BtnAcao slug="processes.update" onClick={() => onEdit(process)} title="Editar" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[#edf5ff] hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40">
                        <Edit2 size={15} />
                      </BtnAcao>
                      <BtnAcao slug="processes.delete" onClick={() => onDelete(process.id)} title="Excluir" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40">
                        <Trash2 size={15} />
                      </BtnAcao>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Visão mobile: cards empilhados, sem rolagem horizontal */}
      <div className="divide-y divide-[#e8eef5] md:hidden">
        {processes.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{EMPTY_MESSAGE}</div>
        ) : (
          processes.map(process => {
            const row = getRowData(process, lawyers)

            return (
              <div key={process.id} className="space-y-3 p-4 transition-colors hover:bg-[#f6faff]">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Cliente / CNJ</p>
                    <Link
                      href={`/processos/${process.id}`}
                      className="mt-0.5 block break-words text-sm font-semibold text-slate-900 hover:text-indigo-600 hover:underline"
                    >
                      {process.client || 'Cliente não informado'}
                    </Link>
                    <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{process.number}</p>
                  </div>
                  {process.secret_justice && (
                    <span title="Segredo de justiça" className="shrink-0 p-1 rounded-md bg-rose-50 text-rose-600">
                      <LockKeyhole size={14} />
                    </span>
                  )}
                </div>
                <MobileField label="Área / Vara">
                  <p className="break-words font-medium text-slate-700">{process.type || '—'}</p>
                  <p className="break-words text-xs text-slate-500">{process.phase || process.court || '—'}</p>
                </MobileField>
                <MobileField label="Responsável">
                  <ResponsibleInfo responsible={row.responsible} clamp={false} />
                </MobileField>
                <MobileField label="Próximo prazo">
                  <DeadlineInfo deadline={row.deadline} className="text-sm" />
                </MobileField>
                <MobileField label="Valor da causa">
                  <span className="text-slate-700">
                    {process.case_value ? formatCurrency(Number(process.case_value), showValues) : '—'}
                  </span>
                </MobileField>
                <MobileField label="Situação">
                  <StatusBadge active={row.active} status={process.status} />
                </MobileField>
                <div className="min-w-0 pt-1">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Ações</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Link
                      href={`/processos/${process.id}`}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg bg-indigo-50 px-3 text-sm font-bold text-indigo-700 transition-colors hover:bg-indigo-100"
                    >
                      Abrir <ArrowUpRight size={14} />
                    </Link>
                    <button
                      onClick={() => onSync(process)}
                      disabled={syncingId === process.id}
                      className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-slate-50 px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-indigo-50 disabled:opacity-50"
                    >
                      <RefreshCw size={15} className={syncingId === process.id ? 'animate-spin' : ''} />
                      {syncingId === process.id ? 'Sincronizando' : 'Sincronizar'}
                    </button>
                    <BtnAcao
                      slug="processes.update"
                      onClick={() => onEdit(process)}
                      className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-slate-50 px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-indigo-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Edit2 size={15} /> Editar
                    </BtnAcao>
                    <BtnAcao
                      slug="processes.delete"
                      onClick={() => onDelete(process.id)}
                      className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-rose-50 px-3 text-sm font-semibold text-rose-600 transition-colors hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={15} /> Excluir
                    </BtnAcao>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e8eef5] bg-[#f9fbfe] px-4 py-3 text-xs text-slate-500">
        <span>
          {processes.length} {processes.length === 1 ? 'processo exibido' : 'processos exibidos'}
        </span>
        <span className="inline-flex items-center gap-1">
          <ExternalLink size={12} /> Clique em Abrir para ver dados, prazos e partes
        </span>
      </div>
    </div>
  )
}
