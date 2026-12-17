'use client'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle, ArrowDownAZ, ArrowRight, Briefcase, Cake, ChevronLeft,
  ChevronRight, Coins, Copy, HeartHandshake, IdCard, Inbox, Loader2, Mail,
  MessageCircle, Phone, Plus, RefreshCw, Search, ShieldAlert, ShieldCheck,
  SlidersHorizontal, Truck, UserPlus, Users, Wallet, X,
} from 'lucide-react'
import DashboardLayout from '@/app/dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { BtnAcao } from '@/components/BtnAcao'
import { useAuth } from '@/lib/auth'
import { fetchParceiros, createParceiro, createPersonFromIndicator, type ParceirosData } from '@/lib/parceiros/api-client'
import { isMinorRow, MINOR_REDACTED_NAME } from '@/lib/parceiros/privacy'
import {
  ALL_ROLES, ROLE_LABELS, filterParceiros, tabCounts, computeKpis, ageAlert, ageOn,
  findByDocument, findDuplicates, validateGuardianQuick, validateCPF, validateCNPJ,
  maskMinorName, formatBRL, onlyDigits,
  type Parceiro, type ParceiroRole, type ParceiroTab,
} from './parceiros-logic'

// Skin Synapse do módulo: fundo #f3f7fb, primária #2563eb, ciano #06b6d4,
// gradiente azul→ciano, cards brancos raio 16–18px, borda #e3e8f2, sombra
// suave e pills de situação — mesmo vocabulário da ficha e da aba Indicador.
const INPUT = 'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const CARD = 'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'
const BTN_PRIMARY = 'min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition hover:from-blue-700 hover:to-cyan-600 disabled:opacity-50'
const BTN_GHOST = 'min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm font-bold text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 disabled:opacity-50'
const TABLE_HEAD = 'border-b border-[#dfe8f3] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] text-left text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]'
const PAGE_SIZE = 20

const ROLE_BADGE: Record<ParceiroRole, string> = {
  cliente: 'border-blue-200 bg-blue-50 text-blue-700',
  responsavel: 'border-violet-200 bg-violet-50 text-violet-700',
  indicador: 'border-amber-200 bg-amber-50 text-amber-700',
  fornecedor: 'border-emerald-200 bg-emerald-50 text-emerald-700',
}
const ROLE_DOT: Record<ParceiroRole, string> = {
  cliente: 'bg-blue-500', responsavel: 'bg-violet-500',
  indicador: 'bg-amber-500', fornecedor: 'bg-emerald-500',
}
const ROLE_ICON: Record<ParceiroRole, React.ElementType> = {
  cliente: Briefcase, responsavel: HeartHandshake, indicador: Coins, fornecedor: Truck,
}
const ROLE_GRADIENT: Record<ParceiroRole, string> = {
  cliente: 'from-blue-600 to-cyan-500', responsavel: 'from-violet-500 to-blue-500',
  indicador: 'from-amber-500 to-orange-400', fornecedor: 'from-emerald-500 to-cyan-500',
}
export const RoleBadges = ({ roles }: { roles: ParceiroRole[] }) => (
  <span className="flex flex-wrap gap-1">{roles.map((r) => (
    <span key={r} className={`syn-pill border ${ROLE_BADGE[r]}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${ROLE_DOT[r]}`} />
      {ROLE_LABELS[r]}
    </span>))}</span>
)

const initials = (name: string) =>
  name.trim().split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?'
const formatDocument = (value?: string | null) => {
  const digits = onlyDigits(value)
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return value || ''
}
const formatPhone = (value?: string | null) => {
  const digits = onlyDigits(value)
  if (digits.length === 11) return digits.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3')
  if (digits.length === 10) return digits.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3')
  return value || ''
}
/** Máscaras de digitação (CPF/CNPJ e telefone) dos formulários do módulo. */
const maskDocumentInput = (value: string, type: string) => {
  const d = onlyDigits(value).slice(0, type === 'Pessoa Física' ? 11 : 14)
  if (type === 'Pessoa Física') {
    return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
  }
  return d.replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2')
}
const maskPhoneInput = (value: string) => {
  const d = onlyDigits(value).slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}

