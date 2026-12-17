'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { addMonths, format, isSameMonth, startOfMonth, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { KPICard } from '@/components/ui/KPICard'
import { cn, formatDate, getTodayBR, matchesSearch } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { DeadlineEditModal } from '@/components/prazos/DeadlineEditModal'
import { DeleteDeadlineModal, type DeleteDeadlineTarget } from '@/components/prazos/DeleteDeadlineModal'
import {
  BUCKET_LABELS,
  countBuckets,
  exportDeadlinesCsv,
  fetchDeadlines,
  type DeadlineBucket,
  type DeadlineItem,
} from '@/lib/deadlines'
import { CalendarGrid, bucketClasses } from '@/components/calendario/CalendarGrid'
import { DeadlineListView } from '@/components/calendario/DeadlineListView'
import { BtnAcao } from '@/components/BtnAcao'
import { BTN_CHIP, BTN_ICON, BTN_ICON_DANGER, BTN_OUTLINE, BTN_PRIMARY } from '@/lib/button-styles'

type ViewMode = 'calendar' | 'list'
type ListFilter = DeadlineBucket | 'todos'

const FILTERS: ListFilter[] = ['todos', 'vencidos', 'hoje', '7dias', '30dias', 'aberto', 'concluido']

/** Cor do marcador/trilho de cada tipo de prazo (mesma paleta dos pills). */
const BUCKET_DOT: Record<DeadlineBucket, string> = {
  vencidos: 'bg-rose-500',
  hoje: 'bg-amber-500',
  '7dias': 'bg-blue-500',
  '30dias': 'bg-sky-500',
  aberto: 'bg-slate-400',
  concluido: 'bg-emerald-500',
}

