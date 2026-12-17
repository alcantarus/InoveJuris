'use client'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle, Briefcase, CalendarDays, ChevronDown, Clock, Coins, Copy,
  FileText, HeartHandshake, History, IdCard, Inbox, Link as LinkIcon,
  Loader2, Mail, MapPin, Phone, Plus, Power, PowerOff, Receipt, RefreshCw,
  Scale, ShieldCheck, Truck, User, Wallet,
} from 'lucide-react'
import { BtnAcao } from '@/components/BtnAcao'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import {
  fetchParceiros, fetchFichaExtras, grantRole, endRole, makeIndicator,
  createGuardianQuick, searchGuardianCandidates, activeCount, updateParceiroDados, swapGuardians,
  registerCommissionPayment, toggleCommissionPaid, fetchIndicatorTokens,
  generateFixedPortalLink, generateTempPortalLink, togglePortalToken,
} from '@/lib/parceiros/api-client'
import {
  ROLE_LABELS, ageAlert, ageOn, canEndClientRole, sharedCustodyCheck, validateGuardianQuick,
  validateGuardianCandidate, type GuardianCandidate,
  commissionTotals, commissionRowState, portalLink, portalTokenStatus, tempLinkExpiry,
  formatBRL, brlInputValue, filterCommissionContracts, groupPaymentsByContract,
  activeFixedToken, validateCommissionPaymentInput, SingleFlight, onlyDigits,
  type Parceiro, type ParceiroRole,
} from './parceiros-logic'
import { RoleBadges } from './ParceirosPage'

// ---------------------------------------------------------------------------
// Skin Synapse da ficha: Plus Jakarta Sans (fonte global do sistema), fundo
// #f3f7fb, primária #2563eb, ciano #06b6d4, gradiente azul→ciano, cards
// brancos de raio 16–18px, borda #e3e8f2 e sombra suave — o mesmo vocabulário
// visual da aba Indicador.
// ---------------------------------------------------------------------------
const INPUT = 'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const BTN = 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-xs font-bold md:min-h-0 text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 disabled:opacity-50'
const BTN_PRIMARY = 'min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition hover:from-blue-700 hover:to-cyan-600 disabled:opacity-50'
const CARD = 'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'
const LABEL = 'text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const TABLE_HEAD = 'border-b border-[#dfe8f3] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] text-left text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]'
export type FichaTab = 'dados' | ParceiroRole | 'historico'
export interface FichaPanelTabDef { id: FichaTab; label: string; count?: number }

/** Data (com ou sem hora) sempre em pt-BR, sem deslocar o dia pelo fuso. */
const formatDateOnlyBR = (value?: string | null) => {
  if (!value) return '—'
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) return `${match[3]}/${match[2]}/${match[1]}`
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('pt-BR')
}
const formatDocument = (value?: string | null) => {
  const digits = onlyDigits(value)
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return value || '—'
}
const formatPhone = (value?: string | null) => {
  const digits = onlyDigits(value)
  if (digits.length === 11) return digits.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3')
  if (digits.length === 10) return digits.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3')
  return value || '—'
}
const formatCep = (value?: string | null) => {
  const digits = onlyDigits(value)
  return digits.length === 8 ? digits.replace(/(\d{5})(\d{3})/, '$1-$2') : value || '—'
}
/** Número CNJ de 20 dígitos ganha a máscara oficial; o resto fica como veio. */
const formatProcessNumber = (value?: string | null) => {
  const digits = onlyDigits(value)
  if (digits.length === 20) {
    return digits.replace(/(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})/, '$1-$2.$3.$4.$5.$6')
  }
  return value || '—'
}
const initials = (name: string) =>
  name.trim().split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?'