function StatusPill({ status }: { status?: string | null }) {
  if (!status) return <span className="text-slate-400">—</span>
  const active = /ativ/i.test(status)
  const tone = active
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : 'border-slate-200 bg-slate-100 text-slate-500'
  return (
    <span className={`syn-pill border ${tone}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
      {status}
    </span>
  )
}

function Avatar({ name, roles, masked }: { name: string; roles: ParceiroRole[]; masked?: boolean }) {
  const gradient = masked ? 'from-slate-400 to-slate-500' : ROLE_GRADIENT[roles[0]] || 'from-blue-600 to-cyan-500'
  return (
    <span aria-hidden="true" className={`grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br ${gradient} text-sm font-extrabold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]`}>
      {masked ? '••' : initials(name)}
    </span>
  )
}

/** Pills de capacidade/vínculo: menor, responsável por N, processos, a receber. */
function CapacityPills({ p, masked }: { p: Parceiro; masked: boolean }) {
  if (masked) {
    return <span className="syn-pill border border-violet-200 bg-violet-50 text-violet-700"><ShieldCheck size={12} /> Menor · restrito</span>
  }
  const age = ageOn(p.birthDate)
  const pills: React.ReactNode[] = []
  if (p.isMinor) {
    pills.push(
      <span key="menor" className="syn-pill border border-violet-200 bg-violet-50 text-violet-700">
        <ShieldCheck size={12} /> Menor{age !== null ? ` · ${age} anos` : ''}{age !== null && age >= 16 ? ' · assistido' : ' · representado'}
      </span>,
    )
    if (p.guardians.length === 0) {
      pills.push(
        <span key="sem-resp" className="syn-pill border border-rose-200 bg-rose-50 text-rose-700">
          <ShieldAlert size={12} /> Sem responsável
        </span>,
      )
    }
  }
  if (p.guardianOf.length > 0) {
    pills.push(
      <span key="resp-por" className="syn-pill border border-violet-200 bg-violet-50 text-violet-700">
        <HeartHandshake size={12} /> Responsável por {p.guardianOf.length}
      </span>,
    )
  }
  if (!p.clientId) {
    pills.push(
      <span key="sem-ficha" className="syn-pill border border-amber-200 bg-amber-50 text-amber-700">
        Só indicador · sem ficha
      </span>,
    )
  }
  if (p.activeProcesses > 0) {
    pills.push(
      <span key="proc" className="syn-pill border border-blue-200 bg-[#edf5ff] text-blue-700">
        {p.activeProcesses} processo(s) ativo(s)
      </span>,
    )
  }
  if (p.totalReceivable > 0) {
    pills.push(
      <span key="receber" className="syn-pill border border-cyan-200 bg-cyan-50 text-cyan-700">
        <Wallet size={12} /> {formatBRL(p.totalReceivable)} a receber
      </span>,
    )
  }
  if (!pills.length) return <span className="text-xs font-medium text-slate-400">Sem vínculos especiais</span>
  return <span className="flex flex-wrap gap-1">{pills}</span>
}

type StatusFilter = 'todos' | 'ativos' | 'inativos' | 'menores' | 'sem-responsavel' | 'alertas'
type SortMode = 'nome' | 'nome-desc' | 'papeis' | 'nascimento'

export default function ParceirosPage() {
  const { user, can, permissionsReady } = useAuth()
  const params = useSearchParams()
  const initialTab = (['cliente', 'responsavel', 'indicador', 'fornecedor'].includes(params.get('papel') || '')
    ? params.get('papel') : 'todos') as ParceiroTab
  const [tab, setTab] = useState<ParceiroTab>(initialTab)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todos')
  const [sort, setSort] = useState<SortMode>('nome')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ParceirosData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [showNew, setShowNew] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const canSeeMinor = permissionsReady && can('clients.minor.read')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setData(await fetchParceiros()) }
    catch (e: any) { setError(e?.message || 'Não foi possível carregar os parceiros.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  // Atalho "/" foca a busca (fora de campos de texto).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (event.key === '/' && target && !/INPUT|TEXTAREA|SELECT/.test(target.tagName)) {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const parceiros = data?.parceiros || []
  const counts = useMemo(() => tabCounts(parceiros), [parceiros])
  const kpis = useMemo(() => computeKpis(parceiros, { comissaoAPagar: data?.comissaoAPagar, contasFornecedores: data?.contasFornecedores }), [parceiros, data])
  const duplicates = useMemo(() => findDuplicates(parceiros), [parceiros])
  const minorsWithoutGuardian = useMemo(
    () => parceiros.filter((p) => p.isMinor && p.guardians.length === 0), [parceiros])
  const ageAlerts = useMemo(
    () => parceiros.map((p) => ({ p, alert: ageAlert(p.birthDate) })).filter((x) => x.alert), [parceiros])

  const visible = useMemo(() => {
    // A2: busca não casa campo redigido — menor fora do resultado de
    // busca para quem não tem clients.minor.read.
    const byTabAndSearch = filterParceiros(parceiros, tab, search)
      .filter((p) => canSeeMinor || !search.trim() || !isMinorRow(p))
    const byStatus = byTabAndSearch.filter((p) => {
      switch (statusFilter) {
        case 'ativos': return /ativ/i.test(p.status || 'Ativo')
        case 'inativos': return !/ativ/i.test(p.status || 'Ativo')
        case 'menores': return p.isMinor
        case 'sem-responsavel': return p.isMinor && p.guardians.length === 0
        case 'alertas': return Boolean(ageAlert(p.birthDate)) || (p.isMinor && p.guardians.length === 0)
        default: return true
      }
    })
    const sorted = [...byStatus]
    switch (sort) {
      case 'nome-desc': sorted.sort((a, b) => b.name.localeCompare(a.name, 'pt-BR')); break
      case 'papeis': sorted.sort((a, b) => b.roles.length - a.roles.length || a.name.localeCompare(b.name, 'pt-BR')); break
      case 'nascimento': sorted.sort((a, b) => String(a.birthDate || '9999').localeCompare(String(b.birthDate || '9999'))); break
      default: sorted.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    }
    return sorted
  }, [parceiros, tab, search, statusFilter, sort, canSeeMinor])

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const hasFilters = Boolean(search) || statusFilter !== 'todos' || tab !== 'todos'
  const clearFilters = () => { setSearch(''); setStatusFilter('todos'); setTab('todos'); setPage(1) }
  const changeTab = (next: ParceiroTab) => { setTab(next); setPage(1) }

  const tabs: Array<{ id: ParceiroTab; label: string; icon: React.ElementType }> = [
    { id: 'todos', label: 'Todos', icon: Users },
    { id: 'cliente', label: 'Clientes', icon: Briefcase },
    { id: 'indicador', label: 'Indicadores', icon: Coins },
    { id: 'fornecedor', label: 'Fornecedores', icon: Truck },
    { id: 'responsavel', label: 'Responsáveis', icon: HeartHandshake },
  ]
  const roleCards: Array<{ role: ParceiroRole; value: string; sub: string }> = [
    { role: 'cliente', value: String(counts.cliente), sub: `${kpis.clientesAtivos} ativo(s)` },
    { role: 'indicador', value: String(counts.indicador), sub: `${formatBRL(kpis.comissaoAPagar)} de comissão a pagar` },
    { role: 'fornecedor', value: String(counts.fornecedor), sub: `${formatBRL(kpis.contasFornecedores)} em contas` },
    { role: 'responsavel', value: String(counts.responsavel), sub: `${kpis.menoresComResponsavel} menor(es) com responsável` },
  ]

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-5">
        <div className="flex flex-col gap-3 sm:gap-4 md:flex-row md:items-start md:justify-between">
          <ModuleHeader icon={Users} title="Parceiros" description="Uma pessoa, um cadastro — cliente, indicador, fornecedor e responsável com selos de papel." />
          <div className="flex w-full flex-wrap items-center gap-2 self-start md:w-auto">
            <span className="syn-pill border border-blue-200 bg-[#edf5ff] text-blue-700">
              <Users size={12} /> {kpis.totalPessoas} pessoa(s) no cadastro único
            </span>
            <BtnAcao slug="clients.create" type="button" onClick={() => setShowNew(true)} className={BTN_PRIMARY}>
              <Plus size={18} /> Novo parceiro
            </BtnAcao>
          </div>
        </div>

        {/* KPIs por papel — clicáveis, filtram a lista */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4" aria-label="Indicadores por papel">
          {roleCards.map(({ role, value, sub }) => {
            const Icon = ROLE_ICON[role]
            const selected = tab === role
            return (
              <button key={role} type="button" onClick={() => changeTab(selected ? 'todos' : role)}
                aria-pressed={selected}
                className={`${CARD} min-w-0 p-3.5 text-left transition sm:p-4 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(20,35,70,.10)] ${selected ? 'ring-2 ring-blue-500/60' : ''}`}>
                <span className={`absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r ${ROLE_GRADIENT[role]}`} />
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  <Icon size={13} className="text-blue-600" /> {ROLE_LABELS[role]}s
                </p>
                <p className="mt-1.5 break-words text-[21px] font-extrabold leading-tight sm:text-2xl tracking-tight text-slate-900">{loading ? '…' : value}</p>
                <p className="mt-1 break-words text-xs font-medium text-slate-500">{sub}</p>
              </button>
            )
          })}
        </div>

        {/* Alertas do módulo */}
        {(minorsWithoutGuardian.length > 0 || ageAlerts.length > 0 || duplicates.length > 0 || (data?.warnings || []).length > 0) && (
          <section aria-label="Alertas de parceiros" className="grid gap-2.5 sm:gap-3 lg:grid-cols-2">
            {minorsWithoutGuardian.length > 0 && (
              <div role="alert" className="relative overflow-hidden rounded-[18px] border border-rose-200 bg-rose-50 p-3.5 sm:p-4">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-rose-500 to-amber-400" />
                <p className="flex items-center gap-2 text-sm font-extrabold text-rose-800">
                  <ShieldAlert size={17} /> {minorsWithoutGuardian.length} menor(es) sem responsável vinculado
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {minorsWithoutGuardian.slice(0, 8).map((p) => (
                    p.clientId && canSeeMinor
                      ? <Link key={p.key} href={`/clientes/${p.clientId}`} className="syn-pill inline-flex min-h-[44px] items-center border border-rose-200 bg-white text-rose-700 underline-offset-2 hover:underline md:min-h-0">{p.name}</Link>
                      : <span key={p.key} className="syn-pill border border-rose-200 bg-white text-rose-700">{canSeeMinor ? p.name : maskMinorName(p.name)}</span>
                  ))}
                  {minorsWithoutGuardian.length > 8 && <span className="syn-pill border border-rose-200 bg-white text-rose-700">+{minorsWithoutGuardian.length - 8}</span>}
                </div>
                <button type="button" onClick={() => { setStatusFilter('sem-responsavel'); setPage(1) }}
                  className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-rose-700 md:min-h-0 underline-offset-2 hover:underline">
                  Ver na lista <ArrowRight size={13} />
                </button>
              </div>
            )}
            {ageAlerts.length > 0 && (
              <div role="status" className="relative overflow-hidden rounded-[18px] border border-amber-200 bg-amber-50 p-3.5 sm:p-4">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-amber-400 to-orange-400" />
                <p className="flex items-center gap-2 text-sm font-extrabold text-amber-800">
                  <Cake size={17} /> Aniversários de capacidade chegando (16/18 anos)
                </p>
                <ul className="mt-2 space-y-1.5 text-sm text-amber-800">
                  {ageAlerts.slice(0, 5).map(({ p, alert }) => (
                    <li key={p.key} className="flex flex-wrap items-baseline gap-x-2">
                      {p.clientId && canSeeMinor
                        ? <Link href={`/clientes/${p.clientId}`} className="ij-break inline-flex min-h-[44px] items-center font-bold underline-offset-2 hover:underline md:min-h-0">{p.name}</Link>
                        : <strong>{canSeeMinor ? p.name : MINOR_REDACTED_NAME}</strong>}
                      <span className="text-xs font-medium">{canSeeMinor ? alert!.label : 'Alerta em cadastro protegido (menor de idade).'}</span>
                    </li>
                  ))}
                </ul>
                {ageAlerts.length > 5 && <p className="mt-1 text-xs font-semibold text-amber-700">e mais {ageAlerts.length - 5}…</p>}
              </div>
            )}
            {duplicates.map((g) => (
              <div key={g[0].document} role="status" className="relative overflow-hidden rounded-[18px] border border-amber-200 bg-amber-50 p-3.5 text-sm sm:p-4 text-amber-800">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-amber-400 to-orange-400" />
                <p className="flex items-center gap-2 font-extrabold"><Copy size={16} /> Possível duplicidade de documento</p>
                <p className="ij-break mt-1.5">
                  {g.map((x) => (!canSeeMinor && isMinorRow(x) ? MINOR_REDACTED_NAME : x.name)).join(' × ')} — documento {!canSeeMinor && g.some((x) => isMinorRow(x)) ? 'protegido' : formatDocument(g[0].document)}.
                  Mesclagem é assistida: confira as fichas, escolha o cadastro que fica e peça a mesclagem — nada é unido automaticamente.
                </p>
              </div>
            ))}
            {(data?.warnings || []).map((w) => (
              <div key={w} role="status" className="flex items-start gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-3.5 text-sm sm:p-4 font-medium text-amber-800">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" /> {w}
              </div>
            ))}
          </section>
        )}

        {/* Busca, filtros e ordenação */}
        <div className={`${CARD} space-y-3 p-3 sm:p-4`}>
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div role="tablist" aria-label="Filtrar por papel" className="syn-scroll ij-tabbar flex max-w-full overflow-x-auto rounded-2xl border border-[#e3e8f2] bg-[#f6faff] p-1.5">
              {tabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => changeTab(t.id)}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2.5 md:min-h-0 text-xs font-bold transition-all ${tab === t.id ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]' : 'text-slate-500 hover:bg-white hover:text-blue-700'}`}>
                  <t.icon size={15} /> {t.label}
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${tab === t.id ? 'bg-white/25 text-white' : 'bg-[#edf5ff] text-blue-700'}`}>{counts[t.id]}</span>
                </button>
              ))}
            </div>
            <label className="relative block w-full xl:max-w-sm">
              <span className="sr-only">Buscar por nome, CPF, CNPJ, telefone ou e-mail</span>
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input ref={searchRef} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }}
                placeholder="Buscar nome, CPF/CNPJ, telefone ou e-mail  ( / )"
                className={`${INPUT} pl-10 pr-9`} type="search" />
              {search && (
                <button type="button" aria-label="Limpar busca" onClick={() => setSearch('')}
                  className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full md:right-2 md:h-6 md:w-6 text-slate-400 hover:bg-[#f6faff] hover:text-blue-700">
                  <X size={14} />
                </button>
              )}
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              <SlidersHorizontal size={13} /> Filtrar
            </span>
            <select aria-label="Filtrar por situação" value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value as StatusFilter); setPage(1) }}
              className="min-h-[44px] w-full min-w-0 flex-1 basis-44 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 md:min-h-0 md:w-auto md:flex-none outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10">
              <option value="todos">Todas as situações</option>
              <option value="ativos">Somente ativos</option>
              <option value="inativos">Somente inativos</option>
              <option value="menores">Somente menores</option>
              <option value="sem-responsavel">Menores sem responsável</option>
              <option value="alertas">Com alertas (16/18, sem responsável)</option>
            </select>
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              <ArrowDownAZ size={13} /> Ordenar
            </span>
            <select aria-label="Ordenar lista" value={sort} onChange={(e) => setSort(e.target.value as SortMode)}
              className="min-h-[44px] w-full min-w-0 flex-1 basis-44 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold text-slate-600 md:min-h-0 md:w-auto md:flex-none outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10">
              <option value="nome">Nome (A–Z)</option>
              <option value="nome-desc">Nome (Z–A)</option>
              <option value="papeis">Mais papéis primeiro</option>
              <option value="nascimento">Nascimento (mais velho primeiro)</option>
            </select>
            <span className="flex w-full flex-wrap items-center gap-2 text-xs font-semibold text-slate-500 sm:ml-auto sm:w-auto">
              {loading ? 'Carregando…' : `${visible.length} parceiro(s) encontrado(s)`}
              {hasFilters && (
                <button type="button" onClick={clearFilters}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-blue-200 bg-[#edf5ff] px-2.5 py-1 text-[11px] md:min-h-0 font-bold text-blue-700 hover:bg-blue-100">
                  <X size={12} /> Limpar filtros
                </button>
              )}
              <button type="button" onClick={() => void load()} disabled={loading}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#e3e8f2] bg-white px-2.5 py-1 text-[11px] md:min-h-0 font-bold text-slate-500 hover:border-blue-200 hover:text-blue-700 disabled:opacity-50">
                <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Atualizar
              </button>
            </span>
          </div>
        </div>

        {loading ? (
          <div className={CARD} role="status" aria-label="Carregando parceiros">
            <div className="flex items-center gap-2 border-b border-[#e8eef5] px-3.5 sm:px-5 py-4 text-sm font-semibold text-slate-500">
              <Loader2 className="animate-spin text-blue-600" size={17} /> Carregando parceiros…
            </div>
            <div className="divide-y divide-[#e8eef5]">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex animate-pulse items-center gap-3.5 px-3.5 sm:px-5 py-4">
                  <span className="h-11 w-11 shrink-0 rounded-full bg-[#e8eef5]" />
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="block h-3.5 w-1/3 rounded-full bg-[#e8eef5]" />
                    <span className="block h-3 w-1/2 rounded-full bg-[#f0f4fa]" />
                  </span>
                  <span className="hidden h-6 w-24 rounded-full bg-[#e8eef5] sm:block" />
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div role="alert" className="flex flex-col items-center gap-3 rounded-[18px] border border-rose-200 bg-rose-50 px-4 sm:px-6 py-5 sm:py-10 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full border border-dashed border-rose-300 bg-white text-rose-500">
              <AlertTriangle size={20} />
            </span>
            <p className="text-sm font-bold text-rose-800">Não foi possível carregar os parceiros</p>
            <p className="max-w-md text-xs leading-relaxed text-rose-700">{error}</p>
            <button type="button" onClick={() => void load()} className={BTN_GHOST}>
              <RefreshCw size={15} /> Tentar de novo
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className={CARD}>
            <div className="flex flex-col items-center gap-2 px-4 sm:px-6 py-6 sm:py-12 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-full border border-dashed border-[#c9d8ee] bg-[#f6faff] text-blue-500">
                <Inbox size={20} />
              </span>
              <p className="text-sm font-bold text-slate-700">
                {tab === 'fornecedor' && !data?.suppliersAvailable
                  ? 'Nenhum fornecedor ainda'
                  : 'Nenhum parceiro encontrado'}
              </p>
              <p className="max-w-sm text-xs leading-relaxed text-slate-500">
                {tab === 'fornecedor' && !data?.suppliersAvailable
                  ? 'A estrutura de fornecedores ainda não foi ativada no banco — quando for, os fornecedores aparecem aqui.'
                  : hasFilters
                    ? 'Nada bate com a busca e os filtros atuais. Limpe os filtros ou cadastre uma pessoa nova.'
                    : 'Ainda não há pessoas neste papel. Cadastre a primeira.'}
              </p>
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                {hasFilters && <button type="button" onClick={clearFilters} className={BTN_GHOST}>Limpar filtros</button>}
                <BtnAcao slug="clients.create" type="button" onClick={() => setShowNew(true)} className={BTN_PRIMARY}>
                  <Plus size={16} /> Novo parceiro
                </BtnAcao>
              </div>
            </div>
          </div>
        ) : (
          <div className={CARD}>
            <div className="syn-scroll ij-table-wrap hidden min-w-0 overflow-x-auto xl:block">
              <table className="w-full min-w-[980px] border-collapse text-left">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className="px-3.5 sm:px-5 py-3">Parceiro</th>
                    <th className="px-3.5 sm:px-5 py-3">Contato</th>
                    <th className="px-3.5 sm:px-5 py-3">Papéis</th>
                    <th className="px-3.5 sm:px-5 py-3">Situação</th>
                    <th className="px-3.5 sm:px-5 py-3">Capacidade / vínculos</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e8eef5]">
                  {pageRows.map((p) => (
                    <ParceiroRow key={p.key} p={p} canSeeMinor={canSeeMinor} userId={user?.id ?? null} onChanged={load} />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-[#e8eef5] xl:hidden">
              {pageRows.map((p) => (
                <ParceiroCard key={p.key} p={p} canSeeMinor={canSeeMinor} userId={user?.id ?? null} onChanged={load} />
              ))}
            </div>

            {/* Paginação */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8eef5] bg-[#f9fbfe] px-4 py-3.5 sm:px-5">
              <p className="text-xs font-semibold text-slate-500">
                Mostrando {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, visible.length)} de {visible.length} parceiro(s)
              </p>
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}
                  aria-label="Página anterior"
                  className="grid h-11 w-11 place-items-center rounded-xl border border-[#e3e8f2] bg-white text-slate-500 transition hover:border-blue-200 hover:text-blue-700 disabled:opacity-40 md:h-8 md:w-8">
                  <ChevronLeft size={16} />
                </button>
                {pageNumbers(currentPage, totalPages).map((n, i) => (
                  n === null
                    ? <span key={`gap-${i}`} className="px-1 text-xs font-bold text-slate-400">…</span>
                    : <button key={n} type="button" onClick={() => setPage(n)} aria-current={n === currentPage ? 'page' : undefined}
                        className={`h-10 min-w-11 rounded-xl px-2 text-xs font-extrabold transition md:h-8 md:min-w-8 ${n === currentPage ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]' : 'border border-[#e3e8f2] bg-white text-slate-500 hover:border-blue-200 hover:text-blue-700'}`}>
                        {n}
                      </button>
                ))}
                <button type="button" disabled={currentPage >= totalPages} onClick={() => setPage(currentPage + 1)}
                  aria-label="Próxima página"
                  className="grid h-11 w-11 place-items-center rounded-xl border border-[#e3e8f2] bg-white text-slate-500 transition hover:border-blue-200 hover:text-blue-700 disabled:opacity-40 md:h-8 md:w-8">
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {showNew && (
        <NovoParceiroModal parceiros={parceiros} userId={user?.id ?? null}
          onClose={() => setShowNew(false)} onCreated={() => { setShowNew(false); void load() }} />
      )}
    </DashboardLayout>
  )
}

