'use client'

// Dashboard na cara Synapse aprovada por Al em 16/12/2026 (mockup
// inovejuris-dashboard-synapse-mockup), fiel à composição aprovada:
// hero resumo do dia, 4 KPIs clicáveis, abas pill Visão geral / Financeiro /
// Agenda da semana, recebimentos 6/12 meses, próximos prazos, processos por
// área, publicações recentes e estado vazio modelo. Dados reais pelas
// consultas existentes; o cliente Supabase aplica environment+organization
// da sessão de forma fail-closed (lib/tenant-scope.ts). Nenhum número
// inventado: sem dado, o bloco mostra estado vazio ou aviso honesto.

import { contractLookup } from '@/lib/record-links'
import React, { useState, useEffect, useCallback, useMemo } from 'react'
import dynamic from 'next/dynamic'
import DashboardLayout from './dashboard-layout'
import { cn, formatDate, formatCurrency, formatPercent, getTodayBR } from '@/lib/utils'
import { forecastInstallmentBalances } from '@/lib/cashflow-home'
import {
  Users, FileText, TrendingUp, AlertTriangle, Clock, Calendar, CheckCircle2,
  ArrowUpRight, DollarSign, Database, Heart, Target, Zap, RotateCcw, Scale,
  Loader2, Eye, EyeOff, Newspaper, CalendarClock, Briefcase, Search,
  ChevronRight, LayoutDashboard, MoreHorizontal, Inbox, Wallet,
} from 'lucide-react'
import { motion } from 'motion/react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { useSettings } from '@/components/providers/SettingsProvider'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { useEnvUi } from '@/components/env/EnvUiProvider'
import { BTN_ICON, BTN_OUTLINE } from '@/lib/button-styles'
import { LiquidityGapCard } from '@/components/dashboard/dynamic/LiquidityGapCard'
import { StuckProcessesCard } from '@/components/dashboard/dynamic/StuckProcessesCard'
import { DefaultRiskCard } from '@/components/dashboard/dynamic/DefaultRiskCard'
import { GPSDashboardCard } from '@/components/dashboard/GPSDashboardCard'
import { ProcessVelocityCard } from '@/components/dashboard/dynamic/ProcessVelocityCard'
import { CashFlowForecastCard } from '@/components/dashboard/dynamic/CashFlowForecastCard'
import { AreaEfficiencyCard } from '@/components/dashboard/dynamic/AreaEfficiencyCard'
import GlobalActionCenter from '@/components/tasks/GlobalActionCenter'
import TodayFocusWidget from '@/components/tasks/TodayFocusWidget'
import BirthdayWidget from '@/components/dashboard/BirthdayWidget'
import { BirthdayChecker } from '@/components/BirthdayChecker'
import TaskKanban from '@/components/tasks/TaskKanban'

const DashboardCharts = dynamic(() => import('@/components/dashboard/DashboardCharts'), {
  ssr: false,
  loading: () => <div className="animate-pulse rounded-[18px] bg-slate-100/70" style={{ minHeight: 840 }} />,
})

function getReceivablesForDays(
  installments: any[], contractsById: Map<string, any>, days: number,
  balances: Map<number, number>,
) {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const futureDate = new Date(); futureDate.setDate(today.getDate() + days); futureDate.setHours(23, 59, 59, 999)
  return installments
    .filter((i: any) => {
      const contract = contractsById.get(i.contract_id)
      if (!contract || contract.isProBono || !i.dueDate) return false
      const [y, m, d] = String(i.dueDate).split('-').map(Number)
      const due = new Date(y, m - 1, d)
      return (balances.get(Number(i.id)) || 0) > 0 && due >= today && due <= futureDate
    })
    .reduce((acc: number, i: any) => acc + (balances.get(Number(i.id)) || 0), 0)
}

const MemoTodayFocusWidget = React.memo(TodayFocusWidget)
const MemoGPSDashboardCard = React.memo(GPSDashboardCard)
const MemoProcessVelocityCard = React.memo(ProcessVelocityCard)
const MemoCashFlowForecastCard = React.memo(CashFlowForecastCard)
const MemoAreaEfficiencyCard = React.memo(AreaEfficiencyCard)
const MemoBirthdayWidget = React.memo(BirthdayWidget)
const MemoBirthdayChecker = React.memo(BirthdayChecker)
const MemoTaskKanban = React.memo(TaskKanban)
const MemoGlobalActionCenter = React.memo(GlobalActionCenter)
const MemoLiquidityGapCard = React.memo(LiquidityGapCard, (a, b) => a.gap === b.gap && a.isVisible === b.isVisible)
const MemoStuckProcessesCard = React.memo(StuckProcessesCard, (a, b) => a.count === b.count)
const MemoDefaultRiskCard = React.memo(DefaultRiskCard, (a, b) => a.riskAmount === b.riskAmount && a.count === b.count)

const CARD = 'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'
const MICRO = 'text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const CTA = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition hover:brightness-105 active:scale-[.98]'

function Filete() {
  return <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
}

function Pill({ tone, children }: { tone: 'verde' | 'ambar' | 'azul' | 'cinza' | 'vermelho'; children: React.ReactNode }) {
  const tones = {
    verde: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    ambar: 'border-amber-200 bg-amber-50 text-amber-700',
    azul: 'border-blue-200 bg-blue-50 text-blue-700',
    cinza: 'border-slate-200 bg-slate-50 text-slate-600',
    vermelho: 'border-rose-200 bg-rose-50 text-rose-700',
  }
  const dots = { verde: 'bg-emerald-500', ambar: 'bg-amber-500', azul: 'bg-blue-500', cinza: 'bg-slate-400', vermelho: 'bg-rose-500' }
  return (
    <span className={cn('inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-normal rounded-full border px-2 py-0.5 text-left text-[10px] font-bold leading-tight', tones[tone])}>
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dots[tone])} /><span className="min-w-0 break-words">{children}</span>
    </span>
  )
}

function EstadoVazio({ icon: Icon, titulo, texto, acao }: { icon: any; titulo: string; texto: string; acao?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-6 text-center sm:py-10">
      <div className="grid h-14 w-14 sm:h-[72px] sm:w-[72px] place-items-center rounded-full border-2 border-dashed border-[#c9d9ee]">
        <span className="grid h-10 w-10 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white"><Icon size={18} /></span>
      </div>
      <p className="mt-4 text-sm font-extrabold text-[#16263f]">{titulo}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#6f83a0]">{texto}</p>
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  )
}

