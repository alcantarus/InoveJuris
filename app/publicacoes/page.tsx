'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import {
  Archive,
  CheckCircle2,
  Download,
  EyeOff,
  FileSearch,
  Inbox,
  ListChecks,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { KPICard } from '@/components/ui/KPICard'
import { PublicationTable } from '@/components/publicacoes/PublicationTable'
import { PublicationDetail } from '@/components/publicacoes/PublicationDetail'
import { NewPublicationModal, SyncModal } from '@/components/publicacoes/SyncModal'
import { matchesSearch } from '@/lib/utils'
import {
  countPublicationStatuses,
  exportPublicationsCsv,
  fetchPublications,
  type PublicationItem,
  type PublicationLawyerOption,
  type PublicationProcessOption,
  type PublicationStatus,
} from '@/lib/publications'
import { BtnAcao } from '@/components/BtnAcao'

type Tab = PublicationStatus | 'Todas'

const TABS: Tab[] = ['A triar', 'Triada', 'Ignorada', 'Todas']

const SYNAPSE_CARD =
  'rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'

/** Painel de detalhe inline apenas quando há espaço real para a coluna lateral. */
function useIsWide(minWidth = 1280) {
  const [isWide, setIsWide] = useState(false)

  useEffect(() => {
    const query = window.matchMedia(`(min-width: ${minWidth}px)`)
    const update = () => setIsWide(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [minWidth])

  return isWide
}

export default function PublicacoesPage() {
  const [items, setItems] = useState<PublicationItem[]>([])
  const [processes, setProcesses] = useState<PublicationProcessOption[]>([])
  const [lawyers, setLawyers] = useState<PublicationLawyerOption[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('A triar')
  const [search, setSearch] = useState('')
  const [court, setCourt] = useState('')
  const [source, setSource] = useState('')
  const [selected, setSelected] = useState<PublicationItem | null>(null)
  const [syncOpen, setSyncOpen] = useState(false)
  const [newOpen, setNewOpen] = useState(false)
  const isWide = useIsWide()

  const load = useCallback(async (showToast = false) => {
    setLoading(true)
    const payload = await fetchPublications()
    setItems(payload.items)
    setProcesses(payload.processes)
    setLawyers(payload.lawyers)
    if (payload.error) {
      toast.error('Não foi possível carregar as publicações.', { description: payload.error })
    } else if (showToast) {
      toast.success('Fila de publicações atualizada.')
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const counts = useMemo(() => countPublicationStatuses(items), [items])
  const total = items.length

  const courts = useMemo(
    () => Array.from(new Set(items.map(item => item.court).filter(Boolean) as string[])).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [items]
  )
  const sources = useMemo(
    () => Array.from(new Set(items.map(item => item.source).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [items]
  )

  const filtered = useMemo(() => {
    return items.filter(item => {
      if (tab !== 'Todas' && item.status !== tab) return false
      if (court && item.court !== court) return false
      if (source && item.source !== source) return false
      if (!matchesSearch(
        search,
        item.processNumber,
        item.clientName,
        item.court,
        item.unit,
        item.content,
        item.responsibleName,
        item.decisionNotes,
        item.recipients.map(recipient => `${recipient.name} ${recipient.lawyer || ''}`).join(' ')
      )) return false
      return true
    })
  }, [items, tab, court, source, search])

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.info('Nenhuma publicação para exportar.')
      return
    }
    exportPublicationsCsv(filtered)
    toast.success(`${filtered.length} ${filtered.length === 1 ? 'publicação exportada' : 'publicações exportadas'} em CSV.`)
  }

  const openDetails = (item: PublicationItem) => setSelected(item)

  // A triagem real continua no detalhe existente; o atalho só escolhe o alvo.
  const openTriage = () => {
    const target = selected ?? filtered.find(item => item.status === 'A triar') ?? filtered[0]
    if (!target) {
      toast.info('Nenhuma publicação nesta visão para triar.')
      return
    }
    openDetails(target)
  }

  const handleChanged = () => {
    load()
    setSelected(null)
  }

  const hasFilters = Boolean(search || court || source)
  const clearFilters = () => {
    setSearch('')
    setCourt('')
    setSource('')
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <ModuleHeader
            title="Publicações"
            description="Fila única do DJEN, Comunica PJe e e-mail. A triagem é humana: o sistema sugere, o advogado confirma."
            icon={FileSearch}
          />
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => load(true)}
              title="Atualizar fila"
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 shadow-sm transition-colors hover:bg-[#f6faff] hover:text-blue-700"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={openTriage}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 shadow-sm transition-colors hover:bg-[#f6faff]"
            >
              <ListChecks size={16} /> Triar
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 shadow-sm transition-colors hover:bg-[#f6faff]"
            >
              <Download size={16} /> Exportar
            </button>
            <BtnAcao
              slug="publicacoes.create"
              type="button"
              onClick={() => setNewOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 shadow-sm transition-colors hover:bg-[#f6faff] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={16} /> Nova publicação
            </BtnAcao>
            <BtnAcao
              slug="publicacoes.create"
              type="button"
              onClick={() => setSyncOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RefreshCw size={16} /> Sincronizar DJEN
            </BtnAcao>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <KPICard title="A triar" value={counts['A triar']} icon={Inbox} color="amber" />
          <KPICard title="Triadas" value={counts.Triada} icon={CheckCircle2} color="emerald" />
          <KPICard title="Ignoradas" value={counts.Ignorada} icon={EyeOff} color="slate" />
          <KPICard title="Todas" value={total} icon={Archive} color="indigo" />
        </div>

        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-start gap-3 rounded-2xl border border-[#cfe2ff] bg-[#edf5ff] p-4"
        >
          <ShieldCheck className="mt-0.5 shrink-0 text-blue-600" size={20} />
          <div>
            <p className="text-sm font-bold text-[#16263f]">Regra do escritório</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Nenhum prazo é criado automaticamente a partir de uma publicação. A importação apenas alimenta a fila;
              a criação do prazo exige leitura, classificação e confirmação expressa do advogado responsável.
            </p>
          </div>
        </motion.div>

        {/* Toolbar SYNAPSE: busca, ações e filtros em chips */}
        <div className={`${SYNAPSE_CARD} space-y-4 p-4`}>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar por CNJ, parte, tribunal ou texto..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm transition-all focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="inline-flex flex-wrap items-center rounded-full border border-slate-200 bg-slate-50 p-0.5">
              {TABS.map(option => {
                const count = option === 'Todas' ? total : counts[option]
                const active = tab === option
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setTab(option)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
                      active ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {option} <span className="text-[10px] opacity-70">({count})</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Filtros</span>
            <select
              value={court}
              onChange={e => setCourt(e.target.value)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 outline-none transition-colors hover:border-blue-200 hover:bg-[#f6faff] focus:border-blue-400"
            >
              <option value="">Todos os tribunais</option>
              {courts.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
            <select
              value={source}
              onChange={e => setSource(e.target.value)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 outline-none transition-colors hover:border-blue-200 hover:bg-[#f6faff] focus:border-blue-400"
            >
              <option value="">Todas as origens</option>
              {sources.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-full px-3 py-1.5 text-xs font-bold text-blue-600 transition-colors hover:bg-[#edf5ff]"
              >
                Limpar filtros
              </button>
            )}
            <span className="ml-auto text-xs font-semibold text-slate-500">
              {filtered.length} {filtered.length === 1 ? 'publicação' : 'publicações'} nesta visão
            </span>
          </div>
        </div>

        <div className={`grid gap-6 ${selected && isWide ? 'xl:grid-cols-[minmax(0,1fr)_420px] xl:items-start' : ''}`}>
          <div className={`${SYNAPSE_CARD} min-w-0 overflow-hidden`}>
            <PublicationTable
              items={filtered}
              onSelect={openDetails}
              selectedId={selected?.id ?? null}
            />
          </div>

          {selected && isWide && (
            <PublicationDetail
              variant="inline"
              publication={selected}
              processes={processes}
              lawyers={lawyers}
              onClose={() => setSelected(null)}
              onChanged={handleChanged}
            />
          )}
        </div>
      </div>

      {selected && !isWide && (
        <PublicationDetail
          publication={selected}
          processes={processes}
          lawyers={lawyers}
          onClose={() => setSelected(null)}
          onChanged={handleChanged}
        />
      )}
      <SyncModal isOpen={syncOpen} onClose={() => setSyncOpen(false)} onSynced={() => load(true)} />
      <NewPublicationModal
        isOpen={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={() => load(true)}
        processOptions={processes}
      />
    </DashboardLayout>
  )
}