/** Números de página com reticências (1 … 4 5 6 … 12). */
function pageNumbers(current: number, total: number): Array<number | null> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const pages = new Set([1, 2, current - 1, current, current + 1, total - 1, total])
  const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b)
  const result: Array<number | null> = []
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) result.push(null)
    result.push(n)
  })
  return result
}

function useCreatePerson(p: Parceiro, userId: number | null, onChanged: () => void) {
  const [creating, setCreating] = useState(false)
  const [rowError, setRowError] = useState('')
  const createPerson = async () => {
    setCreating(true); setRowError('')
    const result = await createPersonFromIndicator(p, userId)
    setCreating(false)
    if (result.error) setRowError(result.error)
    else onChanged()
  }
  return { creating, rowError, createPerson }
}

/** Atalhos da linha: abrir ficha, WhatsApp, ligar, e-mail (+ criar pessoa). */
function RowActions({ p, masked, creating, onCreatePerson }: {
  p: Parceiro; masked: boolean; creating: boolean; onCreatePerson: () => void
}) {
  const phoneDigits = onlyDigits(p.phone)
  const iconBtn = 'grid h-11 w-11 place-items-center md:h-8 md:w-8 rounded-xl border border-[#e3e8f2] bg-white text-slate-500 transition hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'
  if (!p.clientId) {
    return (
      <button type="button" disabled={creating} onClick={onCreatePerson}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] md:min-h-0 font-bold text-amber-700 transition hover:bg-amber-100 disabled:opacity-50">
        {creating ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} />}
        {creating ? 'Criando…' : 'Criar cadastro da pessoa'}
      </button>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {!masked && phoneDigits.length >= 10 && (
        <a href={`https://wa.me/55${phoneDigits}`} target="_blank" rel="noreferrer" title="Conversar no WhatsApp" aria-label={`WhatsApp de ${p.name}`} className={`${iconBtn} hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700`}>
          <MessageCircle size={15} />
        </a>
      )}
      {!masked && p.phone && (
        <a href={`tel:+55${phoneDigits}`} title="Ligar" aria-label={`Ligar para ${p.name}`} className={iconBtn}>
          <Phone size={15} />
        </a>
      )}
      {!masked && p.email && (
        <a href={`mailto:${p.email}`} title="Enviar e-mail" aria-label={`E-mail para ${p.name}`} className={iconBtn}>
          <Mail size={15} />
        </a>
      )}
      {!masked && (
        <Link href={`/clientes/${p.clientId}`} aria-label={`Abrir ficha de ${p.name}`}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-2 text-[11px] md:min-h-0 font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition hover:from-blue-700 hover:to-cyan-600">
          Abrir ficha <ArrowRight size={13} />
        </Link>
      )}
    </span>
  )
}