function KpiCard({ label, value, pill, pillTone, note, icon: Icon, href, privacyKey }: any) {
  const { isVisible, toggleVisibility } = usePrivacy()
  const envUi = useEnvUi()
  const visible = isVisible(privacyKey || label)
  return (
    <motion.a href={href} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
      className={cn(CARD, 'group block min-h-[44px] p-3.5 transition-shadow hover:shadow-[0_16px_36px_rgba(20,35,70,.10)] sm:p-5')}>
      <Filete />
      <div className="flex items-start justify-between gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white"><Icon size={17} /></span>
        <span className="flex items-center gap-1 text-slate-300 transition-colors group-hover:text-blue-600">
          <button type="button" aria-label={visible ? `Ocultar ${label}` : `Mostrar ${label}`}
            onClick={(e) => { e.preventDefault(); toggleVisibility(privacyKey || label) }}
            className="grid min-h-[44px] min-w-[44px] place-items-center rounded-[10px] text-slate-400 hover:bg-[#f6faff] hover:text-blue-600 md:min-h-0 md:min-w-0 md:p-1.5">
            {visible ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
          <ArrowUpRight size={15} />
        </span>
      </div>
      <p className="mt-3 truncate text-[19px] font-extrabold leading-none tracking-tight text-[#16263f] min-[400px]:text-[21px] sm:text-[26px]">{visible ? value : '••••••'}</p>
      <p className={cn(MICRO, 'mt-2 flex flex-wrap items-center gap-2')}>
        {label}
        {envUi.kpiStamp && <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-px text-[7.5px] font-extrabold uppercase tracking-[0.08em] text-amber-700">Simulado</span>}
      </p>
      <p className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-[#6f83a0]">
        {pill && <Pill tone={pillTone || 'azul'}>{visible ? pill : '••••'}</Pill>}
        <span className="min-w-0">{visible ? note : '••••••'}</span>
      </p>
    </motion.a>
  )
}

type Aba = 'visao' | 'financeiro' | 'agenda'

export default function Page() {
  const [mounted, setMounted] = useState(false)
  const [aba, setAba] = useState<Aba>('visao')
  const [mesesGrafico, setMesesGrafico] = useState<6 | 12>(6)
  const [buscaPrazo, setBuscaPrazo] = useState('')
  const [erros, setErros] = useState<string[]>([])
  const { user, can } = useAuth()
  const { settings } = useSettings()
  const { isVisible, toggleVisibility } = usePrivacy()
  const [parecer, setParecer] = useState<string | null>(null)
  const [gerandoParecer, setGerandoParecer] = useState(false)
  const [greeting, setGreeting] = useState('')

  useEffect(() => {
    const hour = new Date().getHours()
    setGreeting(hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite')
  }, [])

  const [data, setData] = useState<{
    clients: any[]; processes: any[]; installments: any[]; contracts: any[]
    auditLogs: any[]; transactions: any[]; deadlines: any[]; publications: any[]
    publicationsPendentes: number
  }>({ clients: [], processes: [], installments: [], contracts: [], auditLogs: [], transactions: [], deadlines: [], publications: [], publicationsPendentes: 0 })

  const contractsById = useMemo(() => new Map<string, any>(data.contracts.map((c: any) => [c.id, c])), [data.contracts])
  // Saldo só na folha ativa da árvore residual (1 -> 1.1 -> 1.1.1).
  const installmentBalances = useMemo(
    () => forecastInstallmentBalances(data.installments,
      (i: any) => contractsById.get(i.contract_id)?.status),
    [data.installments, contractsById])
  const findContract = useMemo(() => contractLookup<any>(data.contracts), [data.contracts])
  const clientsById = useMemo(() => new Map<string, any>(data.clients.map((c: any) => [c.id, c])), [data.clients])

  const gerarParecer = useCallback(() => {
    setGerandoParecer(true)
    const monthlyGoal = settings.dashboard_goals?.monthly_revenue || 150000
    const now = new Date()
    const receitaMes = data.transactions
      .filter((t: any) => t.type === 'income' && t.date?.startsWith(now.toISOString().slice(0, 7)))
      .reduce((acc: number, t: any) => acc + (Number(t.amount) || 0), 0)
    const stuckInProtocol = data.contracts.filter(c => c.inssProtocol && !c.inssDeferred && !c.processNumber).length
    const stuckInJudicial = data.contracts.filter(c => !c.inssProtocol && c.processNumber && c.status === 'Aberto').length
    const todayStr = getTodayBR()
    const overdue = data.installments.filter(i => i.dueDate < todayStr && (installmentBalances.get(Number(i.id)) || 0) > 0).length
    const successful = data.processes.filter((p: any) => p.status === 'Êxito').length
    const winRate = data.processes.length > 0 ? (successful / data.processes.length) * 100 : 0
    const linhas: string[] = []
    if (receitaMes < monthlyGoal) {
      linhas.push(`Atenção financeira: faltam ${formatCurrency(monthlyGoal - receitaMes, isVisible('dashboard_insight'))} para a meta mensal. Há ${overdue} parcela(s) em atraso para cobrar.`)
    } else {
      linhas.push('Meta mensal atingida. Vale antecipar o planejamento do próximo mês.')
    }
    if (stuckInProtocol > 5) linhas.push(`Gargalo operacional: ${stuckInProtocol} contratos parados no INSS. Considere um mutirão de Mandados de Segurança esta semana.`)
    else if (stuckInJudicial > 5) linhas.push(`Judicial: ${stuckInJudicial} contratos com processo aberto sem conclusão. Verifique se há necessidade de peticionar.`)
    linhas.push(`Taxa de êxito atual de ${formatPercent(winRate)} sobre ${data.processes.length} processo(s) registrados.`)
    if (data.processes.filter((p: any) => p.status !== 'Arquivado').length === 0) {
      linhas.push('Nenhum processo ativo no momento: é hora de focar em prospecção.')
    }
    setParecer(linhas.join('\n\n'))
    setGerandoParecer(false)
  }, [data, settings.dashboard_goals?.monthly_revenue, isVisible, contractsById, installmentBalances])

  useEffect(() => {
    if (mounted && data.processes.length > 0 && !parecer && !gerandoParecer) {
      const timer = setTimeout(gerarParecer, 0)
      return () => clearTimeout(timer)
    }
  }, [mounted, data.processes.length, parecer, gerarParecer, gerandoParecer])

  useEffect(() => {
    let cancelado = false
    const fetchData = async () => {
      if (!isSupabaseConfigured) { setMounted(true); return }
      try {
        const [clientsRes, processesRes, installmentsRes, contractsRes, auditRes, transactionsRes, deadlinesRes, publicationsRes, publicationsCountRes] = await Promise.all([
          supabase.from('clients').select('id, name'),
          supabase.from('processes').select('id, number, client, client_id, type, status, deadline_date, created_at, last_update'),
          supabase.from('installments').select('id, contract_id, installmentNumber, dueDate, status, amount, amountPaid, kind, type, is_excess, parent_installment_id, installment_path'),
          supabase.from('contracts').select('id, client_id, processNumber, lawArea, isProBono, isFinanced, inssProtocol, inssDeferred, status, contractValue, amountReceivable'),
          supabase.from('audit_logs').select('id, action, table_name, record_id, performed_at, performer:performed_by(name)').order('performed_at', { ascending: false }).limit(5),
          supabase.from('financial_transactions').select('date, type, amount'),
          supabase.from('process_deadlines').select('id, process_id, deadline_date, description, status'),
          supabase.from('publications').select('id, process_id, process_number, document_type, communication_type, source, court, publication_date, suggested_days, status, created_at').order('publication_date', { ascending: false }).order('id', { ascending: false }).limit(5),
          supabase.from('publications').select('id', { count: 'exact', head: true }).eq('status', 'A triar'),
        ])
        if (cancelado) return
        const falhas = [
          ['clientes', clientsRes.error], ['processos', processesRes.error],
          ['parcelas', installmentsRes.error], ['contratos', contractsRes.error],
          ['auditoria', auditRes.error], ['movimentações', transactionsRes.error],
          ['prazos', deadlinesRes.error], ['publicações', publicationsRes.error],
        ].filter(([, e]: any) => e).map(([nome, e]: any) => `${nome}: ${e.message || 'falha na consulta'}`)
        setErros(falhas)

        const processList = processesRes.data || []
        const contractList = contractsRes.data || []
        const clientList = clientsRes.data || []
        const processById = new Map<string, any>(processList.map((p: any) => [p.id, p] as const))
        const lookup = contractLookup<any>(contractList)
        const clientById = new Map<string, any>(clientList.map((c: any) => [c.id, c] as const))
        const hoje = new Date(getTodayBR() + 'T00:00:00').getTime()

        setData({
          clients: clientList,
          processes: processList,
          installments: installmentsRes.data || [],
          contracts: contractList,
          auditLogs: auditRes.data || [],
          transactions: transactionsRes.data || [],
          publications: (publicationsRes.data || []).map((p: any) => {
            const process = processById.get(p.process_id)
            const contract = process ? lookup(process) : null
            const client = clientById.get(process?.client_id ?? contract?.client_id)
            return { ...p, client_name: client?.name || process?.client || '', area: contract?.lawArea || '' }
          }),
          publicationsPendentes: publicationsCountRes.count ?? (publicationsRes.data || []).filter((p: any) => p.status === 'A triar').length,
          deadlines: Array.from(new Map((deadlinesRes.data || []).map((d: any) => {
            const process = processById.get(d.process_id)
            const contract = process ? lookup(process) : null
            const client = clientById.get(process?.client_id ?? contract?.client_id)
            return [d.id, {
              ...d,
              process_number: process ? process.number : 'Sem processo',
              client_name: client ? client.name : (process ? process.client : 'Sem cliente'),
              area: contract?.lawArea || '',
              days_remaining: Math.ceil((new Date(d.deadline_date + 'T00:00:00').getTime() - hoje) / 86400000),
            }]
          })).values()),
        })
      } catch (error: any) {
        if (!cancelado) setErros([`Não foi possível carregar o painel: ${error?.message || 'erro inesperado'}`])
      }
      if (!cancelado) setMounted(true)
    }
    fetchData()
    let refreshTimer: ReturnType<typeof setTimeout> | null = null
    const scheduleFetch = () => {
      if (refreshTimer) clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => { void fetchData() }, 400)
    }
    const channel = supabase
      .channel('dashboard-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'processes' }, scheduleFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contracts' }, scheduleFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'installments' }, scheduleFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'financial_transactions' }, scheduleFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'process_deadlines' }, scheduleFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'publications' }, scheduleFetch)
      .subscribe()
    return () => { cancelado = true; if (refreshTimer) clearTimeout(refreshTimer); supabase.removeChannel(channel) }
  }, [])

  // --- Derivações (mesmas regras do Dashboard anterior) ---
  const activeProcessesList = useMemo(() => data.processes.filter((p: any) => p.status !== 'Arquivado' && p.status !== 'Encerrado'), [data.processes])
  const activeProcesses = activeProcessesList.length
  const totalGrossValue = activeProcessesList.reduce((acc: number, p: any) => acc + (Number(findContract(p)?.contractValue) || 0), 0)
  const successfulProcessesCount = data.processes.filter((p: any) => p.status === 'Êxito').length
  const currentWinRate = data.processes.length > 0 ? (successfulProcessesCount / data.processes.length) * 100 : 0
  const estimatedFutureRevenue = totalGrossValue * (currentWinRate / 100)

  const areaCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    activeProcessesList.forEach((p: any) => {
      const area = findContract(p)?.lawArea || 'Não informado'
      counts[area] = (counts[area] || 0) + 1
    })
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [activeProcessesList, findContract])

  const monthlyGoal = settings.dashboard_goals?.monthly_revenue || 150000
  const mesAtual = new Date().toISOString().slice(0, 7)
  const currentMonthRevenue = data.transactions
    .filter((t: any) => t.type === 'income' && t.date?.startsWith(mesAtual))
    .reduce((acc: number, t: any) => acc + (Number(t.amount) || 0), 0)
  const currentMonthExpense = data.transactions
    .filter((t: any) => t.type === 'expense' && t.date?.startsWith(mesAtual))
    .reduce((acc: number, t: any) => acc + (Number(t.amount) || 0), 0)
  const goalProgress = monthlyGoal > 0 ? Math.min((currentMonthRevenue / monthlyGoal) * 100, 100) : 0

  const inssContracts = data.contracts.filter(c => c.inssProtocol)
  const inssSuccessCount = inssContracts.filter(c => c.inssDeferred).length
  const inssFailCount = inssContracts.filter(c => !c.inssDeferred && c.inssProtocol).length
  const inssSuccessRate = inssContracts.length > 0 ? (inssSuccessCount / inssContracts.length) * 100 : 0
  const inssSuccessData = [
    { name: 'Deferidos', value: inssSuccessCount },
    { name: 'Indeferidos', value: inssFailCount },
  ].filter(d => d.value > 0)
  const stuckInProtocol = data.contracts.filter(c => c.inssProtocol && !c.inssDeferred && !c.processNumber).length
  const stuckInJudicial = data.contracts.filter(c => !c.inssProtocol && c.processNumber && c.status === 'Aberto').length

  const profitabilityByArea = useMemo(() => {
    const totals: Record<string, number> = {}
    data.contracts.forEach((c: any) => {
      const area = c.lawArea || 'Não informado'
      totals[area] = (totals[area] || 0) + Number(c.contractValue || 0)
    })
    return Object.entries(totals).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [data.contracts])

  const totalReceivable = useMemo(() => data.installments
    .filter((t: any) => contractsById.has(t.contract_id))
    .reduce((acc: number, t: any) => acc + (installmentBalances.get(Number(t.id)) || 0), 0),
    [data.installments, contractsById, installmentBalances])

  const proBonoContracts = data.contracts.filter((c: any) => c.isProBono)
  const socialImpactValue = proBonoContracts.reduce((acc: number, c: any) => acc + Number(c.contractValue || 0), 0)
  const financedContracts = data.contracts.filter((c: any) => c.isFinanced)
  const financedBalance = financedContracts.reduce((acc: number, c: any) => acc + Number(c.amountReceivable || 0), 0)
  const averageTicket = data.contracts.length > 0
    ? data.contracts.reduce((acc: number, c: any) => acc + Number(c.contractValue || 0), 0) / data.contracts.length : 0

  const winRate = data.processes.length > 0
    ? (data.processes.filter(p => {
        const s = p.status?.toLowerCase() || ''
        return ['favorável', 'concluído', 'procedente', 'acordo', 'deferido', 'ganho', 'êxito'].some(k => s.includes(k))
      }).length / data.processes.length) * 100 : 0
  const archived = data.processes.filter(p => p.status === 'Arquivado' && p.created_at && p.last_update)
  const leadTime = archived.length > 0
    ? archived.reduce((acc, p) => acc + (new Date(p.last_update).getTime() - new Date(p.created_at).getTime()) / 86400000, 0) / archived.length : 0

  const todayStr = getTodayBR()
  const overdueInstallmentsRaw = useMemo(() => data.installments.filter((i: any) => {
    const contract = contractsById.get(i.contract_id)
    if (!contract || !i.dueDate) return false
    return (installmentBalances.get(Number(i.id)) || 0) > 0 && (i.status === 'Atrasada' || i.dueDate < todayStr)
  }), [data.installments, contractsById, todayStr, installmentBalances])
  const overdueTotal = overdueInstallmentsRaw.reduce((acc: number, i: any) => acc + (installmentBalances.get(Number(i.id)) || 0), 0)
  const defaultRate = totalReceivable > 0 ? (overdueTotal / totalReceivable) * 100 : 0
  const overdueList = useMemo(() => overdueInstallmentsRaw.map((i: any) => {
    const contract = contractsById.get(i.contract_id)
    return { ...i, clientName: clientsById.get(contract?.client_id)?.name || 'Cliente não identificado', saldo: installmentBalances.get(Number(i.id)) || 0 }
  }).sort((a: any, b: any) => String(a.dueDate).localeCompare(String(b.dueDate))).slice(0, 5),
  [overdueInstallmentsRaw, contractsById, clientsById, installmentBalances])

  const aReceberMes = useMemo(() => data.installments
    .filter((i: any) => i.dueDate?.startsWith(mesAtual) && contractsById.has(i.contract_id))
    .reduce((acc: number, i: any) => acc + (installmentBalances.get(Number(i.id)) || 0), 0),
    [data.installments, contractsById, mesAtual, installmentBalances])

  const deadlinesOrdenados = useMemo(() => [...data.deadlines]
    .filter((d: any) => d.days_remaining >= 0)
    .sort((a: any, b: any) => a.days_remaining - b.days_remaining), [data.deadlines])
  const deadlinesHoje = deadlinesOrdenados.filter((d: any) => d.days_remaining === 0)
  const deadlinesSemana = deadlinesOrdenados.filter((d: any) => d.days_remaining <= 7)
  const deadlinesVencidos = data.deadlines.filter((d: any) => d.days_remaining < 0)
  const deadlinesFiltrados = deadlinesOrdenados.filter((d: any) => {
    const q = buscaPrazo.trim().toLowerCase()
    if (!q) return true
    return [d.client_name, d.process_number, d.description, d.area].join(' ').toLowerCase().includes(q)
  }).slice(0, 6)

  const mixData = [
    { name: 'Normal', value: data.contracts.filter(c => !c.isProBono && !c.isFinanced).length },
    { name: 'Pro bono', value: proBonoContracts.length },
    { name: 'Financiado', value: financedContracts.length },
  ].filter(d => d.value > 0)

  const revenueChartData = useMemo(() => [...Array(mesesGrafico)].map((_, idx) => {
    const date = new Date(); date.setDate(1); date.setMonth(date.getMonth() - (mesesGrafico - 1 - idx))
    const monthIso = date.toISOString().slice(0, 7)
    const total = data.transactions
      .filter((t: any) => t.type === 'income' && t.date?.startsWith(monthIso))
      .reduce((acc: number, t: any) => acc + (Number(t.amount) || 0), 0)
    const name = date.toLocaleString('pt-BR', { month: 'short' }).replace('.', '')
    return { name: name.charAt(0).toUpperCase() + name.slice(1), receita: total }
  }), [mesesGrafico, data.transactions])
  const maxReceita = Math.max(...revenueChartData.map(d => d.receita), 0)

  const cashFlowProjectionData = useMemo(() => [...Array(12)].map((_, idx) => {
    const date = new Date(); date.setDate(1); date.setMonth(date.getMonth() + idx)
    const monthIso = date.toISOString().slice(0, 7)
    const recorrente = data.installments
      .filter((i: any) => i.dueDate?.startsWith(monthIso) && contractsById.has(i.contract_id) && !contractsById.get(i.contract_id)?.isProBono)
      .reduce((acc: number, i: any) => acc + (installmentBalances.get(Number(i.id)) || 0), 0)
    const name = date.toLocaleString('pt-BR', { month: 'short' }).replace('.', '')
    return { name: name.charAt(0).toUpperCase() + name.slice(1), recorrente, exito: 0 }
  }), [data.installments, contractsById, installmentBalances])

  const statusChartData = useMemo(() => {
    const counts: Record<string, number> = {}
    data.processes.forEach((p: any) => { const s = p.status || 'Não informado'; counts[s] = (counts[s] || 0) + 1 })
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [data.processes])
  const instStatusChartData = useMemo(() => {
    const counts: Record<string, number> = {}
    data.installments.forEach((i: any) => { const s = i.status || 'Aberto'; counts[s] = (counts[s] || 0) + 1 })
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [data.installments])

  const churnRiskProcesses = activeProcessesList.filter(p => {
    if (!p.last_update) return true
    return (Date.now() - new Date(p.last_update).getTime()) / 86400000 > 30
  }).slice(0, 5)

  const { receivables7Days, receivables15Days, receivables30Days } = useMemo(() => ({
    receivables7Days: getReceivablesForDays(data.installments, contractsById, 7, installmentBalances),
    receivables15Days: getReceivablesForDays(data.installments, contractsById, 15, installmentBalances),
    receivables30Days: getReceivablesForDays(data.installments, contractsById, 30, installmentBalances),
  }), [data.installments, contractsById, installmentBalances])

  const tableTranslations: Record<string, string> = {
    users: 'Usuários', clients: 'Clientes', processes: 'Processos', contracts: 'Contratos',
    installments: 'Financeiro', products: 'Produtos', indicators: 'Indicadores',
    bank_accounts: 'Contas bancárias', financial_categories: 'Categorias financeiras',
    financial_transactions: 'Fluxo de caixa',
  }
  const actionTranslations: Record<string, string> = { INSERT: 'Inclusão', UPDATE: 'Alteração', DELETE: 'Exclusão' }

  const nomeMes = new Date().toLocaleString('pt-BR', { month: 'long' })
  const heroTitulo = deadlinesHoje.length > 0 || data.publicationsPendentes > 0
    ? `${deadlinesHoje.length} prazo(s) vencem hoje e ${data.publicationsPendentes} publicação(ões) aguardam leitura.`
    : 'Nenhuma pendência urgente para hoje.'
  const heroTexto = deadlinesHoje.length > 0 || data.publicationsPendentes > 0
    ? 'Comece pelos prazos de hoje, depois leia as publicações novas. O restante do escritório está resumido abaixo.'
    : 'Prazos e publicações estão em dia. Aproveite para avançar nos processos e no financeiro.'

  if (!mounted) {
    return (
      <DashboardLayout>
        <div className="animate-pulse space-y-4 sm:space-y-5">
          <div className="h-28 rounded-3xl sm:h-36 bg-slate-200/70" />
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[1, 2, 3, 4].map(i => <div key={i} className="h-28 rounded-[18px] sm:h-36 bg-slate-100" />)}
          </div>
          <div className="h-48 rounded-[18px] sm:h-72 bg-slate-100" />
        </div>
      </DashboardLayout>
    )
  }

  const abas: { id: Aba; label: string; icon: any }[] = [
    { id: 'visao', label: 'Visão geral', icon: LayoutDashboard },
    { id: 'financeiro', label: 'Financeiro', icon: Wallet },
    { id: 'agenda', label: 'Agenda da semana', icon: Calendar },
  ]

  return (
    <DashboardLayout>
      <div className="space-y-4 pb-24 sm:space-y-5 lg:pb-0">
        {/* Cabeçalho da página */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className={MICRO}>Início <span className="mx-1 text-slate-300">›</span> Painel</p>
            <h1 className="mt-1 text-[20px] font-extrabold tracking-tight text-[#16263f] sm:text-[26px]">Painel do escritório</h1>
            <p className="mt-0.5 text-[13px] text-[#6f83a0]">
              {greeting}{user?.name ? `, ${user.name.split(' ')[0]}` : ''} · {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })} · visão do dia em um lugar só
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <MemoBirthdayChecker />
            {can('processes.read') && <a href="/processos" className={CTA}>+ Novo processo</a>}
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div className="flex items-center gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-amber-800">
            <AlertTriangle className="shrink-0 text-amber-500" size={20} />
            <p className="text-sm"><strong>Banco não configurado:</strong> configure as variáveis de ambiente do sistema.</p>
          </div>
        )}
        {erros.length > 0 && (
          <div className="rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-amber-800" role="alert">
            <p className="flex items-center gap-2 text-sm font-bold"><AlertTriangle size={16} /> Parte do painel não carregou</p>
            <ul className="mt-1 list-disc pl-5 text-xs leading-relaxed">
              {erros.map(e => <li key={e}>{e}</li>)}
            </ul>
            <p className="mt-1 text-xs">Os blocos afetados podem estar vazios ou parciais. Recarregue a página; se persistir, avise o administrador.</p>
          </div>
        )}

        {/* Hero resumo do dia */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-blue-600 to-cyan-500 p-4 text-white shadow-[0_18px_40px_-16px_rgba(37,99,235,.45)] sm:p-6">
          <span className="pointer-events-none absolute -right-14 -top-20 h-56 w-56 rounded-full border-[28px] border-white/10" />
          <div className="relative flex flex-col justify-between gap-4 sm:gap-5 md:flex-row md:items-center">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80">Resumo de hoje</p>
              <h2 className="mt-1.5 text-[19px] font-extrabold leading-snug tracking-tight sm:text-[22px]">{heroTitulo}</h2>
              <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-white/90">{heroTexto}</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2 md:flex-col md:items-stretch">
              {can('prazos.read') && (
                <a href="/prazos" className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-white px-4 py-2 text-sm font-bold text-blue-700 transition hover:bg-blue-50 md:flex-none">
                  <Clock size={16} /> Ver prazos de hoje
                </a>
              )}
              {can('documents.read') && (
                <a href="/documentos" className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[12px] border border-white/50 bg-white/10 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/20 md:flex-none">
                  <FileText size={16} /> Gerar documento
                </a>
              )}
            </div>
          </div>
        </section>

        {/* KPIs */}
        <section className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Indicadores do escritório">
          {can('processes.read') && (
            <KpiCard label="Processos ativos" value={String(activeProcesses)} icon={FileText} href="/processos"
              pill={stuckInProtocol + stuckInJudicial > 0 ? `${stuckInProtocol + stuckInJudicial} aguardando andamento` : 'Em andamento'}
              pillTone={stuckInProtocol + stuckInJudicial > 0 ? 'ambar' : 'verde'}
              note={`${data.processes.length} no total`} />
          )}
          {can('prazos.read') && (
            <KpiCard label="Prazos esta semana" value={String(deadlinesSemana.length)} icon={CalendarClock} href="/prazos"
              pill={deadlinesHoje.length > 0 ? `${deadlinesHoje.length} vencem hoje` : 'Nenhum vence hoje'}
              pillTone={deadlinesHoje.length > 0 ? 'ambar' : 'verde'}
              note={deadlinesVencidos.length > 0 ? `${deadlinesVencidos.length} vencido(s)` : 'nenhum vencido'} />
          )}
          {can('receivables.read') && (
            <KpiCard label={`A receber em ${nomeMes}`} value={formatCurrency(aReceberMes)} icon={DollarSign} href="/contas-a-receber"
              privacyKey="dashboard_a_receber_mes"
              pill={overdueTotal > 0 ? `${formatCurrency(overdueTotal, isVisible('dashboard_a_receber_mes'))} em atraso` : 'Sem atraso'}
              pillTone={overdueTotal > 0 ? 'ambar' : 'verde'}
              note={`${formatCurrency(receivables30Days, isVisible('dashboard_a_receber_mes'))} nos próximos 30 dias`} />
          )}
          {can('publicacoes.read') && (
            <KpiCard label="Publicações novas" value={String(data.publicationsPendentes)} icon={Newspaper} href="/publicacoes"
              pill={data.publicationsPendentes > 0 ? 'Leitura pendente' : 'Tudo lido'}
              pillTone={data.publicationsPendentes > 0 ? 'azul' : 'verde'}
              note="aguardando triagem" />
          )}
        </section>

        {/* Abas pill */}
        <nav className="ij-tabbar -mx-3 flex gap-2 px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" aria-label="Seções do painel">
          {abas.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setAba(id)} aria-pressed={aba === id}
              className={cn('inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold transition',
                aba === id
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
                  : 'border border-[#e3e8f2] bg-white text-[#6f83a0] hover:border-blue-200 hover:text-blue-700')}>
              <Icon size={15} /> {label}
            </button>
          ))}
        </nav>

        {aba === 'visao' && (
          <div className="space-y-4 sm:space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:gap-5 xl:grid-cols-3">
              <div className="space-y-4 sm:space-y-5 xl:col-span-2">
                {/* Recebimentos */}
                {can('cashflow.read') && (
                  <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                    <Filete />
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-extrabold text-[#16263f]">Recebimentos</h3>
                        <p className="mt-0.5 text-xs text-[#6f83a0]">Valores recebidos por mês</p>
                      </div>
                      <div className="flex rounded-full bg-[#edf2f9] p-1" role="group" aria-label="Período do gráfico">
                        {([6, 12] as const).map(m => (
                          <button key={m} type="button" onClick={() => setMesesGrafico(m)} aria-pressed={mesesGrafico === m}
                            className={cn('min-h-[44px] rounded-full px-3 py-1.5 text-xs font-bold transition md:min-h-0',
                              mesesGrafico === m ? 'bg-white text-blue-700 shadow-sm' : 'text-[#6f83a0] hover:text-blue-700')}>
                            {m} meses
                          </button>
                        ))}
                      </div>
                    </div>
                    {maxReceita > 0 ? (
                      <div className="mt-4 flex h-[148px] sm:mt-5 sm:h-[168px] items-end gap-1 sm:gap-3" role="img"
                        aria-label={`Recebimentos dos últimos ${mesesGrafico} meses`}>
                        {revenueChartData.map(d => {
                          const destaque = d.receita >= maxReceita * 0.85 && d.receita > 0
                          return (
                            <div key={d.name} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5 self-stretch">
                              <span className="hidden whitespace-nowrap text-[10px] font-bold text-[#6f83a0] sm:block">
                                {isVisible('dashboard_recebimentos') ? formatCurrency(d.receita) : '•••'}
                              </span>
                              <div title={`${d.name}: ${formatCurrency(d.receita, isVisible('dashboard_recebimentos'))}`}
                                className={cn('w-full max-w-12 rounded-t-[8px] transition-all duration-500',
                                  destaque ? 'bg-gradient-to-t from-blue-600 to-cyan-500' : 'bg-[#dbe7f6]')}
                                style={{ height: `${Math.max(3, (d.receita / maxReceita) * 100)}%` }} />
                              <span className="text-[9px] font-bold uppercase text-slate-400 sm:text-[10px] sm:tracking-[0.14em]">{d.name}</span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <EstadoVazio icon={Wallet} titulo="Nenhum recebimento no período"
                        texto="Quando houver recebimentos registrados, o gráfico aparece aqui mês a mês."
                        acao={can('receivables.read') ? <a href="/contas-a-receber" className={CTA}>Ver contas a receber</a> : undefined} />
                    )}
                  </section>
                )}

                {/* Próximos prazos */}
                {can('prazos.read') && (
                  <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                    <Filete />
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-extrabold text-[#16263f]">Próximos prazos</h3>
                        <p className="mt-0.5 text-xs text-[#6f83a0]">Ordenados pelo vencimento. Toque em uma linha para abrir o processo.</p>
                      </div>
                      <a href="/prazos" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-blue-700 hover:underline md:min-h-0">
                        Ver todos <ChevronRight size={15} />
                      </a>
                    </div>
                    <label className="mt-4 flex min-h-[44px] items-center gap-2 rounded-[12px] border border-[#e3e8f2] bg-[#f9fbfe] px-3 focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-500/10">
                      <Search size={15} className="shrink-0 text-slate-400" />
                      <input value={buscaPrazo} onChange={e => setBuscaPrazo(e.target.value)}
                        placeholder="Buscar nos prazos…" aria-label="Buscar nos prazos"
                        className="w-full bg-transparent py-2 text-base outline-none placeholder:text-slate-400 sm:text-sm" />
                    </label>
                    {deadlinesFiltrados.length === 0 ? (
                      <EstadoVazio icon={CheckCircle2}
                        titulo={buscaPrazo ? 'Nenhum prazo encontrado' : 'Nenhum prazo pendente'}
                        texto={buscaPrazo ? `Nenhum prazo encontrado para “${buscaPrazo}”.` : 'Quando um prazo novo for cadastrado, ele aparece aqui ordenado pelo vencimento.'}
                        acao={<a href="/calendario" className={CTA}>Abrir calendário</a>} />
                    ) : (
                      <>
                        <div className="mt-4 hidden overflow-x-auto md:block">
                          <table className="w-full text-left text-[13px]">
                            <thead>
                              <tr className="bg-[#f9fbfe]">
                                <th className={cn(MICRO, 'rounded-l-[10px] px-3 py-2.5')}>Processo</th>
                                <th className={cn(MICRO, 'px-3 py-2.5')}>Área</th>
                                <th className={cn(MICRO, 'px-3 py-2.5')}>Vence</th>
                                <th className={cn(MICRO, 'rounded-r-[10px] px-3 py-2.5')}>Situação</th>
                                <th className="w-8" />
                              </tr>
                            </thead>
                            <tbody>
                              {deadlinesFiltrados.map((d: any) => (
                                <tr key={d.id} onClick={() => { window.location.href = `/processos/${d.process_id}` }}
                                  className="cursor-pointer border-b border-[#e8eef5] transition-colors last:border-0 hover:bg-[#f6faff]">
                                  <td className="max-w-[320px] px-3 py-3">
                                    <p className="truncate font-bold text-[#16263f]">{d.client_name}</p>
                                    <p className="truncate text-xs text-[#6f83a0]">{d.process_number}{d.description ? ` · ${d.description}` : ''}</p>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-3 text-[#556a80]">{d.area || '—'}</td>
                                  <td className="whitespace-nowrap px-3 py-3 font-semibold tabular-nums text-[#16263f]">
                                    {d.days_remaining === 0 ? 'Hoje' : d.days_remaining === 1 ? 'Amanhã' : formatDate(d.deadline_date)}
                                  </td>
                                  <td className="px-3 py-3">
                                    {d.days_remaining === 0 ? <Pill tone="ambar">Vence hoje</Pill>
                                      : d.days_remaining <= 2 ? <Pill tone="azul">Em preparo</Pill>
                                      : <Pill tone="cinza">Programado</Pill>}
                                  </td>
                                  <td className="px-2 py-3 text-slate-300"><ChevronRight size={15} /></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="mt-4 space-y-3 md:hidden">
                          {deadlinesFiltrados.map((d: any) => (
                            <a key={d.id} href={`/processos/${d.process_id}`}
                              className="block min-h-[44px] rounded-[14px] border border-[#e3e8f2] bg-white p-3.5">
                              <p className="truncate text-sm font-bold text-[#16263f]">{d.client_name}</p>
                              <p className="truncate border-b border-[#e8eef5] pb-2.5 text-xs text-[#6f83a0]">{d.process_number}{d.description ? ` · ${d.description}` : ''}</p>
                              <dl className="mt-2.5 space-y-1.5 text-xs">
                                <div className="flex items-center justify-between gap-3"><dt className={MICRO}>Área</dt><dd className="font-semibold text-[#16263f]">{d.area || '—'}</dd></div>
                                <div className="flex items-center justify-between gap-3"><dt className={MICRO}>Vence</dt>
                                  <dd className="font-semibold tabular-nums text-[#16263f]">{d.days_remaining === 0 ? 'Hoje' : d.days_remaining === 1 ? 'Amanhã' : formatDate(d.deadline_date)}</dd></div>
                                <div className="flex items-center justify-between gap-3"><dt className={MICRO}>Situação</dt>
                                  <dd>{d.days_remaining === 0 ? <Pill tone="ambar">Vence hoje</Pill> : d.days_remaining <= 2 ? <Pill tone="azul">Em preparo</Pill> : <Pill tone="cinza">Programado</Pill>}</dd></div>
                              </dl>
                            </a>
                          ))}
                        </div>
                      </>
                    )}
                  </section>
                )}
              </div>

              <div className="space-y-4 sm:space-y-5">
                {/* Processos por área */}
                {can('processes.read') && (
                  <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                    <Filete />
                    <h3 className="text-base font-extrabold text-[#16263f]">Processos por área</h3>
                    <p className="mt-0.5 text-xs text-[#6f83a0]">{activeProcesses} processo(s) ativo(s) no total</p>
                    {areaCounts.length === 0 ? (
                      <EstadoVazio icon={Briefcase} titulo="Nenhum processo ativo"
                        texto="Cadastre o primeiro processo para ver a distribuição por área aqui."
                        acao={<a href="/processos" className={CTA}>Novo processo</a>} />
                    ) : (
                      <ul className="mt-3 divide-y divide-[#e8eef5]">
                        {areaCounts.slice(0, 6).map(area => (
                          <li key={area.name} className="py-3 first:pt-1 last:pb-0">
                            <div className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0 truncate text-sm font-bold text-[#16263f]">{area.name}</span>
                              <span className="shrink-0 text-sm font-bold tabular-nums text-[#16263f]">
                                {area.value} <span className="font-semibold text-[#6f83a0]">· {activeProcesses > 0 ? Math.round((area.value / activeProcesses) * 100) : 0}%</span>
                              </span>
                            </div>
                            <div className="mt-2 h-[7px] overflow-hidden rounded-full bg-[#edf2f9]">
                              <motion.div initial={{ width: 0 }} animate={{ width: `${areaCounts[0].value > 0 ? (area.value / areaCounts[0].value) * 100 : 0}%` }}
                                transition={{ duration: 0.7 }} className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500" />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}

                {/* Publicações recentes */}
                {can('publicacoes.read') && (
                  <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                    <Filete />
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-base font-extrabold text-[#16263f]">Publicações recentes</h3>
                      <a href="/publicacoes" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-blue-700 hover:underline md:min-h-0">
                        Ver todas <ChevronRight size={15} />
                      </a>
                    </div>
                    {data.publications.length === 0 ? (
                      <EstadoVazio icon={Inbox} titulo="Nenhuma publicação nova"
                        texto="Quando uma publicação chegar, ela aparece aqui para leitura e triagem."
                        acao={<a href="/publicacoes" className={cn(BTN_OUTLINE, 'min-h-[44px]')}>Ver histórico</a>} />
                    ) : (
                      <ul className="mt-2 divide-y divide-[#e8eef5]">
                        {data.publications.slice(0, 3).map((p: any) => (
                          <li key={p.id}>
                            <a href="/publicacoes" className="group flex min-h-[44px] items-start gap-3 py-3">
                              <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-[#edf5ff] text-blue-700"><Newspaper size={16} /></span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-bold text-[#16263f] group-hover:text-blue-700">
                                  {p.document_type || p.communication_type || 'Publicação'}{p.client_name ? ` — ${p.client_name}` : ''}
                                </span>
                                <span className="mt-0.5 block truncate text-xs text-[#6f83a0]">
                                  {[p.source, p.court, p.suggested_days ? `gera prazo de ${p.suggested_days} dias` : 'sem prazo novo'].filter(Boolean).join(' · ')}
                                </span>
                              </span>
                              <span className="shrink-0 text-[11px] font-semibold text-slate-400">
                                {p.publication_date ? formatDate(p.publication_date) : ''}
                              </span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}

                {/* Alerta real */}
                {can('receivables.read') && overdueInstallmentsRaw.length > 0 && (
                  <section className="rounded-[18px] border border-amber-200 bg-amber-50 p-3.5 sm:p-5">
                    <div className="flex items-start gap-3">
                      <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-amber-100 text-amber-700"><AlertTriangle size={16} /></span>
                      <div className="min-w-0">
                        <h3 className="text-sm font-extrabold text-amber-900">{overdueInstallmentsRaw.length} parcela(s) em atraso</h3>
                        <p className="mt-0.5 text-xs leading-relaxed text-amber-800">
                          Somam {formatCurrency(overdueTotal, isVisible('dashboard_overdue'))}. Vale cobrar hoje para não deixar o atraso crescer.
                        </p>
                        <a href="/contas-a-receber" className="mt-3 inline-flex min-h-[44px] items-center rounded-[12px] border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100">
                          Ver parcelas
                        </a>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            </div>

            {/* Acesso rápido */}
            <section aria-label="Acesso rápido">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
                {[
                  { label: 'Novo cliente', icon: Users, href: '/clientes', show: can('clients.read') },
                  { label: 'Novo processo', icon: FileText, href: '/processos', show: can('processes.read') },
                  { label: 'Publicações', icon: Newspaper, href: '/publicacoes', show: can('publicacoes.read') },
                  { label: 'Prazos', icon: CalendarClock, href: '/prazos', show: can('prazos.read') },
                  { label: 'Lançar receita', icon: DollarSign, href: '/contas-a-receber', show: can('receivables.read') },
                  { label: 'Nova despesa', icon: Wallet, href: '/fluxo-caixa', show: can('cashflow.read') },
                  { label: 'Contratos', icon: Briefcase, href: '/contratos', show: can('contracts.read') },
                  { label: 'Relatórios', icon: TrendingUp, href: '/relatorios', show: can('reports.read') },
                ].filter(a => a.show).map(action => (
                  <a key={action.label} href={action.href} title={action.label} className={cn(BTN_OUTLINE, 'min-h-[44px] min-w-0')}>
                    <span className="shrink-0 rounded-md bg-[#edf5ff] p-1 text-blue-700"><action.icon size={14} /></span>
                    <span className="truncate text-xs font-semibold text-slate-700">{action.label}</span>
                  </a>
                ))}
              </div>
            </section>

            {/* Prioridades de hoje */}
            <section>
              <h3 className="text-base font-extrabold text-[#16263f]">Prioridades de hoje</h3>
              <p className="mt-0.5 text-xs text-[#6f83a0]">Indicadores que exigem atenção imediata</p>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
                <MemoTodayFocusWidget />
                <MemoLiquidityGapCard gap={totalReceivable - overdueTotal} isVisible={isVisible('dashboard_liquidity')} toggleVisibility={() => toggleVisibility('dashboard_liquidity')} />
                <MemoStuckProcessesCard count={stuckInProtocol + stuckInJudicial} onAction={() => { window.location.href = '/processos' }} />
                <MemoDefaultRiskCard riskAmount={overdueTotal} count={overdueInstallmentsRaw.length} onAction={() => { window.location.href = '/contas-a-receber' }} />
                <MemoGPSDashboardCard />
                <MemoProcessVelocityCard />
                <MemoCashFlowForecastCard />
                <MemoAreaEfficiencyCard />
              </div>
            </section>

            {/* Gargalos + parecer */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-5 xl:grid-cols-3">
              {can('processes.read') && (
                <a href="/processos" className={cn(CARD, 'block p-3.5 transition-shadow hover:shadow-[0_16px_36px_rgba(20,35,70,.10)] sm:p-5')}>
                  <Filete />
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-rose-50 text-rose-600"><Zap size={17} /></span>
                    <h3 className="text-sm font-extrabold leading-tight text-[#16263f] sm:text-base">Gargalos no INSS</h3>
                  </div>
                  <p className="mt-3 text-[20px] font-extrabold sm:mt-4 sm:text-[26px] leading-none text-rose-700">{stuckInProtocol}</p>
                  <p className="mt-1.5 text-xs text-[#6f83a0]">contrato(s) parado(s) em protocolo, sem processo</p>
                  <p className="mt-3 rounded-[12px] border border-[#e3e8f2] bg-[#f9fbfe] p-2.5 text-xs leading-relaxed sm:p-3 text-[#556a80]">
                    Considere Mandado de Segurança para protocolos com mais de 45 dias sem resposta.
                  </p>
                </a>
              )}
              {can('processes.read') && (
                <a href="/processos" className={cn(CARD, 'block p-3.5 transition-shadow hover:shadow-[0_16px_36px_rgba(20,35,70,.10)] sm:p-5')}>
                  <Filete />
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#edf5ff] text-blue-700"><Scale size={17} /></span>
                    <h3 className="text-sm font-extrabold leading-tight text-[#16263f] sm:text-base">Gargalos na Justiça</h3>
                  </div>
                  <p className="mt-3 text-[20px] font-extrabold sm:mt-4 sm:text-[26px] leading-none text-blue-700">{stuckInJudicial}</p>
                  <p className="mt-1.5 text-xs text-[#6f83a0]">contrato(s) com processo aberto sem conclusão</p>
                  <p className="mt-3 rounded-[12px] border border-[#e3e8f2] bg-[#f9fbfe] p-2.5 text-xs leading-relaxed sm:p-3 text-[#556a80]">
                    Verifique processos parados há mais de 30 dias na mesma fase.
                  </p>
                </a>
              )}
              <section className={cn(CARD, 'col-span-2 p-3.5 sm:p-5 xl:col-span-1')}>
                <Filete />
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-[#16263f]">Parecer do escritório</h3>
                  <span className="flex items-center gap-1">
                    <button type="button" aria-label={isVisible('dashboard_insight') ? 'Ocultar valores do parecer' : 'Mostrar valores do parecer'}
                      onClick={() => toggleVisibility('dashboard_insight')} className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}>
                      {isVisible('dashboard_insight') ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>
                    <button type="button" onClick={gerarParecer} disabled={gerandoParecer}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-2 text-xs font-bold text-blue-700 hover:bg-[#f6faff] md:min-h-0 md:py-1.5">
                      {gerandoParecer ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} Recalcular
                    </button>
                  </span>
                </div>
                {parecer ? (
                  <div className="mt-3 space-y-3">
                    {parecer.split('\n\n').map((linha, i) => (
                      <p key={i} className="border-l-2 border-blue-200 pl-3 text-[13px] leading-relaxed text-[#556a80]">{linha}</p>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 flex items-center gap-2 text-sm text-[#6f83a0]"><Loader2 size={15} className="animate-spin" /> Preparando o parecer…</p>
                )}
              </section>
            </div>

            {/* Auditoria */}
            {can('audit.read') && (
              <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                <Filete />
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-[#16263f]">Atividades recentes</h3>
                    <p className="mt-0.5 text-xs text-[#6f83a0]">Últimas alterações registradas</p>
                  </div>
                  <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-[#edf5ff] text-blue-700"><Clock size={17} /></span>
                </div>
                {data.auditLogs.length === 0 ? (
                  <EstadoVazio icon={Database} titulo="Nenhuma atividade registrada"
                    texto="Quando algo for alterado no sistema, o registro aparece aqui." />
                ) : (
                  <ul className="mt-3 divide-y divide-[#e8eef5]">
                    {data.auditLogs.map((log: any) => (
                      <li key={log.id} className="flex min-h-[44px] items-center gap-3 py-3">
                        <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-[10px]',
                          log.action === 'INSERT' ? 'bg-emerald-50 text-emerald-700' : log.action === 'UPDATE' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700')}>
                          {log.action === 'INSERT' ? <CheckCircle2 size={15} /> : log.action === 'UPDATE' ? <TrendingUp size={15} /> : <AlertTriangle size={15} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-[#16263f]">
                            <strong>{log.performer?.name || 'Sistema'}</strong> · {(actionTranslations[log.action] || log.action).toLowerCase()} em <strong>{tableTranslations[log.table_name] || log.table_name}</strong>
                          </span>
                          <span className="block truncate text-xs text-[#6f83a0]">Registro #{log.record_id} · {new Date(log.performed_at).toLocaleString('pt-BR')}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}

        {aba === 'financeiro' && (
          <div className="space-y-4 sm:space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:gap-5 xl:grid-cols-3">
              {/* Fluxo do mês */}
              {can('cashflow.read') && (
                <section className={cn(CARD, 'p-3.5 sm:p-5 xl:col-span-2')}>
                  <Filete />
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-extrabold text-[#16263f]">Fluxo do mês</h3>
                      <p className="mt-0.5 text-xs text-[#6f83a0]">Recebido, a receber e em atraso em {nomeMes}</p>
                    </div>
                    <Pill tone={currentMonthRevenue - currentMonthExpense >= 0 ? 'verde' : 'vermelho'}>
                      {currentMonthRevenue - currentMonthExpense >= 0 ? 'Saldo positivo' : 'Saldo negativo'}
                    </Pill>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:mt-5 sm:grid-cols-3 sm:gap-3">
                    {[
                      { label: 'Recebido', value: currentMonthRevenue, tone: 'text-emerald-700' },
                      { label: 'A receber', value: aReceberMes, tone: 'text-blue-700' },
                      { label: 'Em atraso', value: overdueTotal, tone: 'text-amber-700' },
                    ].map(item => (
                      <div key={item.label} className="rounded-[14px] border border-[#e3e8f2] bg-[#f9fbfe] p-3 last:col-span-2 sm:p-3.5 sm:last:col-span-1">
                        <p className={MICRO}>{item.label}</p>
                        <p className={cn('mt-1.5 truncate text-base font-extrabold tabular-nums sm:text-lg', item.tone)}>
                          {formatCurrency(item.value, isVisible('dashboard_fluxo_mes'))}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-[#6f83a0]">
                    Saídas do mês: {formatCurrency(currentMonthExpense, isVisible('dashboard_fluxo_mes'))} · saldo do mês: {formatCurrency(currentMonthRevenue - currentMonthExpense, isVisible('dashboard_fluxo_mes'))}
                  </p>
                </section>
              )}

              {/* Meta mensal */}
              {can('contracts.read') && (
                <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                  <Filete />
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="flex items-center gap-2 text-base font-extrabold text-[#16263f]">
                        <Target className="text-blue-600" size={18} /> Meta mensal
                      </h3>
                      <p className="mt-0.5 text-xs text-[#6f83a0]">Progresso por recebimentos reais</p>
                    </div>
                    <button type="button" aria-label={isVisible('dashboard_goal') ? 'Ocultar meta' : 'Mostrar meta'}
                      onClick={() => toggleVisibility('dashboard_goal')} className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}>
                      {isVisible('dashboard_goal') ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>
                  </div>
                  <p className="mt-3 text-[20px] font-extrabold sm:mt-4 sm:text-[26px] leading-none text-[#16263f]">
                    {isVisible('dashboard_goal') ? `${goalProgress.toFixed(1)}%` : '•••%'}
                  </p>
                  <p className="mt-1.5 text-xs text-[#6f83a0]">da meta de {formatCurrency(monthlyGoal, isVisible('dashboard_goal'))}</p>
                  <div className="mt-4 h-3 overflow-hidden rounded-full bg-[#edf2f9]">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${goalProgress}%` }} transition={{ duration: 0.9 }}
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500" />
                  </div>
                  <div className="mt-2 flex justify-between text-[11px] font-semibold text-[#6f83a0]">
                    <span>R$ 0</span><span>{formatCurrency(monthlyGoal, isVisible('dashboard_goal'))}</span>
                  </div>
                </section>
              )}
            </div>

            {/* Indicadores financeiros */}
            <section className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Indicadores financeiros">
              {can('contracts.read') && (
                <KpiCard label="Ticket médio" value={formatCurrency(averageTicket)} icon={DollarSign} href="/contratos"
                  privacyKey="dashboard_ticket" pill={`${data.contracts.length} contrato(s)`} pillTone="azul" note="valor médio por contrato" />
              )}
              {can('contracts.read') && (
                <KpiCard label="Impacto social" value={formatCurrency(socialImpactValue)} icon={Heart} href="/contratos"
                  privacyKey="dashboard_social" pill={`${proBonoContracts.length} pro bono`} pillTone="verde" note="em contratos pro bono" />
              )}
              {can('contracts.read') && (
                <KpiCard label="Financiados" value={String(financedContracts.length)} icon={TrendingUp} href="/contratos"
                  privacyKey="dashboard_financiados" pill={formatCurrency(financedBalance, isVisible('dashboard_financiados'))} pillTone="azul" note="saldo financiado" />
              )}
              {can('contracts.read') && (
                <KpiCard label="Inadimplência" value={`${defaultRate.toFixed(1)}%`} icon={AlertTriangle} href="/contas-a-receber"
                  privacyKey="dashboard_inadimplencia" pill={`${overdueInstallmentsRaw.length} parcela(s)`}
                  pillTone={overdueInstallmentsRaw.length > 0 ? 'ambar' : 'verde'} note="sobre o total a receber" />
              )}
            </section>

            <div className="grid grid-cols-1 gap-3 sm:gap-5 xl:grid-cols-2">
              {can('contracts.read') && (
                <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                  <Filete />
                  <h3 className="text-base font-extrabold text-[#16263f]">Parcelas em atraso</h3>
                  {overdueList.length === 0 ? (
                    <EstadoVazio icon={CheckCircle2} titulo="Nenhuma parcela em atraso"
                      texto="Quando uma parcela vencer sem pagamento, ela aparece aqui para cobrança." />
                  ) : (
                    <ul className="mt-2 divide-y divide-[#e8eef5]">
                      {overdueList.map((i: any) => (
                        <li key={i.id}>
                          <a href="/contas-a-receber" className="flex min-h-[44px] items-center justify-between gap-3 py-3">
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-bold text-[#16263f]">{i.clientName}</span>
                              <span className="block text-xs text-[#6f83a0]">Parcela {i.installmentNumber} · venceu em {formatDate(i.dueDate)}</span>
                            </span>
                            <span className="shrink-0 text-sm font-extrabold tabular-nums text-amber-700">
                              {formatCurrency(i.saldo, isVisible('dashboard_overdue'))}
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {can('contracts.read') && (
                <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                  <Filete />
                  <h3 className="text-base font-extrabold text-[#16263f]">Próximos recebimentos</h3>
                  <ul className="mt-3 space-y-3">
                    {[
                      { label: 'Próximos 7 dias', value: receivables7Days },
                      { label: 'Próximos 15 dias', value: receivables15Days },
                      { label: 'Próximos 30 dias', value: receivables30Days },
                    ].map(item => (
                      <li key={item.label} className="flex min-h-[44px] items-center justify-between gap-3 rounded-[14px] border border-[#e3e8f2] bg-[#f9fbfe] px-3.5 py-2.5">
                        <span className="text-sm font-semibold text-[#556a80]">{item.label}</span>
                        <span className="text-sm font-extrabold tabular-nums text-[#16263f]">{formatCurrency(item.value, isVisible('dashboard_upcoming'))}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 border-t border-[#e8eef5] pt-4">
                    <p className={MICRO}>Receita futura estimada</p>
                    <p className="mt-1.5 text-lg font-extrabold text-blue-700 sm:text-xl">{formatCurrency(estimatedFutureRevenue, isVisible('pipeline_revenue'))}</p>
                    <p className="mt-1 text-xs text-[#6f83a0]">
                      De {formatCurrency(totalGrossValue, isVisible('pipeline_revenue'))} em contratos de processos ativos, pela taxa de êxito atual de {formatPercent(currentWinRate)}.
                    </p>
                  </div>
                </section>
              )}
            </div>

            {/* Risco de abandono */}
            {can('processes.read') && (
              <section className={cn(CARD, 'p-3.5 sm:p-5')}>
                <Filete />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-[#16263f]">Processos sem movimentação</h3>
                  <Pill tone={churnRiskProcesses.length > 0 ? 'vermelho' : 'verde'}>
                    {churnRiskProcesses.length > 0 ? `${churnRiskProcesses.length} para olhar` : 'Todos ativos'}
                  </Pill>
                </div>
                {churnRiskProcesses.length === 0 ? (
                  <EstadoVazio icon={CheckCircle2} titulo="Todos os processos ativos"
                    texto="Nenhum processo ativo está há mais de 30 dias sem movimentação." />
                ) : (
                  <ul className="mt-2 divide-y divide-[#e8eef5]">
                    {churnRiskProcesses.map((p: any) => (
                      <li key={p.id}>
                        <a href={`/processos/${p.id}`} className="flex min-h-[44px] items-center justify-between gap-3 py-3">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-bold text-[#16263f]">{p.number}</span>
                            <span className="block truncate text-xs text-[#6f83a0]">{p.client || 'Sem cliente'}</span>
                          </span>
                          <span className="shrink-0 text-xs font-bold text-rose-600">
                            {p.last_update ? `${Math.floor((Date.now() - new Date(p.last_update).getTime()) / 86400000)} dias` : 'sem registro'}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <DashboardCharts
              user={user}
              mixData={mixData}
              revenueChartData={revenueChartData}
              cashFlowProjectionData={cashFlowProjectionData}
              profitabilityByArea={profitabilityByArea}
              areaChartData={areaCounts}
              statusChartData={statusChartData}
              instStatusChartData={instStatusChartData}
              inssSuccessData={inssSuccessData}
              leadTime={leadTime}
              winRate={winRate}
              inssSuccessRate={inssSuccessRate}
              inssSuccessCount={inssSuccessCount}
            />
          </div>
        )}

        {aba === 'agenda' && (
          <div className="space-y-4 sm:space-y-5">
            <section className={cn(CARD, 'p-3.5 sm:p-5')}>
              <Filete />
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-[#16263f]">Agenda da semana</h3>
                  <p className="mt-0.5 text-xs text-[#6f83a0]">Prazos dos próximos 7 dias, agrupados por dia</p>
                </div>
                <a href="/calendario" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-blue-700 hover:underline md:min-h-0">
                  Abrir calendário <ChevronRight size={15} />
                </a>
              </div>
              {deadlinesSemana.length === 0 ? (
                <EstadoVazio icon={Calendar} titulo="Semana livre"
                  texto="Nenhum prazo vence nos próximos 7 dias. Quando houver compromisso, ele aparece aqui por dia."
                  acao={<a href="/prazos" className={CTA}>Novo compromisso</a>} />
              ) : (
                <div className="mt-4 space-y-4 sm:space-y-5">
                  {Array.from(new Set(deadlinesSemana.map((d: any) => d.deadline_date))).map(dia => (
                    <div key={dia}>
                      <p className="flex items-center gap-3">
                        <span className={MICRO}>
                          {dia === todayStr ? 'Hoje' : new Date(dia + 'T00:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'numeric' })}
                        </span>
                        <span className="h-px flex-1 bg-[#e8eef5]" />
                      </p>
                      <ul className="mt-2 divide-y divide-[#e8eef5]">
                        {deadlinesSemana.filter((d: any) => d.deadline_date === dia).map((d: any) => (
                          <li key={d.id}>
                            <a href={`/processos/${d.process_id}`} className="flex min-h-[44px] items-center gap-3 py-3">
                              <span className="shrink-0 rounded-[10px] bg-[#edf5ff] px-2.5 py-1.5 text-xs font-extrabold tabular-nums text-blue-700">
                                {formatDate(d.deadline_date)}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-bold text-[#16263f]">{d.client_name}</span>
                                <span className="block truncate text-xs text-[#6f83a0]">{d.description || d.process_number}{d.area ? ` · ${d.area}` : ''}</span>
                              </span>
                              {d.days_remaining === 0 ? <Pill tone="ambar">Hoje</Pill> : <Pill tone="azul">Programado</Pill>}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="grid grid-cols-1 gap-3 sm:gap-5 xl:grid-cols-3">
              <div className="xl:col-span-1"><MemoTodayFocusWidget /></div>
              <section className={cn(CARD, 'p-3 sm:p-5 xl:col-span-2')}>
                <Filete />
                <MemoTaskKanban />
              </section>
            </div>
            <MemoBirthdayWidget />
          </div>
        )}
      </div>

      {/* Navegação inferior do celular (mockup aprovado) */}
      <nav aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#e3e8f2] bg-white/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur lg:hidden">
        <div className="flex">
          {[
            { label: 'Painel', icon: LayoutDashboard, href: '/', ativo: true, show: true },
            { label: 'Processos', icon: Briefcase, href: '/processos', ativo: false, show: can('processes.read') },
            { label: 'Prazos', icon: CalendarClock, href: '/prazos', ativo: false, show: can('prazos.read') },
            { label: 'Publicações', icon: Newspaper, href: '/publicacoes', ativo: false, show: can('publicacoes.read') },
            { label: 'Mais', icon: MoreHorizontal, href: '/configuracoes', ativo: false, show: true },
          ].filter(i => i.show).map(item => (
            <a key={item.label} href={item.href} aria-current={item.ativo ? 'page' : undefined}
              className={cn('flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-bold',
                item.ativo ? 'text-blue-700' : 'text-[#6f83a0]')}>
              <item.icon size={20} />
              <span className="max-w-full truncate">{item.label}</span>
            </a>
          ))}
        </div>
      </nav>
      <MemoGlobalActionCenter />
    </DashboardLayout>
  )
}