export default function CalendarioPage() {
  const { user } = useAuth()
  const [items, setItems] = useState<DeadlineItem[]>([])
  const [lawyers, setLawyers] = useState<any[]>([])
  const [editingDeadline, setEditingDeadline] = useState<DeadlineItem | null>(null)
  const [deletingDeadline, setDeletingDeadline] = useState<DeleteDeadlineTarget | null>(null)
  const [loading, setLoading] = useState(true)
  const [month, setMonth] = useState(() => new Date(`${getTodayBR()}T12:00:00`))
  const [selectedDate, setSelectedDate] = useState<string | null>(getTodayBR())
  const [view, setView] = useState<ViewMode>('calendar')
  const [listDate, setListDate] = useState<string | null>(null)
  const [filter, setFilter] = useState<ListFilter>('todos')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    const payload = await fetchDeadlines()
    setItems(payload.items)
    setLawyers(payload.lawyers || [])
    if (payload.error) {
      toast.error('Não foi possível carregar os prazos.', { description: payload.error })
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const channel = supabase
      .channel('calendario-deadlines-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'process_deadlines' }, () => { load() })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [load])

  const counts = useMemo(() => countBuckets(items), [items])

  const byDate = useMemo(() => {
    const map = new Map<string, DeadlineItem[]>()
    items.forEach(item => {
      const key = String(item.deadlineDate).slice(0, 10)
      const list = map.get(key) || []
      list.push(item)
      map.set(key, list)
    })
    return map
  }, [items])

  const monthItems = useMemo(
    () => items.filter(item => isSameMonth(new Date(`${String(item.deadlineDate).slice(0, 10)}T12:00:00`), month)),
    [items, month]
  )

  const filteredList = useMemo(() => {
    return monthItems.filter(item => {
      if (filter !== 'todos' && item.bucket !== filter) return false
      if (listDate && String(item.deadlineDate).slice(0, 10) !== listDate) return false
      if (!matchesSearch(search, item.description, item.clientName, item.processNumber, item.responsible, item.area)) return false
      return true
    })
  }, [monthItems, filter, listDate, search])

  const visibleItems = view === 'list' ? filteredList : monthItems
  const overdue = useMemo(() => items.filter(item => item.bucket === 'vencidos'), [items])
  const selectedItems = selectedDate ? (byDate.get(selectedDate) || []) : []
  const upcoming = useMemo(
    () => monthItems.filter(item => item.bucket !== 'concluido' && item.daysRemaining >= 0).slice(0, 6),
    [monthItems]
  )

  const todayKey = getTodayBR()
  const monthKey = format(month, 'yyyy-MM')
  const rawTitle = format(month, "MMMM 'de' yyyy", { locale: ptBR })
  const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1)

  const goToMonth = (delta: number) => {
    const next = delta > 0 ? addMonths(month, 1) : subMonths(month, 1)
    setMonth(next)
    if (selectedDate && !isSameMonth(new Date(`${selectedDate}T12:00:00`), next)) {
      setSelectedDate(format(startOfMonth(next), 'yyyy-MM-dd'))
    }
  }

  const goToday = () => {
    setMonth(new Date(`${todayKey}T12:00:00`))
    setSelectedDate(todayKey)
  }

  const showList = (bucket: ListFilter = 'todos') => {
    setView('list')
    setFilter(bucket)
    setListDate(null)
  }

  const exportCsv = () => {
    exportDeadlinesCsv(visibleItems, `prazos-${monthKey}.csv`)
    toast.success(`${visibleItems.length} ${visibleItems.length === 1 ? 'prazo exportado' : 'prazos exportados'} em CSV.`)
  }

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <ModuleHeader
            title="Prazos"
            description="Controle de prazos com dias úteis, responsável, memória de cálculo e confirmação do advogado."
            icon={CalendarClock}
          />
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <div className="inline-flex w-full items-center rounded-xl sm:w-auto border border-[#e3e8f2] bg-white p-0.5 shadow-sm sm:flex-none">
              <button
                type="button"
                onClick={() => setView('calendar')}
                className={cn(
                  'inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-all sm:flex-none',
                  view === 'calendar'
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm'
                    : 'text-slate-500 hover:bg-[#f6faff] hover:text-blue-700'
                )}
              >
                <CalendarDays size={15} /> Calendário
              </button>
              <button
                type="button"
                onClick={() => showList()}
                className={cn(
                  'inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-all sm:flex-none',
                  view === 'list'
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm'
                    : 'text-slate-500 hover:bg-[#f6faff] hover:text-blue-700'
                )}
              >
                <List size={15} /> Listar
              </button>
            </div>
            <button
              type="button"
              onClick={exportCsv}
              className={`${BTN_OUTLINE} min-h-[44px] flex-1 sm:min-h-0 sm:flex-none`}
            >
              <Download size={16} /> Exportar CSV
            </button>
            <Link
              href="/prazos"
              className={`${BTN_PRIMARY} min-h-[44px] flex-1 sm:min-h-0 sm:flex-none`}
            >
              <Plus size={16} /> Novo prazo
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          <KPICard title="Hoje" value={counts.hoje} icon={Clock3} color="amber" />
          <KPICard title="Vencidos" value={counts.vencidos} icon={AlertTriangle} color="rose" />
          <KPICard title="7 dias" value={counts['7dias']} icon={CalendarClock} color="blue" />
          <KPICard title="Neste mês" value={monthItems.length} icon={CalendarCheck2} color="emerald" />
        </div>

        {counts.vencidos > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-rose-200 sm:p-4 bg-rose-50 relative overflow-hidden"
          >
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-rose-500 to-orange-400" />
            <div className="flex items-start gap-3">
              <AlertTriangle className="text-rose-600 shrink-0 mt-0.5" size={20} />
              <div>
                <p className="text-sm font-bold text-rose-900">
                  {counts.vencidos} {counts.vencidos === 1 ? 'prazo vencido' : 'prazos vencidos'}
                </p>
                <p className="text-xs text-rose-700 mt-0.5">
                  Prazos vencidos continuam destacados na agenda até que a providência seja registrada.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => showList('vencidos')}
              className={BTN_OUTLINE + ' min-h-[44px] self-start sm:min-h-0 sm:self-auto'}
            >
              Ver lista
            </button>
          </motion.div>
        )}

        <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <span className="absolute left-4 right-4 top-0 z-10 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 border-b sm:p-4 border-[#eef2f9]">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="min-w-0 text-base font-bold text-slate-900 sm:min-w-[190px] flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500" />
                {title}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => goToMonth(-1)}
                  className={`${BTN_ICON} grid h-11 w-11 place-items-center`}
                  aria-label="Mês anterior"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className={`${BTN_OUTLINE} min-h-[44px] sm:min-h-0`}
                >
                  Hoje
                </button>
                <button
                  type="button"
                  onClick={() => goToMonth(1)}
                  className={`${BTN_ICON} grid h-11 w-11 place-items-center`}
                  aria-label="Próximo mês"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-500">
                <strong className="text-slate-700">{monthItems.length}</strong> {monthItems.length === 1 ? 'prazo no mês' : 'prazos no mês'}
              </span>
              <button
                type="button"
                onClick={load}
                title="Atualizar"
                className={`${BTN_ICON} grid h-11 w-11 place-items-center`}
              >
                <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {view === 'calendar' ? (
            <div className="cal-synapse">
              {/* Grade mensal: o componente compartilhado mantém a lógica; aqui alinhamos
                  o visual ao padrão SYNAPSE (bordas suaves, hover e dia atual em azul). */}
              <style>{`
                .cal-synapse .grid-cols-7 > button { border-color: #e8eef5; }
                .cal-synapse .grid-cols-7 > button:hover { background-color: #f6faff; }
                .cal-synapse .grid-cols-7 > button span.bg-blue-600 {
                  background-color: #2563eb;
                  box-shadow: 0 8px 18px -8px rgba(37, 99, 235, .55);
                }
                .cal-synapse .grid-cols-7 > button.ring-blue-300 {
                  --tw-ring-color: #93c5fd;
                  background-color: #eff6ff;
                }
              `}</style>
              <CalendarGrid
                month={month}
                byDate={byDate}
                selectedDate={selectedDate}
                todayKey={todayKey}
                onSelectDate={setSelectedDate}
              />
            </div>
          ) : (
            <div className="p-3.5 space-y-3 border-b sm:p-4 border-[#eef2f9]">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Buscar por prazo, cliente, CNJ ou responsável..."
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-base sm:text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <select
                  value={filter}
                  onChange={e => setFilter(e.target.value as ListFilter)}
                  className="min-h-[44px] w-full max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base sm:text-sm text-slate-700 outline-none transition-colors hover:border-blue-200 hover:bg-[#f6faff] focus:border-blue-400 sm:w-auto"
                >
                  {FILTERS.map(option => (
                    <option key={option} value={option}>
                      {option === 'todos' ? 'Todas as situações' : BUCKET_LABELS[option]}
                    </option>
                  ))}
                </select>
              </div>
              {listDate && (
                <button
                  type="button"
                  onClick={() => setListDate(null)}
                  className={`${BTN_CHIP} min-h-[44px] sm:min-h-0`}
                >
                  Data: {formatDate(listDate)} <X size={12} />
                </button>
              )}
            </div>
          )}

          {view === 'list' && (
            <DeadlineListView items={filteredList} onEdit={setEditingDeadline} onDelete={setDeletingDeadline} />
          )}
        </div>

        {view === 'calendar' && (
          <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-3 lg:gap-6">
            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-4">
              <div className="flex items-center justify-between gap-2 mb-3 sm:mb-4">
                <h3 className="text-sm font-bold text-slate-900">
                  {selectedDate
                    ? `Prazos em ${format(new Date(`${selectedDate}T12:00:00`), "d 'de' MMMM", { locale: ptBR })}`
                    : 'Selecione uma data'}
                </h3>
                {selectedDate && (
                  <button
                    type="button"
                    onClick={() => {
                      showList()
                      setListDate(selectedDate)
                    }}
                    className="-my-2.5 inline-flex min-h-[44px] shrink-0 items-center text-xs font-bold text-blue-600 hover:underline sm:my-0 sm:min-h-0"
                  >
                    Ver na lista
                  </button>
                )}
              </div>
              {selectedItems.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">Nenhum prazo nesta data.</p>
              ) : (
                <div className="space-y-2 max-h-[320px] overflow-y-auto custom-scrollbar pr-1">
                  {selectedItems.map(item => (
                    <div key={item.id} className="relative overflow-hidden rounded-xl border border-[#e8eef5] bg-white p-3 pl-4 transition-colors hover:bg-[#f6faff]">
                      <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', BUCKET_DOT[item.bucket])} />
                      <div className="flex items-start justify-between gap-2">
                        <p className="break-words text-sm font-semibold text-slate-800">{item.description}</p>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className={cn('syn-pill border text-[10px] font-bold', bucketClasses[item.bucket])}>
                            {BUCKET_LABELS[item.bucket]}
                          </span>
                          <BtnAcao
                            slug="prazos.update"
                            type="button"
                            onClick={() => setEditingDeadline(item)}
                            title="Editar prazo"
                            className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                          >
                            <Pencil size={13} />
                          </BtnAcao>
                          <BtnAcao
                            slug="prazos.delete"
                            type="button"
                            onClick={() => setDeletingDeadline(item)}
                            title="Excluir prazo"
                            className={`${BTN_ICON_DANGER} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                          >
                            <Trash2 size={13} />
                          </BtnAcao>
                        </div>
                      </div>
                      <p className="mt-1 break-words text-xs text-slate-500">{item.clientName} · {item.processNumber}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">{item.responsible} · {item.area}</p>
                      {item.businessDays != null && (
                        <p className="text-[11px] font-bold text-blue-600 mt-1">{item.businessDays} dias úteis</p>
                      )}
                      {item.confirmedAt && (
                        <p className="text-[11px] font-bold text-emerald-700 mt-1 flex items-center gap-1">
                          <CheckCircle2 size={12} /> Confirmado pelo advogado
                        </p>
                      )}
                      {item.calculationMemory && (
                        <p className="text-[11px] text-slate-500 mt-2 whitespace-pre-wrap border-t border-slate-200 pt-2">
                          {item.calculationMemory}
                        </p>
                      )}
                      {item.process_id != null && (
                        <Link
                          href={`/processos/${item.process_id}`}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"
                        >
                          Abrir processo <CalendarClock size={12} />
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-4">
              <div className="flex items-center justify-between gap-2 mb-3 sm:mb-4">
                <h3 className="text-sm font-bold text-slate-900">Próximos prazos do mês</h3>
                <button type="button" onClick={() => showList()} className="-my-2.5 inline-flex min-h-[44px] shrink-0 items-center text-xs font-bold text-blue-600 hover:underline sm:my-0 sm:min-h-0">
                  Ver todos
                </button>
              </div>
              {upcoming.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">Nenhum prazo futuro neste mês.</p>
              ) : (
                <div className="space-y-2 max-h-[320px] overflow-y-auto custom-scrollbar pr-1">
                  {upcoming.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedDate(String(item.deadlineDate).slice(0, 10))}
                      className="flex min-h-[44px] w-full items-start gap-3 p-3 rounded-xl border border-[#e8eef5] hover:bg-[#f6faff] text-left transition-colors"
                    >
                      <span className={cn('mt-0.5 h-2 w-2 rounded-full shrink-0', BUCKET_DOT[item.bucket])} />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-800 truncate">{item.description}</span>
                        <span className="block text-[11px] text-slate-500 mt-0.5">
                          {formatDate(item.deadlineDate)} · {item.clientName}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-4">
              <div className="flex items-center justify-between gap-2 mb-3 sm:mb-4">
                <h3 className="text-sm font-bold text-slate-900">Prazos vencidos pendentes de baixa</h3>
                <span className="text-xs font-bold text-rose-600">{overdue.length}</span>
              </div>
              {overdue.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">Nenhum prazo vencido.</p>
              ) : (
                <div className="space-y-2 max-h-[320px] overflow-y-auto custom-scrollbar pr-1">
                  {overdue.map(item => (
                    <div key={item.id} className="relative overflow-hidden rounded-xl border border-rose-100 bg-rose-50/60 p-3 pl-4 transition-colors hover:bg-rose-50">
                      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-rose-500 to-orange-400" />
                      <p className="text-sm font-semibold text-rose-900 truncate">{item.description}</p>
                      <p className="text-xs text-rose-700 truncate">{item.clientName} · {item.processNumber}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {formatDate(item.deadlineDate)} · venceu há {Math.abs(item.daysRemaining)} dias
                      </p>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => showList('vencidos')}
                    className={BTN_OUTLINE + ' mt-2 min-h-[44px] w-full sm:min-h-0'}
                  >
                    Regularizar vencidos
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <DeadlineEditModal
        deadline={editingDeadline}
        lawyers={lawyers}
        userId={user?.id ?? null}
        source="calendario"
        onClose={() => setEditingDeadline(null)}
        onSaved={load}
      />

      <DeleteDeadlineModal
        target={deletingDeadline}
        userId={user?.id ?? null}
        source="calendario"
        onDeleted={load}
        onClose={() => setDeletingDeadline(null)}
      />
    </DashboardLayout>
  )
}