function ParceiroRow({ p, canSeeMinor, userId, onChanged }: {
  p: Parceiro; canSeeMinor: boolean; userId: number | null; onChanged: () => void
}) {
  const { creating, rowError, createPerson } = useCreatePerson(p, userId, onChanged)
  const masked = p.isMinor && !canSeeMinor
  const alert = !masked ? ageAlert(p.birthDate) : null
  const name = masked ? maskMinorName(p.name) : p.name
  return (
    <tr className="transition-colors hover:bg-[#f6faff]">
      <td className="px-3.5 sm:px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3.5">
          <Avatar name={p.name} roles={p.roles} masked={masked} />
          <div className="min-w-0">
            {p.clientId && !masked
              ? <Link href={`/clientes/${p.clientId}`} className="block truncate font-extrabold text-slate-900 underline-offset-2 hover:text-blue-700 hover:underline">{name}</Link>
              : <p className="truncate font-extrabold text-slate-900">{name}</p>}
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-medium text-slate-400">
              {masked
                ? 'Detalhes restritos — sem permissão para dados de menor'
                : <>
                    {p.document && <span className="inline-flex items-center gap-1"><IdCard size={12} /> {formatDocument(p.document)}</span>}
                    {p.type && <span>{p.type}</span>}
                    {!p.document && !p.type && 'Sem documento cadastrado'}
                  </>}
            </p>
            {alert && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
                <Cake size={13} /> {alert.label}
              </p>
            )}
            {rowError && <p role="alert" className="mt-1 text-xs font-semibold text-rose-600">{rowError}</p>}
          </div>
        </div>
      </td>
      <td className="px-3.5 sm:px-5 py-3.5">
        {masked ? <span className="text-xs font-medium text-slate-400">Restrito (menor)</span> : (
          <div className="space-y-1 text-sm">
            {p.phone && <p className="flex items-center gap-1.5 font-semibold text-slate-700"><Phone size={13} className="shrink-0 text-slate-400" /> {formatPhone(p.phone)}</p>}
            {p.email && <p className="flex max-w-[220px] items-center gap-1.5 text-xs font-medium text-slate-500"><Mail size={13} className="shrink-0 text-slate-400" /> <span className="truncate">{p.email}</span></p>}
            {!p.phone && !p.email && <span className="text-xs font-medium text-slate-400">Sem contato cadastrado</span>}
          </div>
        )}
      </td>
      <td className="px-3.5 sm:px-5 py-3.5"><RoleBadges roles={p.roles} /></td>
      <td className="px-3.5 sm:px-5 py-3.5"><StatusPill status={p.status || 'Ativo'} /></td>
      <td className="px-3.5 sm:px-5 py-3.5"><CapacityPills p={p} masked={masked} /></td>
      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 text-right">
        <RowActions p={p} masked={masked} creating={creating} onCreatePerson={createPerson} />
      </td>
    </tr>
  )
}

