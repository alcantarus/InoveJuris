'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  Download,
  FolderOpen,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { KPICard } from '@/components/ui/KPICard'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { cn, formatDate, getTodayBR, matchesSearch } from '@/lib/utils'
import { createDeadlineRecord } from '@/lib/deadline-mutations'
import { DeadlineEditModal } from '@/components/prazos/DeadlineEditModal'
import { DeleteDeadlineModal, type DeleteDeadlineTarget } from '@/components/prazos/DeleteDeadlineModal'
import { BtnAcao } from '@/components/BtnAcao'
import {
  BUCKET_LABELS,
  countBuckets,
  exportDeadlinesCsv,
  fetchDeadlines,
  type DeadlineBucket,
  type DeadlineItem,
  type ProcessOption,
} from '@/lib/deadlines'

type Filter = DeadlineBucket | 'todos'

const FILTERS: Filter[] = ['todos', 'vencidos', 'hoje', '7dias', '30dias', 'aberto', 'concluido']

const priorityClasses: Record<string, string> = {
  Alta: 'border-rose-200 bg-rose-50 text-rose-700',
  Média: 'border-amber-200 bg-amber-50 text-amber-700',
  Baixa: 'border-slate-200 bg-slate-50 text-slate-600',
}

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave e seções com ícone em gradiente azul → ciano.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
const SYNAPSE_FOOTER =
  'sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4'
const SYNAPSE_SECONDARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'
const SYNAPSE_PRIMARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

function FormSection({
  title,
  icon: Icon,
  children,
}: {
  title: string
  icon: LucideIcon
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
      <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
        <span className={SYNAPSE_SECTION_ICON}>
          <Icon size={16} />
        </span>
        <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

function bucketBadgeClass(item: DeadlineItem): string {
  if (item.status && ['concluido', 'concluído', 'finalizado', 'baixado', 'cancelado'].some(s => item.status.toLowerCase().includes(s))) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  }
  if (item.daysRemaining < 0) return 'border-rose-200 bg-rose-50 text-rose-700'
  if (item.daysRemaining === 0) return 'border-amber-200 bg-amber-50 text-amber-700'
  return 'border-blue-200 bg-blue-50 text-blue-700'
}

function daysLabel(item: DeadlineItem): string {
  if (item.bucket === 'concluido') return 'Concluído'
  if (item.daysRemaining < 0) return `Venceu há ${Math.abs(item.daysRemaining)} ${Math.abs(item.daysRemaining) === 1 ? 'dia' : 'dias'}`
  if (item.daysRemaining === 0) return 'Vence hoje'
  return `Faltam ${item.daysRemaining} ${item.daysRemaining === 1 ? 'dia' : 'dias'}`
}

// Helpers compartilhados entre a tabela (desktop) e os cards (mobile), para que
// prioridade, situação e ações tenham sempre o mesmo comportamento.
function PriorityBadge({ priority }: { priority: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-[0.02em]', priorityClasses[priority] || priorityClasses.Média)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {priority}
    </span>
  )
}

function StatusBadge({ item }: { item: DeadlineItem }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-[0.02em]', bucketBadgeClass(item))}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {daysLabel(item)}
    </span>
  )
}

function DeadlineActions({ item, onEdit, onDelete, mobile = false }: {
  item: DeadlineItem
  onEdit: (item: DeadlineItem) => void
  onDelete: (item: DeleteDeadlineTarget) => void
  mobile?: boolean
}) {
  const actionClass = cn(
    'inline-flex items-center justify-center gap-1.5 rounded-lg text-slate-500 transition-colors hover:bg-[#edf5ff] hover:text-blue-600',
    mobile ? 'min-h-[40px] border border-[#e3e8f2] bg-white px-3 text-xs font-bold' : 'p-2'
  )
  const deleteClass = cn(
    'inline-flex items-center justify-center gap-1.5 rounded-lg text-rose-500 transition-colors hover:bg-rose-50 hover:text-rose-700',
    mobile ? 'min-h-[40px] border border-rose-100 bg-rose-50 px-3 text-xs font-bold' : 'p-2'
  )
  return (
    <div className={cn('flex items-center gap-1', mobile && 'flex-wrap gap-2')}>
      <BtnAcao
        slug="prazos.update"
        type="button"
        onClick={() => onEdit(item)}
        title="Editar prazo"
        className={cn(actionClass, 'disabled:opacity-40 disabled:cursor-not-allowed')}
      >
        <Pencil size={14} />
        {mobile && 'Editar prazo'}
      </BtnAcao>
      {item.process_id != null && (
        <Link
          href={`/processos/${item.process_id}`}
          title="Abrir processo"
          className={actionClass}
        >
          <FolderOpen size={14} />
          {mobile && 'Abrir processo'}
        </Link>
      )}
      <BtnAcao
        slug="prazos.delete"
        type="button"
        onClick={() => onDelete(item)}
        title="Excluir prazo"
        className={cn(deleteClass, 'disabled:opacity-40 disabled:cursor-not-allowed')}
      >
        <Trash2 size={14} />
        {mobile && 'Excluir prazo'}
      </BtnAcao>
    </div>
  )
}