/** Tom da pill por situação (contrato, processo, conta, cadastro). */
const statusTone = (status?: string | null) => {
  const text = String(status || '').toLowerCase()
  if (/cancelad|encerrad|arquivad|baixad|inativ|estornad/.test(text)) {
    return { pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-400' }
  }
  if (/quitad|conclu|pago|ativ|deferid|procedente/.test(text)) {
    return { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
  }
  if (/atrasad|vencid|pendente|aguardando|análise|analise|suspens/.test(text)) {
    return { pill: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' }
  }
  if (/pro bono/.test(text)) return { pill: 'border-violet-200 bg-violet-50 text-violet-700', dot: 'bg-violet-500' }
  if (/financiad|parcial|prorrogad/.test(text)) {
    return { pill: 'border-cyan-200 bg-cyan-50 text-cyan-700', dot: 'bg-cyan-500' }
  }
  return { pill: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' }
}

function StatusPill({ status }: { status?: string | null }) {
  if (!status) return <span className="text-slate-400">—</span>
  const tone = statusTone(status)
  return (
    <span className={`syn-pill border ${tone.pill}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone.dot}`} />
      {status}
    </span>
  )
}

/** Cartão de resumo com a faixa gradiente no topo (padrão da aba Indicador). */
function KpiCard({ icon: Icon, label, value, sub, accent = 'from-blue-600 to-cyan-500' }: {
  icon: React.ElementType; label: string; value: React.ReactNode; sub?: React.ReactNode; accent?: string
}) {
  return (
    <div className={`${CARD} min-w-0 p-3 sm:p-4`}>
      <span className={`absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r ${accent}`} />
      <p className={`flex items-center gap-1.5 ${LABEL}`}><Icon size={13} className="text-blue-600" /> {label}</p>
      <p className="ij-break mt-1.5 text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">{value}</p>
      {sub && <p className="ij-break mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  )
}

function SectionTitle({ icon: Icon, title, sub }: { icon: React.ElementType; title: string; sub?: string }) {
  return (
    <div className="mb-3 flex items-start gap-2.5">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
        <Icon size={16} />
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-extrabold tracking-tight text-slate-900">{title}</h3>
        {sub && <p className="text-xs text-slate-500">{sub}</p>}
      </div>
    </div>
  )
}

/** Estado vazio desenhado: ícone em círculo, título e explicação curta. */
function EmptyState({ icon: Icon = Inbox, title, text }: { icon?: React.ElementType; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 sm:px-6 py-5 sm:py-10 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full border border-dashed border-[#c9d8ee] bg-[#f6faff] text-blue-500">
        <Icon size={20} />
      </span>
      <p className="text-sm font-bold text-slate-700">{title}</p>
      {text && <p className="max-w-sm text-xs leading-relaxed text-slate-500">{text}</p>}
    </div>
  )
}

function Field({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] px-3 py-2.5 sm:px-3.5 sm:py-3 ${className}`}>
      <dt className={LABEL}>{label}</dt>
      <dd className="ij-break mt-1 text-sm font-semibold text-slate-800">{children}</dd>
    </div>
  )
}

/** Ficha única: abas conforme os papéis da pessoa. Renderizada na ficha /clientes/[id]. */
export function ParceiroFichaPanel({ clientId, tab: controlledTab, onTabsChange, tabBar, headerExtra }: {
  clientId: number
  /** Aba ativa controlada pela barra única da ficha ('none' = conteúdo da página). */
  tab?: FichaTab | 'none'
  onTabsChange?: (tabs: FichaPanelTabDef[]) => void
  /** Barra única de abas da ficha; sem ela, o painel mostra a sua própria. */
  tabBar?: React.ReactNode
  /** Ações extras da ficha (onboarding, tags) sob o cabeçalho único. */
  headerExtra?: React.ReactNode
}) {
  const { user, can, permissionsReady } = useAuth()
  const canSeeMinor = permissionsReady && can('clients.minor.read')
  const [p, setP] = useState<Parceiro | null>(null)
  const [extras, setExtras] = useState<Awaited<ReturnType<typeof fetchFichaExtras>> | null>(null)
  const [internalTab, setTab] = useState<FichaTab>('dados')
  const tab = controlledTab ?? internalTab
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const [waiver, setWaiver] = useState('')
  const [swap, setSwap] = useState<{ mode: 'existing' | 'new'; selected: GuardianCandidate | null; name: string; document: string; birthDate: string; relationship: string; reason: string }>({ mode: 'existing', selected: null, name: '', document: '', birthDate: '', relationship: 'mae', reason: '' })

  const load = useCallback(async () => {
    const data = await fetchParceiros()
    const found = data.parceiros.find((x) => x.clientId === clientId) || null
    setP(found)
    if (found) setExtras(await fetchFichaExtras(found))
  }, [clientId])
  useEffect(() => { void load().catch((e) => setMsg(e?.message || 'Erro ao carregar papéis.')) }, [load])

  const tabs = useMemo<Array<{ id: FichaTab; label: string; icon: React.ElementType; count?: number }>>(() => {
    if (!p) return [{ id: 'dados', label: 'Dados', icon: IdCard }]
    const t: Array<{ id: FichaTab; label: string; icon: React.ElementType; count?: number }> = [
      { id: 'dados', label: 'Dados', icon: IdCard },
    ]
    if (p.roles.includes('cliente')) {
      t.push({ id: 'cliente', label: 'Cliente', icon: Briefcase, count: (extras?.processes.length || 0) + (extras?.contracts.length || 0) })
    }
    if (p.roles.includes('indicador')) {
      t.push({ id: 'indicador', label: 'Indicador', icon: Coins, count: extras?.indicatedContracts.length })
    }
    if (p.roles.includes('fornecedor')) {
      t.push({ id: 'fornecedor', label: 'Fornecedor', icon: Truck, count: extras?.payablesAvailable ? extras.payables.length : undefined })
    }
    if (p.roles.includes('responsavel') || p.isMinor) {
      t.push({ id: 'responsavel', label: 'Responsável', icon: HeartHandshake, count: p.guardianOf.length + p.guardians.length })
    }
    t.push({ id: 'historico', label: 'Histórico de papéis', icon: History, count: p.roleHistory.length || undefined })
    return t
  }, [p, extras])

  useEffect(() => {
    onTabsChange?.(tabs.map(({ id, label, count }) => ({ id, label, count })))
  }, [tabs, onTabsChange])

  if (!p) return (
    <div className={`${CARD} flex items-center gap-2 p-3.5 sm:p-5 text-sm text-slate-500`} role="status">
      <Loader2 className="animate-spin text-blue-600" size={16} /> Carregando papéis do parceiro…{msg}
    </div>
  )
  if (p.isMinor && !canSeeMinor) {
    return (
      <div role="alert" className="flex gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        <AlertTriangle size={18} className="shrink-0" /> Cadastro de menor: detalhes restritos para quem não tem a permissão de leitura de menor.
      </div>
    )
  }
  const alert = ageAlert(p.birthDate)
  const totals = commissionTotals(extras?.commission || [])
  const custody = sharedCustodyCheck(p.guardians, waiver)
  const age = ageOn(p.birthDate)

  const act = async (fn: () => Promise<{ error: string | null }>, ok: string) => {
    setBusy(true); setMsg('')
    const r = await fn(); setBusy(false)
    setMsg(r.error || ok); if (!r.error) void load()
  }
  const endClient = () => {
    const check = canEndClientRole({ activeContracts: activeCount(extras?.contracts || []), activeProcesses: activeCount(extras?.processes || []) })
    if (!check.allowed) return setMsg(check.reason)
    const reason = window.prompt('Motivo para encerrar o papel de cliente:') || ''
    if (reason) void act(() => endRole(clientId, 'cliente', reason), 'Papel de cliente encerrado (histórico preservado).')
  }
  const swapGuardian = async (e: React.FormEvent) => {
    e.preventDefault()
    const errs: string[] = []
    let guardianId: number | null = null
    let reusedExisting = false
    if (swap.mode === 'existing') {
      if (!swap.selected) errs.push('Busque e selecione a pessoa já cadastrada que será responsável.')
      else {
        errs.push(...validateGuardianCandidate(swap.selected, clientId))
        if (p.guardians.some((g) => g.minorId === swap.selected!.clientId)) {
          errs.push('Esta pessoa já é responsável vigente deste menor.')
        }
        guardianId = swap.selected.clientId
        reusedExisting = true
      }
    } else {
      errs.push(...validateGuardianQuick({ name: swap.name, document: swap.document, birthDate: swap.birthDate, type: 'Pessoa Física' }))
    }
    if (!swap.reason.trim()) errs.push('Informe o motivo da troca (ex.: mudança de guarda, falecimento).')
    if (errs.length) return setMsg(errs.join(' '))
    setBusy(true)
    if (swap.mode === 'new') {
      const g = await createGuardianQuick(swap, user?.id ?? null, clientId)
      if (g.error || !g.clientId) { setBusy(false); return setMsg(g.error || 'Não foi possível cadastrar o novo responsável.') }
      guardianId = g.clientId
      reusedExisting = Boolean(g.reused)
    }
    // Mantém os demais responsáveis vigentes (guarda compartilhada) e troca
    // o principal. RPC v2 (F3) encerra quem saiu com motivo/histórico;
    // pré-F3 cai para a RPC antiga.
    const kept = p.guardians
      .filter((guardian) => !guardian.isPrimary && guardian.minorId !== guardianId)
      .map((guardian) => ({
        related_client_id: guardian.minorId,
        relationship_type: (guardian.relationshipLabel === 'mãe' ? 'mae' : guardian.relationshipLabel === 'pai' ? 'pai' : 'outro') as 'mae' | 'pai' | 'outro',
        relationship_label: guardian.relationshipLabel || 'responsável legal',
        guardianship_type: guardian.guardianshipType || null,
        is_primary: false,
      }))
    const saved = await swapGuardians({
      clientId,
      guardians: [
        {
          related_client_id: guardianId!,
          relationship_type: (swap.relationship === 'mae' || swap.relationship === 'pai' ? swap.relationship : 'outro') as 'mae' | 'pai' | 'outro',
          relationship_label: swap.relationship === 'mae' ? 'mãe' : swap.relationship === 'pai' ? 'pai' : 'responsável legal',
          guardianship_type: null,
          is_primary: true,
        },
        ...kept,
      ],
      reason: swap.reason,
      userId: user?.id ?? null,
    })
    // Mesma pessoa, novo papel: concede Responsável sem duplicar cadastro.
    let grantNote = ''
    if (!saved.error) {
      const granted = await grantRole(guardianId!, 'responsavel', 'vinculo_responsavel')
      if (granted.error) grantNote = ` Vínculo salvo, mas o papel Responsável não foi concedido: ${granted.error}`
    }
    setBusy(false)
    setMsg(
      saved.error
        ? `${reusedExisting ? 'Pessoa existente localizada' : 'Novo responsável criado'}, mas o vínculo falhou: ${saved.error}`
        : `${reusedExisting ? 'Responsável vinculado a partir do cadastro existente (sem duplicar)' : 'Responsável trocado'}${saved.usedV2 ? ' com histórico preservado' : ''}. Motivo: ${swap.reason}${grantNote}`
    )
    if (!saved.error) {
      setSwap({ mode: 'existing', selected: null, name: '', document: '', birthDate: '', relationship: 'mae', reason: '' })
      void load()
    }
  }

  return (
    <section aria-label="Parceiro e papéis" className={`${CARD} bg-[#f3f7fb] p-3.5 sm:p-5`}>
      <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />

      {/* Cabeçalho: identidade, selos de papel e ações de papel */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          <div aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-lg sm:h-14 sm:w-14 sm:text-xl font-extrabold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
            {initials(p.name)}
          </div>
          <div className="min-w-0">
            <p className={LABEL}>Parceiro · cadastro único</p>
            <h2 className="mt-0.5 break-words text-[20px] font-extrabold leading-tight sm:text-xl tracking-tight text-slate-900">{p.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <RoleBadges roles={p.roles} />
              {p.status && <StatusPill status={p.status} />}
              {p.isMinor && (
                <span className="syn-pill border border-violet-200 bg-violet-50 text-violet-700">
                  <ShieldCheck size={12} /> Menor{age !== null ? ` · ${age} anos` : ''}
                </span>
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-500">
              {p.document && <span className="inline-flex items-center gap-1.5"><IdCard size={13} className="text-slate-400" /> {formatDocument(p.document)}</span>}
              {p.phone && <span className="inline-flex items-center gap-1.5"><Phone size={13} className="text-slate-400" /> {formatPhone(p.phone)}</span>}
              {p.email && <span className="inline-flex min-w-0 items-center gap-1.5"><Mail size={13} className="shrink-0 text-slate-400" /> <span className="break-all">{p.email}</span></span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:[&>button]:flex-1 lg:justify-end">
          {!p.roles.includes('indicador') && <button disabled={busy} className={BTN} onClick={() => act(() => makeIndicator(p, user?.id ?? null), 'Agora também é indicador — comissão e portal na aba Indicador.')}><Plus size={14} /> Tornar indicador</button>}
          {!p.roles.includes('cliente') && <button disabled={busy} className={BTN} onClick={() => act(() => grantRole(clientId, 'cliente'), 'Agora também é cliente, sem recadastro.')}><Plus size={14} /> Tornar cliente</button>}
          {!p.roles.includes('fornecedor') && <button disabled={busy} className={BTN} onClick={() => act(() => grantRole(clientId, 'fornecedor'), 'Papel de fornecedor concedido.')}><Plus size={14} /> Tornar fornecedor</button>}
          {p.roles.includes('cliente') && <button disabled={busy} className={`${BTN} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700`} onClick={endClient}>Encerrar papel cliente</button>}
        </div>
      </div>

      {headerExtra}

      {alert && (
        <p role="status" className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-semibold text-amber-800">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-500" /> {alert.label}
        </p>
      )}
      {msg && (
        <p role="status" className="mt-4 rounded-2xl border border-blue-200 bg-blue-50 p-3.5 text-sm font-medium text-blue-800">{msg}</p>
      )}

      {/* Barra única de abas da ficha (injetada pela página) ou, sem ela,
          as abas por papel do próprio painel. */}
      {tabBar ?? (
      <div role="tablist" aria-label="Abas da ficha" className="syn-scroll ij-tabbar mt-4 sm:mt-5 flex max-w-full overflow-x-auto rounded-2xl border border-[#e3e8f2] bg-white p-1.5 shadow-[0_2px_6px_rgba(20,35,70,.04)]">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2.5 md:min-h-0 text-xs font-bold transition-all ${tab === t.id ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]' : 'text-slate-500 hover:bg-[#f6faff] hover:text-blue-700'}`}>
            <t.icon size={15} /> {t.label}
            {typeof t.count === 'number' && (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${tab === t.id ? 'bg-white/25 text-white' : 'bg-[#edf5ff] text-blue-700'}`}>{t.count}</span>
            )}
          </button>
        ))}
      </div>
      )}

      {tab !== 'none' && (
      <div className="mt-4 sm:mt-5 text-sm text-slate-700">
        {tab === 'dados' && <DadosTab p={p} age={age} userId={user?.id ?? null} onSaved={(text) => { setMsg(text); void load() }} />}
        {tab === 'cliente' && <ClienteTab p={p} extras={extras} />}
        {tab === 'indicador' && (
          <IndicadorTab p={p} extras={extras} totals={totals} busy={busy}
            onMsg={setMsg} onReload={() => void load()} />
        )}
        {tab === 'fornecedor' && <FornecedorTab p={p} extras={extras} clientId={clientId} onMsg={setMsg} />}
        {tab === 'responsavel' && (
          <ResponsavelTab p={p} custody={custody} waiver={waiver} setWaiver={setWaiver}
            swap={swap} setSwap={setSwap} busy={busy} clientId={clientId}
            onSwap={swapGuardian} onMsg={setMsg} />
        )}
        {tab === 'historico' && <HistoricoTab p={p} />}
      </div>
      )}
    </section>
  )
}

type FichaExtras = Awaited<ReturnType<typeof fetchFichaExtras>>

function DadosTab({ p, age, userId, onSaved }: {
  p: Parceiro; age: number | null; userId: number | null; onSaved: (msg: string) => void
}) {
  const address = [
    [p.address, p.addressNumber].filter(Boolean).join(', '),
    p.addressComplement, p.neighborhood,
    p.city && p.uf ? `${p.city}/${p.uf}` : p.city || p.uf,
    p.cep ? `CEP ${formatCep(p.cep)}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <div className="space-y-4 sm:space-y-5">
      <div className={`${CARD} p-3.5 sm:p-5`}>
        <SectionTitle icon={IdCard} title="Identificação" sub="Quem é esta pessoa no cadastro único" />
        <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
          <Field label="Nome completo" className="col-span-2 lg:col-span-1">{p.name}</Field>
          <Field label={onlyDigits(p.document).length === 14 ? 'CNPJ' : 'CPF'}>{formatDocument(p.document)}</Field>
          <Field label="Tipo">{p.type || '—'}</Field>
          <Field label="Nascimento">
            {formatDateOnlyBR(p.birthDate)}{age !== null && p.birthDate ? <span className="font-medium text-slate-500"> · {age} anos</span> : ''}
          </Field>
          <Field label="Situação">{p.status ? <StatusPill status={p.status} /> : '—'}</Field>
          <Field label="Papéis"><RoleBadges roles={p.roles} /></Field>
          <Field label="Estado civil">{p.civilStatus || '—'}</Field>
          <Field label="Nacionalidade">{p.nationality || '—'}</Field>
          <Field label="Profissão">{p.profession || '—'}</Field>
          <Field label="PIS/NIS/NIT">{p.pisNisNit || '—'}</Field>
        </dl>
      </div>

      <div className="grid gap-3 sm:gap-5 lg:grid-cols-2">
        <div className={`${CARD} p-3.5 sm:p-5`}>
          <SectionTitle icon={Phone} title="Contato" sub="Como falar com esta pessoa" />
          <dl className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <Field label="Telefone">{formatPhone(p.phone)}</Field>
            <Field label="E-mail" className="col-span-2 sm:col-span-1">{p.email || '—'}</Field>
            <Field label="Chave PIX" className="col-span-2">{p.pixKey || '—'}</Field>
          </dl>
        </div>
        <div className={`${CARD} p-3.5 sm:p-5`}>
          <SectionTitle icon={MapPin} title="Endereço" sub="Onde esta pessoa mora ou está sediada" />
          <dl className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <Field label="Endereço completo" className="col-span-2">{address || '—'}</Field>
            <Field label="Cidade / UF">{p.city || p.uf ? [p.city, p.uf].filter(Boolean).join('/') : '—'}</Field>
            <Field label="CEP">{formatCep(p.cep)}</Field>
          </dl>
        </div>
      </div>

      <DadosForm key={p.key + (p.address || '') + (p.phone || '')} p={p} userId={userId} onSaved={onSaved} />
    </div>
  )
}

function ClienteTab({ p, extras }: { p: Parceiro; extras: FichaExtras | null }) {
  const processes = extras?.processes || []
  const contracts = extras?.contracts || []
  const openContracts = contracts.filter((c: any) => !/cancelad/i.test(String(c.status || '')))
  const totalValue = openContracts.reduce((acc: number, c: any) => acc + Number(c.contractValue || 0), 0)
  const received = openContracts.reduce((acc: number, c: any) => acc + Number(c.amountReceived || 0), 0)
  const receivable = Math.max(totalValue - received, 0)

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4" aria-label="Resumo do cliente">
        <KpiCard icon={Scale} label="Processos" value={processes.length}
          sub={`${activeCount(processes)} em andamento`} />
        <KpiCard icon={FileText} label="Contratos" value={contracts.length}
          sub={`${activeCount(contracts)} vigente(s)`} />
        <KpiCard icon={Wallet} label="Valor em contratos" value={formatBRL(totalValue)}
          sub={received > 0 ? <>Recebido: <strong className="text-emerald-700">{formatBRL(received)}</strong></> : 'Sem recebimentos registrados'} />
        <KpiCard icon={Receipt} label="A receber" value={formatBRL(receivable)}
          sub={extras?.referredBy ? <>Quem indicou: <strong className="text-slate-700">{extras.referredBy}</strong></> : `Situação do cadastro: ${p.status || '—'}`}
          accent="from-cyan-500 to-blue-600" />
      </div>

      <div className={CARD}>
        <div className="p-3.5 pb-0 sm:p-5 sm:pb-0">
          <SectionTitle icon={FileText} title="Contratos" sub="Acordos firmados com este cliente" />
        </div>
        {contracts.length === 0 ? (
          <EmptyState icon={FileText} title="Nenhum contrato ainda"
            text="Quando um contrato for firmado com este cliente, ele aparece aqui com data, valor e situação." />
        ) : (
          <>
            <div className="syn-scroll ij-table-wrap hidden min-w-0 overflow-x-auto xl:block">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className="px-3.5 sm:px-5 py-3">Contrato</th>
                    <th className="px-3.5 sm:px-5 py-3">Data</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right">Valor</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right">Recebido</th>
                    <th className="px-3.5 sm:px-5 py-3">Situação</th>
                    <th className="px-3.5 sm:px-5 py-3">Indicador / comissão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e8eef5]">
                  {contracts.map((c: any) => (
                    <tr key={c.id} className="transition-colors hover:bg-[#f6faff]">
                      <td className="px-3.5 sm:px-5 py-3.5">
                        <div className="font-bold text-slate-800">{c.product || `Contrato nº ${c.contractNumber || c.id}`}</div>
                        <div className="mt-0.5 text-xs text-slate-400">
                          {c.processNumber ? `Processo ${formatProcessNumber(c.processNumber)}` : `ID ${c.id}`}
                          {c.paymentMethod ? ` · ${c.paymentMethod}` : ''}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 font-medium text-slate-600">{formatDateOnlyBR(c.contractDate)}</td>
                      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 text-right font-extrabold text-slate-900">{formatBRL(Number(c.contractValue || 0))}</td>
                      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 text-right font-semibold text-emerald-700">
                        {Number(c.amountReceived || 0) > 0 ? formatBRL(Number(c.amountReceived)) : <span className="font-medium text-slate-400">—</span>}
                      </td>
                      <td className="px-3.5 sm:px-5 py-3.5"><StatusPill status={c.status} /></td>
                      <td className="px-3.5 sm:px-5 py-3.5 text-slate-600">
                        {c.indicator_id ? (
                          <>
                            <span className="font-semibold text-slate-700">{c.indicators?.name || extras?.referredBy || 'Indicador'}</span>
                            <span className="block text-xs text-slate-400">
                              Comissão de {formatBRL(Number(c.commissionValue || 0))}
                              {c.commissionPercent ? ` (${c.commissionPercent}%)` : ''}
                            </span>
                          </>
                        ) : <span className="text-slate-400">Sem indicador</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-[#e8eef5] xl:hidden">
              {contracts.map((c: any) => (
                <div key={c.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words font-bold text-slate-800">{c.product || `Contrato nº ${c.contractNumber || c.id}`}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {formatDateOnlyBR(c.contractDate)}
                        {c.processNumber ? ` · Processo ${formatProcessNumber(c.processNumber)}` : ''}
                      </p>
                    </div>
                    <StatusPill status={c.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MobileField label="Valor"><span className="font-extrabold text-slate-900">{formatBRL(Number(c.contractValue || 0))}</span></MobileField>
                    <MobileField label="Recebido">
                      {Number(c.amountReceived || 0) > 0
                        ? <span className="font-semibold text-emerald-700">{formatBRL(Number(c.amountReceived))}</span> : '—'}
                    </MobileField>
                    {c.indicator_id && (
                      <MobileField label="Indicador / comissão" className="col-span-2">
                        {c.indicators?.name || extras?.referredBy || 'Indicador'} · {formatBRL(Number(c.commissionValue || 0))}
                        {c.commissionPercent ? ` (${c.commissionPercent}%)` : ''}
                      </MobileField>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className={CARD}>
        <div className="p-3.5 pb-0 sm:p-5 sm:pb-0">
          <SectionTitle icon={Scale} title="Processos" sub="Causas vinculadas a este cliente" />
        </div>
        {processes.length === 0 ? (
          <EmptyState icon={Scale} title="Nenhum processo vinculado"
            text="Quando um processo for vinculado a este cliente, ele aparece aqui com número, área e situação." />
        ) : (
          <>
            <div className="syn-scroll ij-table-wrap hidden min-w-0 overflow-x-auto xl:block">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className="px-3.5 sm:px-5 py-3">Número</th>
                    <th className="px-3.5 sm:px-5 py-3">Área</th>
                    <th className="px-3.5 sm:px-5 py-3">Órgão / vara</th>
                    <th className="px-3.5 sm:px-5 py-3">Fase</th>
                    <th className="px-3.5 sm:px-5 py-3">Distribuição</th>
                    <th className="px-3.5 sm:px-5 py-3">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e8eef5]">
                  {processes.map((r: any) => (
                    <tr key={r.id} className="transition-colors hover:bg-[#f6faff]">
                      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 font-mono text-[13px] font-bold text-blue-700">{formatProcessNumber(r.number)}</td>
                      <td className="px-3.5 sm:px-5 py-3.5">
                        {r.type
                          ? <span className="syn-pill border border-blue-200 bg-[#edf5ff] text-blue-700">{r.type}</span>
                          : <span className="text-slate-400">—</span>}
                      </td>
                      <td className="px-3.5 sm:px-5 py-3.5 font-medium text-slate-600">
                        {[r.court, r.comarca].filter(Boolean).join(' · ') || r.tribunal || '—'}
                      </td>
                      <td className="px-3.5 sm:px-5 py-3.5 font-medium text-slate-600">{r.phase || '—'}</td>
                      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 font-medium text-slate-600">{formatDateOnlyBR(r.distribution_date)}</td>
                      <td className="px-3.5 sm:px-5 py-3.5"><StatusPill status={r.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-[#e8eef5] xl:hidden">
              {processes.map((r: any) => (
                <div key={r.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="break-all font-mono text-[13px] font-bold text-blue-700">{formatProcessNumber(r.number)}</p>
                    <StatusPill status={r.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MobileField label="Área">{r.type || '—'}</MobileField>
                    <MobileField label="Distribuição">{formatDateOnlyBR(r.distribution_date)}</MobileField>
                    <MobileField label="Órgão / vara">{[r.court, r.comarca].filter(Boolean).join(' · ') || r.tribunal || '—'}</MobileField>
                    <MobileField label="Fase">{r.phase || '—'}</MobileField>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function FornecedorTab({ p, extras, clientId, onMsg }: {
  p: Parceiro; extras: FichaExtras | null; clientId: number; onMsg: (m: string) => void
}) {
  const payables = extras?.payables || []
  const open = payables.filter((r: any) => !/pago|quitado|cancelad/i.test(String(r.status || '')))
  const paid = payables.filter((r: any) => /pago|quitado/i.test(String(r.status || '')))
  const amount = (r: any) => Number(r.amount || r.value || 0)
  const openTotal = open.reduce((acc: number, r: any) => acc + amount(r), 0)
  const paidTotal = paid.reduce((acc: number, r: any) => acc + amount(r), 0)
  const today = new Date().toISOString().slice(0, 10)
  const overdue = (r: any) =>
    r.due_date && String(r.due_date).slice(0, 10) < today && !/pago|quitado|cancelad/i.test(String(r.status || ''))

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4" aria-label="Resumo do fornecedor">
        <KpiCard icon={Truck} label="Serviços prestados" value={p.supplierServices || 'Não informado'}
          sub="O que este fornecedor faz para o escritório" accent="from-emerald-500 to-cyan-500" />
        <KpiCard icon={Wallet} label="Chave PIX" value={p.pixKey || 'Não informada'}
          sub="Para onde vão os pagamentos" accent="from-emerald-500 to-cyan-500" />
        <KpiCard icon={Receipt} label="Contas em aberto" value={extras?.payablesAvailable ? formatBRL(openTotal) : '—'}
          sub={extras?.payablesAvailable ? `${open.length} conta(s) aguardando pagamento` : 'Contas a pagar ainda não ativadas'} />
        <KpiCard icon={Coins} label="Já pago" value={extras?.payablesAvailable ? formatBRL(paidTotal) : '—'}
          sub={extras?.payablesAvailable ? `${paid.length} conta(s) quitada(s)` : 'Nada é inventado aqui'} />
      </div>

      <div className={CARD}>
        <div className="p-3.5 pb-0 sm:p-5 sm:pb-0">
          <SectionTitle icon={Receipt} title="Contas a pagar" sub="O que o escritório deve a este fornecedor" />
        </div>
        {!extras?.payablesAvailable ? (
          <EmptyState icon={Receipt} title="Contas a pagar ainda não ativadas"
            text="A estrutura de contas de fornecedores ainda não existe no banco — quando for ativada, as contas aparecem aqui. Nada é inventado." />
        ) : payables.length === 0 ? (
          <EmptyState icon={Receipt} title="Nenhuma conta registrada"
            text="Este fornecedor não tem contas a pagar no momento." />
        ) : (
          <>
            <div className="syn-scroll ij-table-wrap hidden min-w-0 overflow-x-auto xl:block">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className="px-3.5 sm:px-5 py-3">Descrição</th>
                    <th className="px-3.5 sm:px-5 py-3">Vencimento</th>
                    <th className="px-3.5 sm:px-5 py-3 text-right">Valor</th>
                    <th className="px-3.5 sm:px-5 py-3">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e8eef5]">
                  {payables.map((r: any) => (
                    <tr key={r.id} className="transition-colors hover:bg-[#f6faff]">
                      <td className="px-3.5 sm:px-5 py-3.5 font-bold text-slate-800">{r.description || 'Conta'}</td>
                      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 font-medium text-slate-600">
                        {formatDateOnlyBR(r.due_date)}
                        {overdue(r) && <span className="syn-pill ml-2 border border-rose-200 bg-rose-50 text-rose-700">Vencida</span>}
                      </td>
                      <td className="whitespace-nowrap px-3.5 sm:px-5 py-3.5 text-right font-extrabold text-slate-900">{formatBRL(amount(r))}</td>
                      <td className="px-3.5 sm:px-5 py-3.5"><StatusPill status={r.status || 'Aberta'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-[#e8eef5] xl:hidden">
              {payables.map((r: any) => (
                <div key={r.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="break-words font-bold text-slate-800">{r.description || 'Conta'}</p>
                    <StatusPill status={r.status || 'Aberta'} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <MobileField label="Vencimento">
                      {formatDateOnlyBR(r.due_date)}{overdue(r) ? ' · vencida' : ''}
                    </MobileField>
                    <MobileField label="Valor"><span className="font-extrabold text-slate-900">{formatBRL(amount(r))}</span></MobileField>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <SupplierForm clientId={clientId} initialServices={p.supplierServices || ''} initialPix={p.pixKey || ''} onMsg={onMsg} />
    </div>
  )
}

function GuardianCard({ name, href, relationship, guardianshipType, validUntil, isPrimary }: {
  name: string; href: string; relationship?: string | null
  guardianshipType?: string | null; validUntil?: string | null; isPrimary?: boolean
}) {
  return (
    <div className={`${CARD} flex items-start gap-3.5 p-4`}>
      <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-violet-500 to-blue-500" />
      <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-blue-600 text-sm font-extrabold text-white">
        {initials(name)}
      </span>
      <div className="min-w-0">
        <Link className="ij-break inline-flex min-h-[44px] items-center font-extrabold text-slate-900 underline-offset-2 hover:text-blue-700 hover:underline md:min-h-0" href={href}>{name}</Link>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <span className="syn-pill border border-violet-200 bg-violet-50 text-violet-700">{relationship || 'responsável legal'}</span>
          {isPrimary && <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">Principal</span>}
          {guardianshipType && <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-600">{guardianshipType}</span>}
        </div>
        {validUntil && (
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <CalendarDays size={13} className="text-slate-400" /> Vínculo até {formatDateOnlyBR(validUntil)}
          </p>
        )}
      </div>
    </div>
  )
}

function ResponsavelTab({ p, custody, waiver, setWaiver, swap, setSwap, busy, clientId, onSwap, onMsg }: {
  p: Parceiro
  custody: { ok: boolean; message: string }
  waiver: string; setWaiver: (v: string) => void
  swap: { mode: 'existing' | 'new'; selected: GuardianCandidate | null; name: string; document: string; birthDate: string; relationship: string; reason: string }
  setSwap: (v: { mode: 'existing' | 'new'; selected: GuardianCandidate | null; name: string; document: string; birthDate: string; relationship: string; reason: string }) => void
  busy: boolean; clientId: number
  onSwap: (e: React.FormEvent) => void; onMsg: (m: string) => void
}) {
  const [search, setSearch] = useState('')
  const [candidates, setCandidates] = useState<GuardianCandidate[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [dupe, setDupe] = useState<GuardianCandidate | null>(null)
  useEffect(() => {
    const term = search.trim()
    if (swap.mode !== 'existing' || (term.length < 2 && onlyDigits(term).length < 3)) {
      setCandidates([]); setSearched(false); return
    }
    let cancelled = false
    setSearching(true)
    const timer = setTimeout(() => {
      void searchGuardianCandidates(term, clientId).then((r) => {
        if (cancelled) return
        setSearching(false); setSearched(true)
        if (r.error) onMsg(r.error)
        setCandidates(r.candidates)
      })
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [search, swap.mode, clientId, onMsg])
  // Dedupe no cadastro rápido: CPF já existente oferece usar a pessoa.
  useEffect(() => {
    const doc = onlyDigits(swap.document)
    if (swap.mode !== 'new' || doc.length !== 11) { setDupe(null); return }
    let cancelled = false
    const timer = setTimeout(() => {
      void searchGuardianCandidates(doc, clientId).then((r) => {
        if (cancelled) return
        setDupe(r.candidates.find((c) => onlyDigits(c.document) === doc) || null)
      })
    }, 350)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [swap.document, swap.mode, clientId])
  const maskCpf = (doc?: string | null) => {
    const d = onlyDigits(doc)
    return d.length === 11 ? `***.***.${d.slice(6, 9)}-${d.slice(9)}` : (doc || 'sem CPF')
  }
  return (
    <div className="space-y-4 sm:space-y-5">
      {p.guardianOf.length > 0 && (
        <div>
          <SectionTitle icon={HeartHandshake} title="Responsável por"
            sub={`${p.guardianOf.length} menor(es) sob responsabilidade desta pessoa`} />
          <div className="grid gap-3 sm:grid-cols-2">
            {p.guardianOf.map((g, i) => (
              <GuardianCard key={i} name={g.minorName || `Menor ${g.minorId}`} href={`/clientes/${g.minorId}`}
                relationship={g.relationshipLabel} guardianshipType={g.guardianshipType}
                validUntil={g.validUntil} isPrimary={g.isPrimary} />
            ))}
          </div>
        </div>
      )}

      {p.isMinor && (
        <div className="space-y-4">
          <div>
            <SectionTitle icon={ShieldCheck} title="Responsáveis deste menor"
              sub="Quem responde legalmente por esta pessoa" />
            {p.guardians.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {p.guardians.map((g, i) => (
                  <GuardianCard key={i} name={g.minorName || 'Responsável'} href={`/clientes/${g.minorId}`}
                    relationship={g.relationshipLabel} guardianshipType={g.guardianshipType}
                    validUntil={g.validUntil} isPrimary={g.isPrimary} />
                ))}
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-[18px] border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-rose-500" />
                Menor sem responsável vinculado — vincule um responsável no formulário abaixo.
              </div>
            )}
          </div>

          {!custody.ok && (
            <div className="rounded-[18px] border border-amber-200 bg-amber-50 p-3.5 sm:p-5">
              <p className="flex items-start gap-2.5 font-semibold text-amber-800">
                <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-500" /> {custody.message}
              </p>
              <label className={`${LABEL} mb-1.5 mt-4 block`} htmlFor="dispensa">Dispensa registrada (motivo)</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input id="dispensa" className={INPUT} value={waiver} onChange={(e) => setWaiver(e.target.value)} placeholder="Ex.: pai falecido, certidão anexada" />
                <button type="button" disabled={!waiver.trim()} className={`${BTN} shrink-0 justify-center px-4 py-2.5`} onClick={async () => {
                  const { error } = await supabase.from('shared_custody_waivers').insert([{ client_id: clientId, reason: waiver.trim() }])
                  onMsg(error ? (/does not exist|schema cache/i.test(error.message) ? 'Dispensa anotada na tela; a tabela de dispensas ainda não existe no banco.' : error.message) : 'Dispensa registrada.')
                }}>Registrar dispensa</button>
              </div>
            </div>
          )}
          {custody.ok && custody.message && (
            <p className="rounded-[18px] border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">{custody.message}</p>
          )}

          <form onSubmit={onSwap} className="relative overflow-hidden rounded-[18px] border border-violet-200 bg-violet-50/60 p-3.5 sm:p-5">
            <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-violet-500 to-blue-500" />
            <SectionTitle icon={HeartHandshake} title="Trocar / adicionar responsável"
              sub="Guiado: o novo responsável entra como principal e o anterior sai com histórico e motivo" />
            <div className="mb-4 grid grid-cols-2 gap-2" role="tablist" aria-label="Origem do responsável">
              <button type="button" role="tab" aria-selected={swap.mode === 'existing'}
                onClick={() => setSwap({ ...swap, mode: 'existing' })}
                className={`min-h-[44px] rounded-xl px-3 py-2.5 text-sm font-bold transition ${swap.mode === 'existing' ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow' : 'border border-[#e3e8f2] bg-white text-slate-600'}`}>
                Já cadastrada no sistema
              </button>
              <button type="button" role="tab" aria-selected={swap.mode === 'new'}
                onClick={() => setSwap({ ...swap, mode: 'new', selected: null })}
                className={`min-h-[44px] rounded-xl px-3 py-2.5 text-sm font-bold transition ${swap.mode === 'new' ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow' : 'border border-[#e3e8f2] bg-white text-slate-600'}`}>
                Cadastrar nova pessoa
              </button>
            </div>

            {swap.mode === 'existing' ? (
              <div className="space-y-3">
                <div>
                  <label className={`${LABEL} mb-1.5 block`} htmlFor="swap-search">Buscar por nome, CPF ou telefone</label>
                  <input id="swap-search" className={INPUT} placeholder="Ex.: nome da mãe, CPF ou telefone"
                    value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
                  <p className="mt-1 text-xs text-slate-500">Se ela já é cliente, indicadora ou fornecedora, o mesmo cadastro ganha o papel Responsável — sem duplicar.</p>
                </div>
                {searching && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" /> Buscando no cadastro único…</p>}
                {!searching && searched && candidates.length === 0 && !swap.selected && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800">
                    Ninguém encontrado com esse termo neste ambiente/organização. Confira a grafia ou use “Cadastrar nova pessoa”.
                  </p>
                )}
                <div className="space-y-2">
                  {candidates.map((c) => {
                    const errs = validateGuardianCandidate(c, clientId)
                    const selected = swap.selected?.clientId === c.clientId
                    return (
                      <div key={c.clientId} className={`flex flex-col gap-3 rounded-2xl border bg-white p-3.5 sm:flex-row sm:items-center ${selected ? 'border-violet-400 ring-4 ring-violet-500/10' : 'border-[#e3e8f2]'}`}>
                        <span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-blue-600 text-sm font-extrabold text-white">{initials(c.name)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-extrabold text-slate-900">{c.name}</p>
                          <p className="text-xs font-medium text-slate-500">CPF {maskCpf(c.document)}{c.phone ? ` · ${c.phone}` : ''}</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {c.roles.length ? c.roles.map((r) => (
                              <span key={r} className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">{ROLE_LABELS[r]}</span>
                            )) : <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-600">Cadastro único</span>}
                            {errs.length > 0 && <span className="syn-pill border border-rose-200 bg-rose-50 text-rose-700">{errs[0]}</span>}
                          </div>
                        </div>
                        <button type="button" disabled={errs.length > 0}
                          onClick={() => setSwap({ ...swap, selected: c })}
                          className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
                          {selected ? 'Selecionada ✓' : 'Usar esta pessoa'}
                        </button>
                      </div>
                    )
                  })}
                </div>
                {swap.selected && (
                  <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
                    {swap.selected.name} será vinculada como responsável e ganhará o papel Responsável no mesmo cadastro.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={`${LABEL} mb-1.5 block`} htmlFor="swap-name">Nome (pessoa física)</label>
                    <input id="swap-name" required className={INPUT} placeholder="Nome completo" value={swap.name} onChange={(e) => setSwap({ ...swap, name: e.target.value })} />
                  </div>
                  <div>
                    <label className={`${LABEL} mb-1.5 block`} htmlFor="swap-document">CPF</label>
                    <input id="swap-document" required inputMode="numeric" className={INPUT} placeholder="000.000.000-00" value={swap.document} onChange={(e) => setSwap({ ...swap, document: e.target.value })} />
                  </div>
                  <div>
                    <label className={`${LABEL} mb-1.5 block`} htmlFor="swap-birth">Nascimento</label>
                    <input id="swap-birth" type="date" className={INPUT} value={swap.birthDate} onChange={(e) => setSwap({ ...swap, birthDate: e.target.value })} />
                  </div>
                </div>
                {dupe && (
                  <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-semibold text-amber-900 sm:flex-row sm:items-center sm:justify-between">
                    <span>Já existe pessoa com este CPF: <strong>{dupe.name}</strong>. Usar o cadastro existente evita duplicidade.</span>
                    <button type="button" className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-sm font-bold text-white"
                      onClick={() => setSwap({ ...swap, mode: 'existing', selected: dupe })}>
                      Usar {dupe.name.split(' ')[0]}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={`${LABEL} mb-1.5 block`} htmlFor="swap-relationship">Parentesco</label>
                <select id="swap-relationship" className={INPUT} value={swap.relationship} onChange={(e) => setSwap({ ...swap, relationship: e.target.value })}>
                  <option value="mae">Mãe</option><option value="pai">Pai</option><option value="outro">Outro</option>
                </select>
              </div>
              <div>
                <label className={`${LABEL} mb-1.5 block`} htmlFor="swap-reason">Motivo da troca (obrigatório)</label>
                <input id="swap-reason" required className={INPUT} placeholder="Ex.: mudança de guarda, falecimento" value={swap.reason} onChange={(e) => setSwap({ ...swap, reason: e.target.value })} />
              </div>
            </div>
            <button disabled={busy || (swap.mode === 'existing' && !swap.selected)} className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 sm:w-auto text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(124,58,237,.55)] disabled:opacity-50">
              {busy && <Loader2 size={15} className="animate-spin" />}
              {swap.mode === 'existing' ? 'Vincular como responsável' : 'Salvar novo responsável'}
            </button>
          </form>
        </div>
      )}

      {!p.guardianOf.length && !p.isMinor && (
        <div className={CARD}>
          <EmptyState icon={HeartHandshake} title="Sem vínculos de responsabilidade"
            text="Esta pessoa não é responsável por nenhum menor e não tem responsáveis vinculados." />
        </div>
      )}
    </div>
  )
}

const ROLE_DOT: Record<ParceiroRole, string> = {
  cliente: 'from-blue-600 to-cyan-500',
  indicador: 'from-amber-500 to-orange-400',
  fornecedor: 'from-emerald-500 to-cyan-500',
  responsavel: 'from-violet-500 to-blue-500',
}

function HistoricoTab({ p }: { p: Parceiro }) {
  if (!p.roleHistory.length) {
    return (
      <div className={`${CARD} p-3.5 sm:p-5`}>
        <SectionTitle icon={History} title="Histórico de papéis" sub="A trajetória desta pessoa no escritório" />
        <EmptyState icon={History} title="Histórico ainda não registrado"
          text="O histórico aparece quando a tabela de papéis estiver ativa no banco. Enquanto isso, valem os papéis atuais abaixo." />
        <div className="flex flex-wrap items-center justify-center gap-2 pb-2">
          <span className={LABEL}>Papéis atuais</span>
          <RoleBadges roles={p.roles} />
        </div>
      </div>
    )
  }
  const entries = [...p.roleHistory].sort((a, b) =>
    String(b.validFrom || '').localeCompare(String(a.validFrom || '')))
  return (
    <div className={`${CARD} p-3.5 sm:p-5`}>
      <SectionTitle icon={History} title="Histórico de papéis"
        sub="Cada papel com começo, fim e origem — nada é apagado, só encerrado" />
      <ol className="relative ml-3 space-y-4 border-l-2 border-dashed border-[#c9d8ee] pl-6">
        {entries.map((h, i) => {
          const current = !h.validUntil
          return (
            <li key={i} className="relative">
              <span aria-hidden="true" className={`absolute -left-[33px] top-3 grid h-5 w-5 place-items-center rounded-full bg-gradient-to-br ${ROLE_DOT[h.role]} ring-4 ring-white`}>
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
              </span>
              <div className={`rounded-2xl border p-4 ${current ? 'border-[#e3e8f2] bg-[#f9fbfe]' : 'border-[#e8eef5] bg-white opacity-80'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-slate-900">{ROLE_LABELS[h.role]}</span>
                  {current
                    ? <span className="syn-pill border border-emerald-200 bg-emerald-50 text-emerald-700"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Vigente</span>
                    : <span className="syn-pill border border-slate-200 bg-slate-100 text-slate-500">Encerrado</span>}
                </div>
                <p className="mt-1.5 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                  <CalendarDays size={13} className="text-slate-400" />
                  Desde {formatDateOnlyBR(h.validFrom)}
                  {h.validUntil ? <> até {formatDateOnlyBR(h.validUntil)}</> : <> até hoje</>}
                  {h.source && <span className="syn-pill ij-break max-w-full border border-blue-200 bg-[#edf5ff] text-blue-700">Origem: {h.source}</span>}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function SupplierForm({ clientId, initialServices, initialPix, onMsg }: { clientId: number; initialServices: string; initialPix: string; onMsg: (m: string) => void }) {
  const [services, setServices] = useState(initialServices); const [pix, setPix] = useState(initialPix)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const payload = { client_id: clientId, services: services ? services.split(',').map((x) => x.trim()).filter(Boolean) : [], pix_key: pix || null }
    const upd = await supabase.from('partner_supplier_profiles').update(payload).eq('client_id', clientId).select('client_id')
    const { error } = !upd.error && upd.data?.length ? upd : await supabase.from('partner_supplier_profiles').insert([payload])
    onMsg(error ? (/does not exist|schema cache/i.test(error.message) ? 'Estrutura de fornecedores ainda não existe no banco — dados não gravados.' : error.message) : 'Dados de fornecedor salvos.')
  }
  return (
    <form onSubmit={save} className={`${CARD} p-3.5 sm:p-5`}>
      <SectionTitle icon={Truck} title="Dados do fornecedor" sub="Serviços prestados e chave PIX para pagamento" />
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label className={`${LABEL} mb-1.5 block`} htmlFor="supplier-services">Serviços prestados</label>
          <input id="supplier-services" className={INPUT} placeholder="Ex.: perícias, diligências" value={services} onChange={(e) => setServices(e.target.value)} />
        </div>
        <div>
          <label className={`${LABEL} mb-1.5 block`} htmlFor="supplier-pix">Chave PIX</label>
          <input id="supplier-pix" className={INPUT} placeholder="CPF, e-mail, telefone ou chave aleatória" value={pix} onChange={(e) => setPix(e.target.value)} />
        </div>
        <button className={`${BTN_PRIMARY} w-full px-3.5 sm:px-5 sm:w-auto`} type="submit">Salvar</button>
      </div>
    </form>
  )
}

/** Edição cadastral essencial (endereço/contato do formulário antigo). */
function DadosForm({ p, userId, onSaved }: { p: Parceiro; userId: number | null; onSaved: (msg: string) => void }) {
  const [form, setForm] = useState({
    name: p.name || '', phone: p.phone || '', email: p.email || '',
    birthDate: (p.birthDate || '').slice(0, 10), civilStatus: p.civilStatus || '',
    nationality: p.nationality || '', profession: p.profession || '',
    address: p.address || '', addressNumber: p.addressNumber || '',
    addressComplement: p.addressComplement || '', neighborhood: p.neighborhood || '',
    city: p.city || '', uf: p.uf || '', cep: p.cep || '', pisNisNit: p.pisNisNit || '',
  })
  const [saving, setSaving] = useState(false)
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => {
    let value = event.target.value
    // Máscaras de digitação: telefone e CEP já nascem formatados.
    if (key === 'phone') {
      const d = onlyDigits(value).slice(0, 11)
      value = d.length <= 2 ? d : d.length <= 6 ? `(${d.slice(0, 2)}) ${d.slice(2)}`
        : d.length <= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
        : `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    }
    if (key === 'cep') {
      const d = onlyDigits(value).slice(0, 8)
      value = d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`
    }
    if (key === 'uf') value = value.toUpperCase().slice(0, 2)
    setForm((current) => ({ ...current, [key]: value }))
  }
  const field = (key: keyof typeof form, label: string, type = 'text', placeholder?: string) => (
    <div>
      <label className={`${LABEL} mb-1.5 block`} htmlFor={`dados-${key}`}>{label}</label>
      <input id={`dados-${key}`} type={type} className={INPUT} placeholder={placeholder}
        inputMode={key === 'phone' || key === 'cep' ? 'numeric' : undefined}
        value={form[key]} onChange={set(key)} />
    </div>
  )
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    const result = await updateParceiroDados(p.clientId!, form, userId)
    setSaving(false)
    onSaved(result.error || 'Dados cadastrais salvos.')
  }
  return (
    <form onSubmit={save} className={`${CARD} p-3.5 sm:p-5`}>
      <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
      <SectionTitle icon={User} title="Editar dados cadastrais"
        sub="Documento e papéis não mudam aqui — documento é a identidade do cadastro único" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {field('name', 'Nome completo')}
        {field('phone', 'Telefone', 'tel', '(00) 00000-0000')}
        {field('email', 'E-mail', 'email', 'nome@exemplo.com.br')}
        {field('birthDate', 'Nascimento', 'date')}
        {field('civilStatus', 'Estado civil')}
        {field('nationality', 'Nacionalidade')}
        {field('profession', 'Profissão')}
        {field('pisNisNit', 'PIS/NIS/NIT')}
        {field('cep', 'CEP', 'text', '00000-000')}
        {field('address', 'Logradouro')}
        {field('addressNumber', 'Número')}
        {field('addressComplement', 'Complemento')}
        {field('neighborhood', 'Bairro')}
        {field('city', 'Cidade')}
        {field('uf', 'UF', 'text', 'SP')}
      </div>
      <button type="submit" disabled={saving} className={`${BTN_PRIMARY} mt-4 w-full sm:w-auto`}>
        {saving && <Loader2 size={15} className="animate-spin" />}
        {saving ? 'Salvando…' : 'Salvar dados'}
      </button>
    </form>
  )
}

const formatDateBR = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString('pt-BR') : '-'
const formatDateTimeBR = (value?: string | null) =>
  value ? new Date(value).toLocaleString('pt-BR') : 'Nunca acessado'

const MobileField = ({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) => (
  <div className={`min-w-0 ${className}`}>
    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</div>
    <div className="ij-break mt-0.5 min-w-0 text-sm text-slate-700">{children}</div>
  </div>
)

/**
 * Aba Indicador — desenho da tela antiga de Indicadores, turbinado:
 * cartões de totais, tabela de comissões e portal com link fixo/temporário.
 * Integridade: pagamento só pela RPC (saldo validado no banco), trava de
 * duplo envio, nada otimista — após cada ação os dados vêm da fonte.
 */
function IndicadorTab({ p, extras, totals, busy, onMsg, onReload }: {
  p: Parceiro
  extras: Awaited<ReturnType<typeof fetchFichaExtras>> | null
  totals: { total: number; paid: number; balance: number }
  busy: boolean
  onMsg: (m: string) => void
  onReload: () => void
}) {
  const { isVisible } = usePrivacy()
  const money = (v: number) => (isVisible('indicators_commissions') ? formatBRL(v) : 'R$ ••••')
  const [tokens, setTokens] = useState<any[]>(extras?.tokens || [])
  const [tempHours, setTempHours] = useState('24')
  const [onlyBalance, setOnlyBalance] = useState(false)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [workingKey, setWorkingKey] = useState<string | null>(null)
  // Link recém-gerado: por segurança o token em claro não fica gravado nem
  // volta na listagem — só existe aqui, nesta sessão, para copiar agora.
  const [lastGeneratedLink, setLastGeneratedLink] = useState<{ token: string; kind: 'fixed' | 'temporary' } | null>(null)
  const flight = React.useRef(new SingleFlight())
  useEffect(() => { setTokens(extras?.tokens || []) }, [extras?.tokens])

  const contracts = extras?.indicatedContracts || []
  const statusRows = extras?.commission || []
  const visibleContracts = filterCommissionContracts(contracts, statusRows, onlyBalance)
  const paymentsByContract = groupPaymentsByContract(extras?.commissionPayments || [])
  const currentFixed = activeFixedToken(tokens)

  if (!p.indicatorId) {
    return <p className="text-slate-500">Esta pessoa tem o papel de indicador, mas ainda não tem cadastro de indicador ligado — comissão e portal aparecem quando o vínculo existir.</p>
  }
  const indicatorId = p.indicatorId
  const working = workingKey !== null

  const copyLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(portalLink(window.location.origin, token))
      onMsg('Link copiado para a área de transferência!')
    } catch {
      onMsg('Não foi possível copiar automaticamente. Use o botão Copiar do link recém-gerado, logo abaixo.')
    }
  }
  const refreshTokens = async () => {
    const r = await fetchIndicatorTokens(indicatorId)
    if (r.error) return onMsg(r.error)
    setTokens(r.tokens)
  }
  /** Uma ação por vez: duplo clique não duplica; sucesso recarrega da fonte. */
  const run = async (key: string, fn: () => Promise<{ error: string | null }>, ok: string, after?: () => Promise<void>) => {
    const result = await flight.current.run(key, async () => {
      setWorkingKey(key)
      try { return await fn() } finally { setWorkingKey(null) }
    })
    if (!result) return // já em voo: ignora o clique repetido
    onMsg(result.error || ok)
    if (!result.error) { if (after) await after(); onReload() }
  }
  const pay = (contract: any, balance: number) => (value: string, description: string) => {
    const check = validateCommissionPaymentInput(value, balance)
    if (check.error) return onMsg(check.error)
    void run(`pay-${contract.id}`,
      () => registerCommissionPayment({ contractId: contract.id, indicatorId, amount: check.amount, description }),
      'Pagamento registrado!')
  }
  const newFixedLink = () => {
    if (!window.confirm(
      'Gerar um novo link fixo vai revogar imediatamente o link fixo atual. ' +
      'O indicador só terá acesso pelo novo link. Deseja continuar?'
    )) return
    void run('fixed-link', async () => {
      const r = await generateFixedPortalLink(indicatorId)
      if (!r.error && r.token) { setLastGeneratedLink({ token: r.token, kind: 'fixed' }); await copyLink(r.token) }
      return r
    }, 'Novo link fixo gerado com sucesso.', refreshTokens)
  }
  const newTempLink = () => void run('temp-link', async () => {
    const r = await generateTempPortalLink(indicatorId, tempLinkExpiry(parseInt(tempHours, 10)))
    if (!r.error && r.token) { setLastGeneratedLink({ token: r.token, kind: 'temporary' }); await copyLink(r.token) }
    return r
  }, 'Link temporário gerado com sucesso.', refreshTokens)
  const toggleToken = (token: any) => {
    if (token.is_active && !window.confirm('Revogar este acesso? O indicador perde o acesso por este link imediatamente.')) return
    void run(`token-${token.id}`, () => togglePortalToken(token.id, token.is_active),
      token.is_active ? 'Acesso revogado.' : 'Acesso reativado.', refreshTokens)
  }

  const rowState = (contract: any) =>
    commissionRowState(contract, statusRows.find((row: any) => row.contract_id === contract.id))
  const rowClass = (row: ReturnType<typeof commissionRowState>) =>
    row.isCancelado ? 'bg-red-50/50 opacity-75' : !row.hasBalance ? 'bg-emerald-50 hover:bg-emerald-100/50' : 'hover:bg-[#f6faff]'
  const valueClass = (row: ReturnType<typeof commissionRowState>) =>
    row.isCancelado ? 'line-through text-slate-500' : 'text-slate-900'

  const actionCell = (contract: any, row: ReturnType<typeof commissionRowState>, mobile = false) => {
    if (row.isCancelado) {
      return <span className="inline-flex items-center rounded border border-red-200 bg-red-100 px-2 py-1 text-xs font-medium text-red-800">Cancelado</span>
    }
    const payments = paymentsByContract.get(contract.id) || []
    return (
      <div className={`flex flex-col gap-2 ${mobile ? '' : 'items-end'}`}>
        {row.hasBalance
          ? <CommissionPaymentFields contractId={contract.id} balance={row.balance} money={money}
              disabled={busy || working} submitting={workingKey === `pay-${contract.id}`}
              onPay={pay(contract, row.balance)} />
          : <span className="text-sm font-semibold text-emerald-700">Quitado</span>}
        <span className="flex flex-wrap items-center gap-2">
          {payments.length > 0 && (
            <button type="button" onClick={() => setExpanded(expanded === contract.id ? null : contract.id)}
              className="inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-blue-700 hover:underline md:min-h-0">
              <ChevronDown size={14} className={expanded === contract.id ? 'rotate-180 transition-transform' : 'transition-transform'} />
              Histórico ({payments.length})
            </button>
          )}
          <BtnAcao slug="indicators.update" type="button" disabled={busy || working}
            title="Marcação manual de controle. Não altera saldo nem pagamentos — quem manda no saldo é o registro de pagamento."
            onClick={() => void run(`paid-${contract.id}`, () => toggleCommissionPaid(contract.id, row.commissionPaid),
              row.commissionPaid ? 'Marcação manual removida.' : 'Comissão marcada como paga (marcação manual).')}
            className="inline-flex min-h-[44px] items-center text-xs font-semibold text-slate-500 underline-offset-2 hover:text-blue-700 hover:underline disabled:opacity-40 md:min-h-0">
            {row.commissionPaid ? 'Desmarcar paga (manual)' : 'Marcar como paga (manual)'}
          </BtnAcao>
        </span>
      </div>
    )
  }

  const historyList = (contractId: number) => (
    <ul className="divide-y divide-slate-100">
      {(paymentsByContract.get(contractId) || []).map((payment: any) => (
        <li key={payment.id} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
          <span className="font-semibold text-slate-800">{money(Number(payment.amount_paid || 0))}</span>
          <span className="text-slate-500">{formatDateTimeBR(payment.created_at)}</span>
          {payment.description && <span className="ij-break min-w-0 text-slate-600">— {payment.description}</span>}
        </li>
      ))}
    </ul>
  )

  return (
    <div className="space-y-4 sm:space-y-6">
      <section aria-label="Comissões do indicador" className="space-y-4">
        <div className="relative grid grid-cols-2 gap-3 overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-3.5 [&>*]:min-w-0 sm:flex sm:items-center sm:justify-between sm:p-4">
          <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">Total de Comissões Geradas</p>
            <p className="break-words text-[20px] font-bold leading-tight text-slate-900 sm:text-2xl">{money(totals.total)}</p>
            <p className="mt-1 text-xs text-slate-500">Total pago: <strong className="text-slate-700">{money(totals.paid)}</strong></p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">A Pagar</p>
            {totals.balance > 0
              ? <p className="break-words text-[20px] font-bold leading-tight text-blue-600 sm:text-2xl">{money(totals.balance)}</p>
              : <p className="text-sm font-medium italic text-slate-500">O Indicador não tem comissões a receber.</p>}
          </div>
        </div>

        <label className="flex min-h-[44px] cursor-pointer flex-wrap items-center gap-2 text-sm font-semibold text-slate-600 md:min-h-0">
          <input type="checkbox" checked={onlyBalance} onChange={(e) => setOnlyBalance(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 accent-blue-600" />
          Só com saldo a pagar
          <span className="font-normal text-slate-400">({visibleContracts.length} de {contracts.length} contrato(s))</span>
        </label>

        <div className="overflow-hidden rounded-xl border border-[#e3e8f2] bg-white">
          <div className="syn-scroll ij-table-wrap hidden min-w-0 overflow-x-auto xl:block">
            <table className="hidden w-full min-w-[800px] border-collapse text-left xl:table">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="p-4">Contrato</th>
                  <th className="p-4 text-right">Base Comissão</th>
                  <th className="p-4 text-right">Total Comissão</th>
                  <th className="p-4 text-right">Total Pago</th>
                  <th className="p-4 text-right">Saldo Devedor</th>
                  <th className="p-4 text-center">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleContracts.length === 0 ? (
                  <tr><td colSpan={6} className="p-4 sm:p-8 text-center text-slate-500">
                    {contracts.length === 0 ? 'Nenhum contrato encontrado para este indicador.' : 'Nenhum contrato com saldo a pagar.'}
                  </td></tr>
                ) : visibleContracts.map((contract: any) => {
                  const row = rowState(contract)
                  return (
                    <React.Fragment key={contract.id}>
                      <tr className={`transition-colors ${rowClass(row)}`}>
                        <td className={`p-4 ${row.isCancelado ? 'text-slate-500 line-through' : ''}`}>
                          <div className="font-medium text-slate-900">{contract.clients?.name || 'Cliente Removido'}</div>
                          <div className="text-xs text-slate-400">ID: {contract.id} · {contract.status}{contract.commissionPercent ? ` · ${contract.commissionPercent}%` : ''}</div>
                        </td>
                        <td className={`p-4 text-right font-medium ${valueClass(row)}`}>{money(Number(contract.base_comissao || 0))}</td>
                        <td className={`p-4 text-right font-medium ${valueClass(row)}`}>{money(row.totalCommission)}</td>
                        <td className={`p-4 text-right font-medium ${valueClass(row)}`}>{money(row.totalPaid)}</td>
                        <td className={`p-4 text-right font-bold ${row.isCancelado ? 'text-slate-500 line-through' : 'text-emerald-600'}`}>{money(row.balance)}</td>
                        <td className="p-4">{actionCell(contract, row)}</td>
                      </tr>
                      {expanded === contract.id && (
                        <tr className="bg-[#f6faff]/60"><td colSpan={6} className="px-4 py-2">{historyList(contract.id)}</td></tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-slate-100 xl:hidden">
            {visibleContracts.length === 0 ? (
              <div className="p-4 sm:p-6 text-center text-sm text-slate-500">
                {contracts.length === 0 ? 'Nenhum contrato encontrado para este indicador.' : 'Nenhum contrato com saldo a pagar.'}
              </div>
            ) : visibleContracts.map((contract: any) => {
              const row = rowState(contract)
              return (
                <div key={contract.id} className={`space-y-3 p-4 ${rowClass(row)}`}>
                  <MobileField label="Contrato">
                    <div className={`break-words font-semibold text-slate-900 ${row.isCancelado ? 'text-slate-500 line-through' : ''}`}>
                      {contract.clients?.name || 'Cliente Removido'}
                    </div>
                    <div className="text-xs text-slate-400">ID: {contract.id} · {contract.status}</div>
                  </MobileField>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                    <MobileField label="Base Comissão"><span className={`font-medium ${valueClass(row)}`}>{money(Number(contract.base_comissao || 0))}</span></MobileField>
                    <MobileField label="Total Comissão"><span className={`font-medium ${valueClass(row)}`}>{money(row.totalCommission)}</span></MobileField>
                    <MobileField label="Total Pago"><span className={`font-medium ${valueClass(row)}`}>{money(row.totalPaid)}</span></MobileField>
                    <MobileField label="Saldo Devedor"><span className={`font-bold ${row.isCancelado ? 'text-slate-500 line-through' : 'text-emerald-600'}`}>{money(row.balance)}</span></MobileField>
                  </div>
                  <MobileField label="Ação">{actionCell(contract, row, true)}</MobileField>
                  {expanded === contract.id && historyList(contract.id)}
                </div>
              )
            })}
          </div>
        </div>
        <p className="text-xs text-slate-400">
          O saldo vem dos pagamentos registrados — registrar pagamento é o que baixa o saldo, com validação no banco.
          “Marcar como paga (manual)” é só uma marcação de controle e não altera saldo nem pagamentos.
        </p>
      </section>

      <section aria-label="Acessos ao portal do indicador" className="space-y-4">
        <h3 className="font-bold text-slate-800">Portal do indicador</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="relative overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <h4 className="mb-2 flex items-center gap-2 font-bold text-slate-800">
              <LinkIcon size={18} className="text-blue-600" /> Link Fixo
            </h4>
            <p className="mb-4 text-sm text-slate-600">
              Um link permanente que o indicador pode usar para consultar suas comissões a qualquer momento.
            </p>
            {currentFixed ? (
              <div className="mb-3 flex flex-col gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <span className="text-sm font-semibold text-emerald-800">Link fixo ativo desde {formatDateBR(currentFixed.created_at)}</span>
                <span className="text-[11px] font-medium leading-tight text-emerald-700 sm:shrink-0 sm:text-right">
                  Por segurança, o link só pode<br />ser copiado ao gerar um novo
                </span>
              </div>
            ) : (
              <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
                Nenhum link fixo ativo no momento.
              </p>
            )}
            <BtnAcao slug="indicators.update" type="button" disabled={busy || working} onClick={newFixedLink}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-4 py-2 font-medium text-blue-700 md:min-h-0 transition-colors hover:bg-[#f6faff] disabled:cursor-not-allowed disabled:opacity-40">
              {workingKey === 'fixed-link' ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              Gerar Novo Link Fixo
            </BtnAcao>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-4">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-amber-400 to-orange-400" />
            <h4 className="mb-2 flex items-center gap-2 font-bold text-slate-800">
              <Clock size={18} className="text-amber-600" /> Link Temporário
            </h4>
            <p className="mb-4 text-sm text-slate-600">
              Um link com validade definida. Ideal para acessos pontuais e maior segurança.
            </p>
            <div className="flex gap-2">
              <select aria-label="Validade do link temporário" value={tempHours} onChange={(e) => setTempHours(e.target.value)}
                className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm md:min-h-0 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500">
                <option value="24">24 Horas</option>
                <option value="48">48 Horas</option>
                <option value="168">7 Dias</option>
              </select>
              <BtnAcao slug="indicators.update" type="button" disabled={busy || working} onClick={newTempLink}
                className="flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-2 font-medium text-white md:min-h-0 transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40">
                {workingKey === 'temp-link' ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                Gerar
              </BtnAcao>
            </div>
          </div>
        </div>

        {lastGeneratedLink && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
            <p className="text-sm font-semibold text-blue-900">
              Link {lastGeneratedLink.kind === 'fixed' ? 'fixo' : 'temporário'} recém-gerado — copie e envie agora.
              <span className="block text-xs font-medium text-blue-700">
                Por segurança ele não fica visível depois: no banco só fica a versão protegida (hash).
              </span>
            </p>
            <button type="button" onClick={() => void copyLink(lastGeneratedLink.token)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white md:min-h-0 transition-colors hover:bg-blue-700">
              <Copy size={15} /> Copiar link
            </button>
          </div>
        )}

        <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h4 className="font-semibold text-slate-800">Links Gerados</h4>
            <button type="button" onClick={() => void refreshTokens()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 md:min-h-0 transition-colors hover:bg-[#f6faff] hover:text-blue-700">
              <RefreshCw size={14} /> Atualizar
            </button>
          </div>
          <div className="overflow-hidden rounded-xl border border-[#e3e8f2] bg-white">
            <div className="hidden xl:block">
              <table className="hidden w-full table-fixed border-collapse text-left xl:table">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
                    <th className="w-[13%] px-2.5 py-3 font-medium">Tipo</th>
                    <th className="w-[16%] px-2.5 py-3 font-medium">Gerado em</th>
                    <th className="w-[16%] px-2.5 py-3 font-medium">Expira em</th>
                    <th className="w-[23%] px-2.5 py-3 font-medium">Último acesso</th>
                    <th className="w-[16%] px-2.5 py-3 font-medium">Status</th>
                    <th className="w-[16%] px-2.5 py-3 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tokens.length === 0 ? (
                    <tr><td colSpan={6} className="p-4 sm:p-6 text-center text-slate-500">Nenhum link gerado para este indicador.</td></tr>
                  ) : tokens.map((token: any) => {
                    const status = portalTokenStatus(token)
                    return (
                      <tr key={token.id} className="transition-colors hover:bg-slate-50">
                        <td className="px-2.5 py-3 align-top">
                          <span className={`syn-pill border ${token.type === 'fixed' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
                            {token.type === 'fixed' ? 'Fixo' : 'Temporário'}
                          </span>
                        </td>
                        <td className="px-2.5 py-3 align-top text-sm text-slate-600">{formatDateBR(token.created_at)}</td>
                        <td className="px-2.5 py-3 align-top text-sm text-slate-600">{formatDateBR(token.expires_at)}</td>
                        <td className="break-words px-2.5 py-3 align-top text-sm text-slate-600">{formatDateTimeBR(token.last_accessed_at)}</td>
                        <td className="px-2.5 py-3 align-top">
                          <span className={`syn-pill border ${status.colorClass}`}>{status.label}</span>
                        </td>
                        <td className="px-2.5 py-3 text-right align-top">
                          <div className="flex items-center justify-end gap-1">
                            <button type="button" disabled title="Por segurança, o link só pode ser copiado ao gerar. Gere um novo link para copiar."
                              className="grid h-11 w-11 cursor-not-allowed place-items-center rounded text-slate-300 md:h-auto md:w-auto md:p-1.5">
                              <Copy size={16} />
                            </button>
                            <BtnAcao slug="indicators.update" type="button" disabled={busy || working}
                              onClick={() => toggleToken(token)}
                              title={token.is_active ? 'Revogar Acesso' : 'Reativar Acesso'}
                              className={`grid h-11 w-11 place-items-center rounded transition-colors disabled:cursor-not-allowed disabled:opacity-40 md:h-auto md:w-auto md:p-1.5 ${token.is_active ? 'text-slate-500 hover:bg-red-50 hover:text-red-600' : 'text-slate-500 hover:bg-emerald-50 hover:text-emerald-600'}`}>
                              {workingKey === `token-${token.id}`
                                ? <Loader2 size={16} className="animate-spin" />
                                : token.is_active ? <PowerOff size={16} /> : <Power size={16} />}
                            </BtnAcao>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-slate-100 xl:hidden">
              {tokens.length === 0 ? (
                <div className="p-4 sm:p-6 text-center text-sm text-slate-500">Nenhum link gerado para este indicador.</div>
              ) : tokens.map((token: any) => {
                const status = portalTokenStatus(token)
                return (
                  <div key={token.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <MobileField label="Tipo" className="flex-1">
                        <span className={`syn-pill border ${token.type === 'fixed' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
                          {token.type === 'fixed' ? 'Fixo' : 'Temporário'}
                        </span>
                      </MobileField>
                      <MobileField label="Status">
                        <span className={`syn-pill border ${status.colorClass}`}>{status.label}</span>
                      </MobileField>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                      <MobileField label="Gerado em">{formatDateBR(token.created_at)}</MobileField>
                      <MobileField label="Expira em">{formatDateBR(token.expires_at)}</MobileField>
                      <MobileField label="Último acesso" className="col-span-2">{formatDateTimeBR(token.last_accessed_at)}</MobileField>
                    </div>
                    <MobileField label="Ações">
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" disabled title="Por segurança, o link só pode ser copiado ao gerar. Gere um novo link para copiar."
                          className="flex min-h-[44px] cursor-not-allowed items-center justify-center gap-2 rounded-lg bg-slate-50 px-2 py-2 text-xs font-medium text-slate-400">
                          <Copy size={16} className="shrink-0" /> Copiar ao gerar
                        </button>
                        <BtnAcao slug="indicators.update" type="button" disabled={busy || working}
                          onClick={() => toggleToken(token)}
                          title={token.is_active ? 'Revogar Acesso' : 'Reativar Acesso'}
                          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-slate-50 px-2 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${token.is_active ? 'text-slate-600 hover:bg-red-50 hover:text-red-600' : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-600'}`}>
                          {workingKey === `token-${token.id}`
                            ? <Loader2 size={16} className="shrink-0 animate-spin" />
                            : token.is_active ? <PowerOff size={16} className="shrink-0" /> : <Power size={16} className="shrink-0" />}
                          {token.is_active ? 'Revogar' : 'Reativar'}
                        </BtnAcao>
                      </div>
                    </MobileField>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

/** Valor + descrição + registrar, por contrato (como na tela antiga),
 *  com "pagar saldo inteiro" e trava enquanto o pagamento está em voo. */
function CommissionPaymentFields({ contractId, balance, money, disabled, submitting, onPay }: {
  contractId: number
  balance: number
  money: (v: number) => string
  disabled: boolean
  submitting: boolean
  onPay: (value: string, description: string) => void
}) {
  const [value, setValue] = useState('')
  const [description, setDescription] = useState('')
  const check = validateCommissionPaymentInput(value, balance)
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input aria-label={`Valor do pagamento do contrato ${contractId}`} inputMode="decimal"
        className={`${INPUT} min-h-[44px] w-32 min-w-0 flex-1 basis-28 md:min-h-0`} placeholder="Valor (R$)" value={value} disabled={disabled}
        onChange={(e) => setValue(e.target.value)} />
      <button type="button" disabled={disabled} onClick={() => setValue(brlInputValue(balance))}
        title={`Preencher com o saldo inteiro (${money(balance)})`}
        className="min-h-[44px] rounded-xl border border-blue-200 px-2.5 py-2 text-xs font-bold text-blue-700 md:min-h-0 transition-colors hover:bg-[#f6faff] disabled:opacity-40">
        Saldo inteiro
      </button>
      <input aria-label={`Descrição do pagamento do contrato ${contractId}`}
        className={`${INPUT} min-h-[44px] w-44 min-w-0 flex-1 basis-36 md:min-h-0`} placeholder="Descrição (opcional)" value={description} disabled={disabled}
        onChange={(e) => setDescription(e.target.value)} />
      <BtnAcao slug="indicators.update" type="button" disabled={disabled || !!check.error}
        onClick={() => { onPay(value, description); setValue(''); setDescription('') }}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-40 md:min-h-0">
        {submitting && <Loader2 size={14} className="animate-spin" />}
        {submitting ? 'Registrando…' : 'Registrar pagamento'}
      </BtnAcao>
    </span>
  )
}