function ParceiroCard({ p, canSeeMinor, userId, onChanged }: {
  p: Parceiro; canSeeMinor: boolean; userId: number | null; onChanged: () => void
}) {
  const { creating, rowError, createPerson } = useCreatePerson(p, userId, onChanged)
  const masked = p.isMinor && !canSeeMinor
  const alert = !masked ? ageAlert(p.birthDate) : null
  const name = masked ? maskMinorName(p.name) : p.name
  return (
    <article className="min-w-0 space-y-2.5 p-3.5 sm:space-y-3 sm:p-4">
      <div className="flex items-start gap-3.5">
        <Avatar name={p.name} roles={p.roles} masked={masked} />
        <div className="min-w-0 flex-1">
          {p.clientId && !masked
            ? <Link href={`/clientes/${p.clientId}`} className="block break-words font-extrabold text-slate-900 underline-offset-2 hover:text-blue-700 hover:underline">{name}</Link>
            : <p className="break-words font-extrabold text-slate-900">{name}</p>}
          <p className="mt-0.5 text-xs font-medium text-slate-400">
            {masked ? 'Detalhes restritos — sem permissão para dados de menor'
              : [formatDocument(p.document), p.type].filter(Boolean).join(' · ') || 'Sem documento cadastrado'}
          </p>
          {!masked && (p.phone || p.email) && (
            <p className="mt-1 break-all text-xs font-medium text-slate-500">
              {[formatPhone(p.phone), p.email].filter(Boolean).join(' · ')}
            </p>
          )}
          {alert && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
              <Cake size={13} /> {alert.label}
            </p>
          )}
        </div>
        <StatusPill status={p.status || 'Ativo'} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <RoleBadges roles={p.roles} />
        <CapacityPills p={p} masked={masked} />
      </div>
      {rowError && <p role="alert" className="text-xs font-semibold text-rose-600">{rowError}</p>}
      <div className="flex justify-end">
        <RowActions p={p} masked={masked} creating={creating} onCreatePerson={createPerson} />
      </div>
    </article>
  )
}