function MobileField({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-400">{label}</p>
      <div className="mt-0.5 break-words text-sm text-slate-700">{children}</div>
    </div>
  )
}

export default function PrazosPage() {
  const { user } = useAuth()
  const [items, setItems] = useState<DeadlineItem[]>([])
  const [processOptions, setProcessOptions] = useState<ProcessOption[]>([])
  const [lawyers, setLawyers] = useState<any[]>([])
  const [filter, setFilter] = useState<Filter>('aberto')
  const [search, setSearch] = useState('')
  const [responsible, setResponsible] = useState('')
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ process_id: '', deadline_date: getTodayBR(), description: '' })
  const [editingDeadline, setEditingDeadline] = useState<DeadlineItem | null>(null)
  const [deletingDeadline, setDeletingDeadline] = useState<DeleteDeadlineTarget | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const payload = await fetchDeadlines()
    setItems(payload.items)
    setProcessOptions(payload.processOptions)
    setLawyers(payload.lawyers || [])
    if (payload.error) {
      toast.error('Não foi possível carregar os prazos.', { description: payload.error })
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Qualquer mudança na tabela de prazos recarrega esta tela (Processos e
  // Calendário assinam o mesmo canal), evitando visões divergentes.
  useEffect(() => {
    const channel = supabase
      .channel('prazos-deadlines-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'process_deadlines' }, () => { load() })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [load])

  const counts = useMemo(() => countBuckets(items), [items])
  const responsibleOptions = useMemo(
    () => Array.from(new Set(items.map(i => i.responsible).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [items]
  )

  const filtered = useMemo(() => {
    return items.filter(item => {
      if (filter !== 'todos' && item.bucket !== filter) return false
      if (responsible && item.responsible !== responsible) return false
      if (!matchesSearch(search, item.clientName, item.processNumber, item.description, item.area, item.responsible)) return false
      return true
    })
  }, [items, filter, responsible, search])

  const exportCsv = () => {
    exportDeadlinesCsv(filtered)
    toast.success('CSV exportado com sucesso.')
  }

  const createDeadline = async () => {
    if (!form.process_id || !form.deadline_date || !form.description.trim()) {
      toast.error('Preencha processo, vencimento e descrição.')
      return
    }
    setSaving(true)
    const result = await createDeadlineRecord({
      processId: Number(form.process_id),
      deadlineDate: form.deadline_date,
      description: form.description,
      userId: user?.id ?? null,
      source: 'prazos',
    })
    setSaving(false)
    if (result.error) {
      toast.error('Erro ao criar prazo.', { description: result.error })
      return
    }
    toast.success('Prazo criado com sucesso.')
    setIsModalOpen(false)
    setForm({ process_id: '', deadline_date: getTodayBR(), description: '' })
    await load()
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <ModuleHeader
            title="Prazos"
            description="Controle de prazos processuais com responsável, prioridade e situação."
            icon={CalendarClock}
          />
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/calendario"
              className="inline-flex items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:bg-[#f6faff] hover:text-blue-700"
            >
              <CalendarDays size={16} /> Calendário
            </Link>
            <button
              onClick={exportCsv}
              className="inline-flex items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:bg-[#f6faff] hover:text-blue-700"
            >
              <Download size={16} /> Exportar CSV
            </button>
            <BtnAcao
              slug="prazos.create"
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3.5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={16} /> Novo prazo
            </BtnAcao>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
          <KPICard title="Vencidos" value={counts.vencidos} icon={AlertTriangle} color="rose" />
          <KPICard title="Hoje" value={counts.hoje} icon={Clock3} color="amber" />
          <KPICard title="Próximos 7 dias" value={counts['7dias']} icon={CalendarClock} color="blue" />
          <KPICard title="Próximos 30 dias" value={counts['30dias']} icon={CalendarDays} color="slate" />
          <KPICard title="Em aberto" value={counts.vencidos + counts.hoje + counts['7dias'] + counts['30dias'] + counts.aberto} icon={FolderOpen} color="blue" />
          <KPICard title="Concluídos" value={counts.concluido} icon={CheckCircle2} color="emerald" />
        </div>

        {counts.vencidos > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative flex flex-col justify-between gap-3 overflow-hidden rounded-2xl border border-rose-200 bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:flex-row sm:items-center"
          >
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-rose-500 to-orange-400" />
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-rose-50 text-rose-600">
                <AlertTriangle size={20} />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {counts.vencidos} {counts.vencidos === 1 ? 'prazo vencido sem baixa' : 'prazos vencidos sem baixa'}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Regularize a pendência ou reabra o prazo com justificativa. O registro de providência ficará disponível na trilha de auditoria.
                </p>
              </div>
            </div>
            <button
              onClick={() => setFilter('vencidos')}
              className="self-start rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-rose-700 sm:self-auto"
            >
              Ver vencidos
            </button>
          </motion.div>
        )}

        {/* Toolbar SYNAPSE: busca, filtros, responsável e sincronização */}
        <div className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar por cliente, CNJ, tipo ou anotação..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                value={responsible}
                onChange={e => setResponsible(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-600 outline-none transition-colors hover:border-blue-200 hover:bg-[#f6faff] focus:border-blue-400"
              >
                <option value="">Todos os responsáveis</option>
                {responsibleOptions.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
              <button
                onClick={load}
                title="Atualizar"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-600 shadow-sm transition-colors hover:bg-[#f6faff] hover:text-blue-700"
              >
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">Sincronizar</span>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Filtros</span>
            {FILTERS.map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all',
                  filter === f
                    ? 'border-blue-500/30 bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'
                )}
              >
                {f === 'todos' ? 'Todos' : BUCKET_LABELS[f]}
                <span className={cn('rounded-full px-1.5 text-[10px]', filter === f ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500')}>
                  {f === 'todos' ? items.length : counts[f]}
                </span>
              </button>
            ))}
            <span className="ml-auto text-xs font-semibold text-slate-500">
              {filtered.length} de {items.length}
            </span>
          </div>
        </div>

        {/* Grid SYNAPSE: tabela no desktop e cards empilhados no mobile */}
        <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="syn-scroll overflow-x-auto">
            <table className="hidden w-full min-w-[900px] text-left text-sm md:table">
              <thead>
                <tr className="bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] text-[10px] uppercase tracking-[0.1em] text-[#6f83a0]">
                  <th className="px-4 py-3 font-extrabold">Tipo / Descrição</th>
                  <th className="px-4 py-3 font-extrabold">Prioridade</th>
                  <th className="px-4 py-3 font-extrabold">Cliente</th>
                  <th className="px-4 py-3 font-extrabold">CNJ</th>
                  <th className="px-4 py-3 font-extrabold">Área</th>
                  <th className="px-4 py-3 font-extrabold">Responsável</th>
                  <th className="px-4 py-3 font-extrabold">Vencimento</th>
                  <th className="px-4 py-3 text-right font-extrabold">Prazo</th>
                  <th className="px-4 py-3 text-right font-extrabold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eef5]">
                {loading && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">Carregando prazos...</td></tr>
                )}
                {!loading && filtered.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">Nenhum prazo encontrado para os filtros selecionados.</td></tr>
                )}
                {!loading && filtered.map(item => (
                  <tr key={item.id} className="transition-colors hover:bg-[#f6faff]">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800 line-clamp-1">{item.description}</p>
                      <p className="text-[11px] text-slate-400 line-clamp-1">{item.court}</p>
                    </td>
                    <td className="px-4 py-3">
                      <PriorityBadge priority={item.priority} />
                    </td>
                    <td className="px-4 py-3 text-slate-700 line-clamp-1">{item.clientName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{item.processNumber}</td>
                    <td className="px-4 py-3 text-slate-600">{item.area}</td>
                    <td className="px-4 py-3 text-slate-600 line-clamp-1">{item.responsible}</td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold text-slate-700">{formatDate(item.deadlineDate)}</td>
                    <td className="px-4 py-3 text-right">
                      <StatusBadge item={item} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        <DeadlineActions item={item} onEdit={setEditingDeadline} onDelete={setDeletingDeadline} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile Card View */}
            <div className="space-y-3 bg-[#f8fbff] p-3 md:hidden">
              {loading && (
                <div className="rounded-2xl border border-[#e3e8f2] bg-white p-10 text-center text-slate-500 shadow-sm">
                  <Loader2 className="mx-auto animate-spin text-blue-600" size={24} />
                  <p className="mt-2 text-sm">Carregando prazos...</p>
                </div>
              )}
              {!loading && filtered.length === 0 && (
                <div className="rounded-2xl border border-[#e3e8f2] bg-white p-10 text-center text-sm text-slate-500 shadow-sm">
                  Nenhum prazo encontrado para os filtros selecionados.
                </div>
              )}
              {!loading && filtered.map(item => (
                <div key={item.id} className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_4px_14px_rgba(20,35,70,.04)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-400">Tipo / Descrição</p>
                      <p className="mt-0.5 break-words text-sm font-bold text-slate-800">{item.description}</p>
                      {item.court && <p className="mt-0.5 break-words text-xs text-slate-500">{item.court}</p>}
                    </div>
                    <div className="shrink-0">
                      <PriorityBadge priority={item.priority} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MobileField label="Cliente" className="col-span-2">{item.clientName}</MobileField>
                    <MobileField label="CNJ" className="col-span-2">
                      <span className="break-all font-mono text-xs">{item.processNumber}</span>
                    </MobileField>
                    <MobileField label="Área">{item.area}</MobileField>
                    <MobileField label="Responsável">{item.responsible}</MobileField>
                    <MobileField label="Vencimento">{formatDate(item.deadlineDate)}</MobileField>
                    <MobileField label="Prazo"><StatusBadge item={item} /></MobileField>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    <DeadlineActions item={item} onEdit={setEditingDeadline} onDelete={setDeletingDeadline} mobile />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500" />
            <span className="font-semibold">
              {filtered.length} {filtered.length === 1 ? 'prazo exibido' : 'prazos exibidos'} de {items.length} no total
            </span>
          </div>
        </div>
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Novo prazo"
        className="sm:max-w-2xl"
      >
        <div className="space-y-4">
          <FormSection title="Processo / Cliente" icon={FolderOpen}>
            <div>
              <label className={SYNAPSE_LABEL}>Processo <span className="text-rose-500">*</span></label>
              <select
                value={form.process_id}
                onChange={e => setForm(prev => ({ ...prev, process_id: e.target.value }))}
                className={SYNAPSE_INPUT}
              >
                <option value="">Selecione o processo</option>
                {processOptions.map(p => (
                  <option key={p.id} value={p.id}>{p.number} — {p.client}</option>
                ))}
              </select>
              <p className="mt-1.5 text-[11px] text-slate-400">
                O cliente e o número do processo são vinculados automaticamente à seleção.
              </p>
            </div>
          </FormSection>

          <FormSection title="Dados do prazo" icon={CalendarClock}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={SYNAPSE_LABEL}>Vencimento <span className="text-rose-500">*</span></label>
                <input
                  type="date"
                  value={form.deadline_date}
                  onChange={e => setForm(prev => ({ ...prev, deadline_date: e.target.value }))}
                  className={SYNAPSE_INPUT}
                />
              </div>
              <div>
                <label className={SYNAPSE_LABEL}>Descrição <span className="text-rose-500">*</span></label>
                <input
                  value={form.description}
                  onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Ex.: Contestação, Embargos de declaração..."
                  className={SYNAPSE_INPUT}
                />
              </div>
            </div>
          </FormSection>

          <div className={SYNAPSE_FOOTER}>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className={SYNAPSE_SECONDARY}
            >
              <X size={16} />
              Cancelar
            </button>
            <BtnAcao
              slug="prazos.create"
              type="button"
              onClick={createDeadline}
              disabled={saving}
              className={SYNAPSE_PRIMARY}
            >
              {saving ? 'Salvando...' : (<><Check size={16} /> Salvar prazo</>)}
            </BtnAcao>
          </div>
        </div>
      </Modal>

      <DeadlineEditModal
        deadline={editingDeadline}
        lawyers={lawyers}
        userId={user?.id ?? null}
        source="prazos"
        onClose={() => setEditingDeadline(null)}
        onSaved={load}
      />

      <DeleteDeadlineModal
        target={deletingDeadline}
        userId={user?.id ?? null}
        source="prazos"
        onDeleted={load}
        onClose={() => setDeletingDeadline(null)}
      />
    </DashboardLayout>
  )
}