function NovoParceiroModal({ parceiros, userId, onClose, onCreated }: {
  parceiros: Parceiro[]; userId: number | null; onClose: () => void; onCreated: () => void
}) {
  const [form, setForm] = useState({ name: '', type: 'Pessoa Física', document: '', phone: '', email: '', birthDate: '', isMinor: false, pixKey: '', services: '' })
  const [roles, setRoles] = useState<ParceiroRole[]>(['cliente'])
  const [guardian, setGuardian] = useState({ name: '', document: '', phone: '', birthDate: '', relationship: 'mae', guardianshipType: '' })
  const [msg, setMsg] = useState(''); const [saving, setSaving] = useState(false); const [created, setCreated] = useState(false)
  const existing = useMemo(() => findByDocument(parceiros, form.document), [parceiros, form.document])
  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg('')
    if (!roles.length) return setMsg('Escolha pelo menos um papel.')
    const docOk = form.type === 'Pessoa Física' ? validateCPF(form.document) : validateCNPJ(form.document)
    if (form.document && !docOk) return setMsg(`Documento (${form.type === 'Pessoa Física' ? 'CPF' : 'CNPJ'}) inválido.`)
    if (existing) return setMsg(`Já existe ${existing.name} com este documento — abra a ficha e adicione o papel, sem duplicar.`)
    if (form.isMinor && guardian.name) {
      const errs = validateGuardianQuick({ name: guardian.name, document: guardian.document, birthDate: guardian.birthDate, type: 'Pessoa Física' })
      if (errs.length) return setMsg(errs.join(' '))
    }
    setSaving(true)
    const res = await createParceiro({ ...form, roles, guardian: form.isMinor && guardian.name ? guardian : null, userId })
    setSaving(false)
    if (res.error) return setMsg(res.error)
    if (res.notes.length) { setCreated(true); return setMsg(`Parceiro criado. ${res.notes.join(' ')} Feche e confira na lista.`) }
    onCreated()
  }

  const sectionTitle = (icon: React.ElementType, title: string, sub: string) => {
    const Icon = icon
    return (
      <div className="mb-3 flex items-start gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
          <Icon size={16} />
        </span>
        <div>
          <h3 className="text-sm font-extrabold tracking-tight text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{sub}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label="Novo parceiro"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form onSubmit={submit} className="relative max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-t-[18px] sm:my-auto sm:max-h-[94vh] sm:rounded-[18px] border border-[#e3e8f2] bg-[#f3f7fb] shadow-[0_24px_60px_rgba(20,35,70,.25)]">
        <span className="absolute left-5 right-5 top-0 z-10 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
        <div className="sticky top-0 z-[5] flex items-start gap-3.5 border-b border-[#e3e8f2] bg-white/95 px-4 py-4 backdrop-blur sm:px-5">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
            <UserPlus size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Novo parceiro</h2>
            <p className="text-sm text-slate-500">Uma pessoa, um cadastro. Escolha os papéis dela no escritório.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#e3e8f2] bg-white text-slate-500 transition hover:border-rose-200 md:h-9 md:w-9 hover:bg-rose-50 hover:text-rose-600">
            <X size={17} />
          </button>
        </div>

        <div className="space-y-4 px-4 py-4 sm:px-5">
          <fieldset className={`${CARD} p-3.5 sm:p-5`}>
            <legend className="sr-only">Papéis</legend>
            {sectionTitle(Users, 'Papéis no escritório', 'A mesma pessoa pode acumular papéis — sem recadastro')}
            <div className="grid grid-cols-2 gap-2.5">
              {ALL_ROLES.map((r) => {
                const Icon = ROLE_ICON[r]
                const selected = roles.includes(r)
                return (
                  <label key={r} className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 transition ${selected ? 'border-blue-300 bg-[#edf5ff] ring-2 ring-blue-500/20' : 'border-[#e3e8f2] bg-white hover:border-blue-200 hover:bg-[#f6faff]'}`}>
                    <input type="checkbox" className="sr-only" checked={selected}
                      onChange={(e) => setRoles(e.target.checked ? [...roles, r] : roles.filter((x) => x !== r))} />
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${ROLE_GRADIENT[r]} text-white`}>
                      <Icon size={17} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-extrabold text-slate-800">{ROLE_LABELS[r]}</span>
                      <span className={`text-[11px] font-bold ${selected ? 'text-blue-700' : 'text-slate-400'}`}>
                        {selected ? 'Selecionado' : 'Toque para incluir'}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div className={`${CARD} p-3.5 sm:p-5`}>
            {sectionTitle(IdCard, 'Dados da pessoa', 'Documento é a identidade do cadastro único — ele evita duplicidade')}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className={LABEL} htmlFor="np-nome">Nome completo *</label>
                <input id="np-nome" required autoFocus className={INPUT} placeholder="Nome da pessoa ou empresa"
                  value={form.name} onChange={(e) => set('name', e.target.value)} />
              </div>
              <div>
                <label className={LABEL} htmlFor="np-tipo">Tipo</label>
                <select id="np-tipo" className={INPUT} value={form.type}
                  onChange={(e) => { set('type', e.target.value); set('document', maskDocumentInput(form.document, e.target.value)) }}>
                  <option>Pessoa Física</option><option>Pessoa Jurídica</option>
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor="np-doc">{form.type === 'Pessoa Física' ? 'CPF' : 'CNPJ'}</label>
                <input id="np-doc" className={INPUT} inputMode="numeric"
                  placeholder={form.type === 'Pessoa Física' ? '000.000.000-00' : '00.000.000/0000-00'}
                  value={form.document} onChange={(e) => set('document', maskDocumentInput(e.target.value, form.type))} />
              </div>
              <div>
                <label className={LABEL} htmlFor="np-tel">Telefone</label>
                <input id="np-tel" className={INPUT} inputMode="tel" placeholder="(00) 00000-0000"
                  value={form.phone} onChange={(e) => set('phone', maskPhoneInput(e.target.value))} />
              </div>
              <div>
                <label className={LABEL} htmlFor="np-email">E-mail</label>
                <input id="np-email" type="email" className={INPUT} placeholder="nome@exemplo.com.br"
                  value={form.email} onChange={(e) => set('email', e.target.value)} />
              </div>
              <div>
                <label className={LABEL} htmlFor="np-nasc">Nascimento</label>
                <input id="np-nasc" type="date" className={INPUT} value={form.birthDate} onChange={(e) => set('birthDate', e.target.value)} />
              </div>
              {(roles.includes('indicador') || roles.includes('fornecedor')) && (
                <div>
                  <label className={LABEL} htmlFor="np-pix">Chave PIX</label>
                  <input id="np-pix" className={INPUT} placeholder="Para comissão / pagamento"
                    value={form.pixKey} onChange={(e) => set('pixKey', e.target.value)} />
                </div>
              )}
              {roles.includes('fornecedor') && (
                <div className="sm:col-span-2">
                  <label className={LABEL} htmlFor="np-serv">Serviços prestados</label>
                  <input id="np-serv" className={INPUT} value={form.services}
                    onChange={(e) => set('services', e.target.value)} placeholder="Ex.: perícias, traduções, diligências" />
                </div>
              )}
            </div>

            {existing && (
              <div role="alert" className="relative mt-4 overflow-hidden rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-amber-400 to-orange-400" />
                <p className="flex items-center gap-2 font-extrabold"><Copy size={16} /> Esta pessoa já está cadastrada</p>
                <p className="mt-1.5">
                  <strong className="ij-break">{existing.name}</strong> já existe com este documento.
                  Nada de duplicar: abra a ficha e adicione o papel que falta.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <RoleBadges roles={existing.roles} />
                  {existing.clientId && (
                    <Link className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-2 text-[11px] md:min-h-0 font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]" href={`/clientes/${existing.clientId}`}>
                      Abrir a ficha e adicionar papel <ArrowRight size={13} />
                    </Link>
                  )}
                </div>
              </div>
            )}

            <label className={`mt-4 flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 transition ${form.isMinor ? 'border-violet-300 bg-violet-50 ring-2 ring-violet-500/20' : 'border-[#e3e8f2] bg-white hover:border-violet-200'}`}>
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-violet-600 sm:h-4 sm:w-4"
                checked={form.isMinor} onChange={(e) => set('isMinor', e.target.checked)} />
              <span>
                <span className="block text-sm font-extrabold text-slate-800">É menor de idade</span>
                <span className="block text-xs font-medium text-slate-500">Abre o cadastro rápido do responsável legal, sem sair da tela</span>
              </span>
              <ShieldCheck size={18} className="ml-auto shrink-0 text-violet-500" />
            </label>
          </div>

          {form.isMinor && (
            <fieldset className="relative overflow-hidden rounded-[18px] border border-violet-200 bg-violet-50/70 p-3.5 sm:p-5">
              <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-violet-500 to-blue-500" />
              <legend className="sr-only">Responsável legal (cadastro rápido)</legend>
              {sectionTitle(HeartHandshake, 'Responsável legal', 'Cadastro rápido, sem sair da tela — só pessoa física')}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL} htmlFor="np-resp-nome">Nome do responsável</label>
                  <input id="np-resp-nome" className={INPUT} placeholder="Nome completo"
                    value={guardian.name} onChange={(e) => setGuardian({ ...guardian, name: e.target.value })} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="np-resp-cpf">CPF (só pessoa física)</label>
                  <input id="np-resp-cpf" className={INPUT} inputMode="numeric" placeholder="000.000.000-00"
                    value={guardian.document} onChange={(e) => setGuardian({ ...guardian, document: maskDocumentInput(e.target.value, 'Pessoa Física') })} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="np-resp-parent">Parentesco</label>
                  <select id="np-resp-parent" className={INPUT} value={guardian.relationship} onChange={(e) => setGuardian({ ...guardian, relationship: e.target.value })}>
                    <option value="mae">Mãe</option><option value="pai">Pai</option><option value="outro">Outro responsável</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL} htmlFor="np-resp-guarda">Guarda</label>
                  <select id="np-resp-guarda" className={INPUT} value={guardian.guardianshipType} onChange={(e) => setGuardian({ ...guardian, guardianshipType: e.target.value })}>
                    <option value="">Não informado</option>
                    <option value="guarda compartilhada">Guarda compartilhada (exige os dois ou dispensa)</option>
                    <option value="guarda unilateral">Guarda unilateral</option>
                    <option value="tutela">Tutela</option><option value="curatela">Curatela</option>
                  </select>
                </div>
                <div>
                  <label className={LABEL} htmlFor="np-resp-nasc">Nascimento do responsável</label>
                  <input id="np-resp-nasc" type="date" className={INPUT} value={guardian.birthDate} onChange={(e) => setGuardian({ ...guardian, birthDate: e.target.value })} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="np-resp-tel">Telefone do responsável</label>
                  <input id="np-resp-tel" className={INPUT} inputMode="tel" placeholder="(00) 00000-0000"
                    value={guardian.phone} onChange={(e) => setGuardian({ ...guardian, phone: maskPhoneInput(e.target.value) })} />
                </div>
              </div>
            </fieldset>
          )}

          {msg && (
            <p role="alert" className={`flex items-start gap-2.5 rounded-2xl border p-4 text-sm font-semibold ${created ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
              <AlertTriangle size={17} className="mt-0.5 shrink-0" /> {msg}
            </p>
          )}
        </div>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-[#e3e8f2] bg-white/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 backdrop-blur sm:px-5 sm:py-4">
          <button type="button" onClick={onClose} className={`${BTN_GHOST} flex-1 sm:flex-none`}>{created ? 'Fechar' : 'Cancelar'}</button>
          <button type="submit" disabled={saving || created || Boolean(existing)} className={`${BTN_PRIMARY} flex-1 sm:flex-none`}>
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Plus size={16} />}
            {saving ? 'Salvando…' : 'Salvar parceiro'}
          </button>
        </div>
      </form>
    </div>
  )
}
