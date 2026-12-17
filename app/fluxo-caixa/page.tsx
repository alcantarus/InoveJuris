'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { TruncationNotice } from '@/components/TruncationNotice'
import { BtnAcao } from '@/components/BtnAcao'
import { partialKpiMessage } from '@/lib/truncation'
import {
  cashflowHomeErrorMessage,
  cumulativeBalanceSeries,
  forecastInstallmentBalances,
  parseCashflowHome,
  parseCategoryTotals,
  type CashflowDayPoint,
  type CashflowHome,
} from '@/lib/cashflow-home'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRightLeft,
  Plus,
  History,
  CreditCard,
  PieChart as PieChartIcon,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  HandCoins,
  Eye,
  EyeOff,
  ChevronRight,
} from 'lucide-react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from 'recharts'
import { motion } from 'motion/react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatDate, cn, formatCurrency, formatCurrencyWith, getTodayBR } from '@/lib/utils'
import { BTN_OUTLINE } from '@/lib/button-styles'
import { usePrivacy } from '@/components/providers/PrivacyProvider'

const CARD =
  'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_-18px_rgba(20,35,70,.18)]'
const LABEL = 'text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const TILE_GRADIENT =
  'grid shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

const TABS = [
  { label: 'Visão geral', href: '/fluxo-caixa', active: true },
  { label: 'Movimentações', href: '/fluxo-caixa/movimentacoes', active: false },
  { label: 'Contas', href: '/fluxo-caixa/contas', active: false },
  { label: 'Categorias', href: '/fluxo-caixa/categorias', active: false },
]

/** Estado vazio modelo Synapse: ícone em tile gradiente + frase + próxima ação. */
function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ElementType
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <div className={cn(TILE_GRADIENT, 'h-12 w-12')}>
        <Icon size={22} />
      </div>
      <p className="mt-4 text-sm font-bold text-[#16263f]">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[#6f83a0]">{description}</p>
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  )
}

function TransactionTypeIcon({ type }: { type: string }) {
  return (
    <div
      className={cn(
        'grid h-10 w-10 shrink-0 place-items-center rounded-[10px]',
        type === 'income'
          ? 'bg-emerald-50 text-emerald-600'
          : type === 'expense'
            ? 'bg-rose-50 text-rose-600'
            : 'bg-[#edf5ff] text-blue-600',
      )}
    >
      {type === 'income' ? (
        <ArrowUpRight size={18} />
      ) : type === 'expense' ? (
        <ArrowDownRight size={18} />
      ) : (
        <ArrowRightLeft size={18} />
      )}
    </div>
  )
}

const amountLabel = (t: any, visible: boolean) =>
  `${t.type === 'expense' ? '-' : t.type === 'income' ? '+' : ''}${formatCurrency(Number(t.amount || 0), visible)}`

const amountColor = (t: any) =>
  t.type === 'income' ? 'text-emerald-600' : t.type === 'expense' ? 'text-rose-600' : 'text-[#16263f]'

export default function FluxoCaixaPage() {
  const router = useRouter()
  const { isVisible, toggleVisibility } = usePrivacy()
  const visible = isVisible('cashflow_all')
  const [mounted, setMounted] = useState(false)
  const { activeOrganizationId } = useAuth()
  const [home, setHome] = useState<CashflowHome | null>(null)
  const [homeUnavailable, setHomeUnavailable] = useState<string | null>(null)
  const [categoryTotals, setCategoryTotals] = useState<Record<number, number> | null>(null)
  const [loading, setLoading] = useState(true)
  const [chartMode, setChartMode] = useState<'saldo' | 'fluxo'>('saldo')
  const [data, setData] = useState({
    accounts: [] as any[],
    transactions: [] as any[],
    categories: [] as any[],
    installments: [] as any[],
  })

  useEffect(() => {
    const fetchData = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        setLoading(false)
        return
      }

      try {
        // KPI vem do banco (app_cashflow_home, Fase 2 item 1.1): sem teto
        // de 100. A lista de 100 fica só como extrato exibido. Se a função
        // ainda não foi aplicada, degradação honesta com aviso na tela.
        // Esperar o bootstrap da sessão antes de ler a organização do JWT:
        // sem isso, no primeiro carregamento o token ainda não foi reemitido
        // e a tela concluía "organização ausente na sessão" mesmo logada.
        await awaitSessionReady()
        const environment = getAppEnv()
        const organizationId = getSessionOrganizationId() || activeOrganizationId
        const today = getTodayBR()
        const startOfMonth = today.substring(0, 8) + '01'
        // Escopo explícito nas duas bases: environment + organization.
        const scoped = (query: any) => {
          const byEnv = query.eq('environment', environment)
          return organizationId ? byEnv.eq('organization_id', organizationId) : byEnv
        }
        const [accountsRes, transactionsRes, categoriesRes, installmentsRes, homeRes, totalsRes] =
          await Promise.all([
            scoped(supabase.from('bank_accounts').select('*')).order('name'),
            scoped(
              supabase
                .from('financial_transactions')
                .select('*, bank_accounts!account_id(name), financial_categories(name)'),
            )
              .order('date', { ascending: false })
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })
              .limit(100),
            scoped(supabase.from('financial_categories').select('*')).order('name'),
            scoped(supabase.from('installments').select('*'))
              .in('status', ['Aberto', 'Aberta', 'Parcial', 'Atrasada', 'Atrasado', 'Prorrogada', 'Prorrogado', 'Estornado', 'Estornada'])
              .order('dueDate', { ascending: true }),
            organizationId
              ? supabase.rpc('app_cashflow_home', {
                  p_environment: environment,
                  p_organization_id: organizationId,
                  p_hoje: today,
                })
              : Promise.resolve({ data: null, error: new Error('organização ausente na sessão') }),
            organizationId
              ? supabase.rpc('app_cashflow_category_totals', {
                  p_environment: environment,
                  p_organization_id: organizationId,
                  p_start: startOfMonth,
                  p_end: today,
                })
              : Promise.resolve({ data: null, error: new Error('organização ausente na sessão') }),
          ])
        const parsedHome = homeRes.error ? null : parseCashflowHome(homeRes.data)
        setHome(parsedHome)
        setHomeUnavailable(parsedHome ? null : cashflowHomeErrorMessage(homeRes.error, homeRes.data))
        setCategoryTotals(totalsRes.error ? null : parseCategoryTotals(totalsRes.data))

        setData({
          accounts: accountsRes.data || [],
          transactions: transactionsRes.data || [],
          categories: categoriesRes.data || [],
          installments: installmentsRes.data || [],
        })
      } catch (error) {
        console.error('Error fetching cash flow data:', error)
      } finally {
        setLoading(false)
        setMounted(true)
      }
    }

    fetchData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!mounted) return null

  const todayDate = getTodayBR()
  const startOfMonth = todayDate.substring(0, 8) + '01'
  const in30Days = (() => {
    const d = new Date(todayDate + 'T12:00:00')
    d.setDate(d.getDate() + 30)
    return d.toISOString().slice(0, 10)
  })()
  const in7Days = (() => {
    const d = new Date(todayDate + 'T12:00:00')
    d.setDate(d.getDate() + 7)
    return d.toISOString().slice(0, 10)
  })()

  const totalBalance = home
    ? home.saldoTotal
    : data.accounts.reduce((acc, curr) => acc + Number(curr.current_balance || 0), 0)

  const monthlyIncome = home
    ? home.entradasMes
    : data.transactions
        .filter((t) => t.type === 'income' && t.date >= startOfMonth && t.date <= todayDate)
        .reduce((acc, curr) => acc + Number(curr.amount || 0), 0)

  const monthlyExpense = home
    ? home.saidasMes
    : data.transactions
        .filter((t) => t.type === 'expense' && t.date >= startOfMonth && t.date <= todayDate)
        .reduce((acc, curr) => acc + Number(curr.amount || 0), 0)

  const monthlyResult = monthlyIncome - monthlyExpense

  // Previstas: mesma regra única da RPC (status elegível, janela de 30
  // dias, saldo nunca negativo) quando o cálculo cai para o navegador.
  // Saldo só na folha ativa da árvore residual.
  const installmentBalances = forecastInstallmentBalances(data.installments)
  const forecastFallback = (type: string) =>
    data.installments
      .filter((i) => {
        const due = String(i.dueDate || '').slice(0, 10)
        return i.type === type && due >= todayDate && due <= in30Days
      })
      .reduce((acc, i) => acc + (installmentBalances.get(Number(i.id)) || 0), 0)

  const receitasPrevistas = home ? home.receitasPrevistas30d : forecastFallback('income')
  const despesasPrevistas = home ? home.saidasPrevistas30d : forecastFallback('expense')

  // Alertas reais das parcelas em aberto já consultadas.
  const openInstallments = data.installments
    .map((i) => ({ ...i, due: String(i.dueDate || '').slice(0, 10), balance: installmentBalances.get(Number(i.id)) || 0 }))
    .filter((i) => i.balance > 0 && i.due !== '')
  const overdue = openInstallments.filter((i) => i.due < todayDate)
  const dueSoon = openInstallments.filter((i) => i.due >= todayDate && i.due <= in7Days)
  const sumBalance = (rows: typeof openInstallments) => rows.reduce((acc, i) => acc + i.balance, 0)

  // Série de 30 dias: home.serie30d (serie_30d da RPC) ou, na degradação
  // honesta, as movimentações exibidas agrupadas por dia.
  const serie: CashflowDayPoint[] =
    home && home.serie30d.length > 0
      ? home.serie30d
      : [...Array(30)]
          .map((_, i) => {
            const d = new Date(todayDate + 'T12:00:00')
            d.setDate(d.getDate() - (29 - i))
            const date = d.toISOString().slice(0, 10)
            const day = data.transactions.filter((t) => t.date === date)
            return {
              date,
              entradas: day
                .filter((t) => t.type === 'income')
                .reduce((acc, t) => acc + Number(t.amount || 0), 0),
              saidas: day
                .filter((t) => t.type === 'expense')
                .reduce((acc, t) => acc + Number(t.amount || 0), 0),
            }
          })

  const chartData = cumulativeBalanceSeries(serie, totalBalance).map((point) => ({
    name: new Date(point.date + 'T12:00:00').toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
    }),
    Saldo: point.saldo,
    Entradas: point.entradas,
    Saídas: point.saidas,
  }))
  const serieHasMovement = serie.some((p) => p.entradas > 0 || p.saidas > 0)

  // Categorias do mês: totais do banco; sem a RPC, soma das movimentações
  // exibidas (avisado na tela, nunca número parcial silencioso).
  const categoryRows = data.categories
    .map((category) => {
      const fromDb = categoryTotals ? categoryTotals[Number(category.id)] : undefined
      const total =
        fromDb ??
        data.transactions
          .filter(
            (t) =>
              String(t.category_id) === String(category.id) &&
              t.date >= startOfMonth &&
              t.date <= todayDate,
          )
          .reduce((acc, t) => acc + Number(t.amount || 0), 0)
      return { ...category, total }
    })
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 6)
  const categoryMax = categoryRows[0]?.total || 0

  const latestTransactions = data.transactions.slice(0, 10)
  const isEmpty = !loading && data.accounts.length === 0 && data.transactions.length === 0

  const heroStats = [
    { label: 'Entradas do mês', value: monthlyIncome, sign: '+', icon: TrendingUp },
    { label: 'Saídas do mês', value: monthlyExpense, sign: '-', icon: TrendingDown },
    { label: 'A receber em 30 dias', value: receitasPrevistas, sign: '+', icon: ArrowUpRight },
    { label: 'A pagar em 30 dias', value: despesasPrevistas, sign: '-', icon: ArrowDownRight },
  ]

  const shortcuts = [
    {
      slug: 'cashflow.create',
      label: 'Lançar entrada',
      description: 'Recebimento avulso no caixa',
      icon: ArrowUpRight,
      iconClass: 'bg-emerald-50 text-emerald-600',
      href: '/fluxo-caixa/movimentacoes?novo=entrada',
    },
    {
      slug: 'cashflow.create',
      label: 'Lançar saída',
      description: 'Despesa ou pagamento avulso',
      icon: ArrowDownRight,
      iconClass: 'bg-rose-50 text-rose-600',
      href: '/fluxo-caixa/movimentacoes?novo=saida',
    },
    {
      slug: 'receivables.update',
      label: 'Receber parcela',
      description: 'Baixa em Contas a Receber',
      icon: HandCoins,
      iconClass: 'bg-[#edf5ff] text-blue-600',
      href: '/contas-a-receber',
    },
  ]

  const alerts = [
    {
      key: 'atrasadas',
      icon: AlertTriangle,
      title:
        overdue.length === 0
          ? 'Nenhuma parcela atrasada'
          : `${overdue.length} parcela${overdue.length > 1 ? 's' : ''} atrasada${overdue.length > 1 ? 's' : ''}`,
      description:
        overdue.length === 0
          ? 'Tudo em dia nas parcelas em aberto.'
          : `${formatCurrency(sumBalance(overdue), visible)} em aberto já vencido. Toque para ver em Contas a Receber.`,
      className:
        overdue.length === 0
          ? 'border-emerald-200 bg-emerald-50/60'
          : 'border-rose-200 bg-rose-50/70 hover:bg-rose-50',
      iconClass: overdue.length === 0 ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600',
      titleClass: overdue.length === 0 ? 'text-emerald-800' : 'text-rose-800',
    },
    {
      key: 'vencendo',
      icon: CalendarClock,
      title:
        dueSoon.length === 0
          ? 'Nada vencendo nos próximos 7 dias'
          : `${dueSoon.length} parcela${dueSoon.length > 1 ? 's' : ''} vencendo em 7 dias`,
      description:
        dueSoon.length === 0
          ? 'Nenhum vencimento próximo nas parcelas em aberto.'
          : `${formatCurrency(sumBalance(dueSoon), visible)} vencem até ${formatDate(in7Days)}. Toque para ver em Contas a Receber.`,
      className:
        dueSoon.length === 0
          ? 'border-[#e3e8f2] bg-[#f9fbfe]'
          : 'border-amber-200 bg-amber-50/70 hover:bg-amber-50',
      iconClass: dueSoon.length === 0 ? 'bg-[#edf5ff] text-blue-600' : 'bg-amber-100 text-amber-600',
      titleClass: dueSoon.length === 0 ? 'text-[#16263f]' : 'text-amber-800',
    },
  ]

  const axisTick = { fill: '#6f83a0', fontSize: 11, fontWeight: 600 } as const
  const axisMoney = (value: number) =>
    formatCurrencyWith(
      value,
      (n) => `R$ ${Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(0)}k` : n}`,
      visible,
    )
  const tooltipProps = {
    contentStyle: {
      borderRadius: '14px',
      border: '1px solid #e3e8f2',
      boxShadow: '0 16px 32px -16px rgba(20,35,70,.25)',
      padding: '12px 14px',
    },
    itemStyle: { fontWeight: 700, fontSize: '13px' },
    labelStyle: { marginBottom: '6px', color: '#6f83a0', fontWeight: 700, fontSize: '12px' },
    formatter: (value: any, name: any) => [formatCurrency(Number(value || 0), visible), name],
  }

  return (
    <DashboardLayout>
      <div className="space-y-3 pb-24 sm:space-y-5 sm:pb-0">
        <ModuleHeader
          icon={Wallet}
          title="Fluxo de Caixa"
          description="Saldo de hoje, entradas e saídas do mês e o que vence nos próximos dias."
        />

        {/* Abas pill do módulo */}
        <nav aria-label="Áreas do Fluxo de Caixa" className="ij-tabbar -mx-1 -mt-2 flex gap-2 px-1 pb-1 sm:mx-0 sm:-mt-4 sm:px-0">
          {TABS.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={tab.active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-[44px] lg:min-h-[40px] shrink-0 items-center rounded-full px-4 text-[13px] font-bold transition-colors',
                tab.active
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
                  : 'border border-[#e3e8f2] bg-white text-slate-600 hover:bg-[#f6faff] hover:text-blue-700',
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        {!isSupabaseConfigured && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-4 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-amber-800"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-amber-100">
              <AlertTriangle className="text-amber-600" size={20} />
            </div>
            <p className="text-sm font-medium">
              <strong>Configuração necessária:</strong> as tabelas financeiras ainda não foram
              detectadas no Supabase.
            </p>
          </motion.div>
        )}

        {homeUnavailable && <TruncationNotice message={homeUnavailable} />}
        {!home && data.transactions.length >= 100 && (
          <TruncationNotice message={partialKpiMessage(100)} />
        )}

        {/* Hero: saldo de hoje */}
        <section className="overflow-hidden rounded-[20px] bg-gradient-to-br from-blue-600 to-cyan-500 p-4 sm:rounded-3xl sm:p-6 text-white shadow-[0_18px_36px_-18px_rgba(37,99,235,.55)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/70">
                Saldo de hoje · {formatDate(todayDate)}
              </p>
              <p className="mt-1 break-words text-[22px] font-extrabold leading-tight tracking-tight sm:text-4xl">
                {loading ? 'Carregando…' : formatCurrency(totalBalance, visible)}
              </p>
              <p className="mt-1 text-[13px] font-medium text-white/85">
                Resultado do mês:{' '}
                <strong className="font-bold text-white">
                  {monthlyResult >= 0 ? '+' : '-'}
                  {formatCurrency(Math.abs(monthlyResult), visible)}
                </strong>{' '}
                (entradas menos saídas)
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleVisibility('cashflow_all')}
              className="inline-flex min-h-[44px] lg:min-h-[40px] items-center gap-2 rounded-full bg-white/15 px-4 text-[13px] font-bold text-white transition-colors hover:bg-white/25"
              aria-label={visible ? 'Ocultar valores' : 'Mostrar valores'}
            >
              {visible ? <Eye size={16} /> : <EyeOff size={16} />}
              {visible ? 'Ocultar valores' : 'Mostrar valores'}
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-5 sm:gap-3 lg:grid-cols-4">
            {heroStats.map((stat) => (
              <div key={stat.label} className="min-w-0 rounded-[14px] bg-white/12 p-3 ring-1 ring-white/20 sm:p-4">
                <div className="flex items-center gap-2">
                  <stat.icon size={15} className="shrink-0 text-white/80" />
                  <p className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-white/70">
                    {stat.label}
                  </p>
                </div>
                <p className="mt-1.5 break-words text-[15px] font-extrabold leading-snug tracking-tight min-[420px]:text-lg sm:text-xl">
                  {stat.sign}
                  {formatCurrency(stat.value, visible)}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Atalhos */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
          {shortcuts.map((shortcut) => (
            <BtnAcao
              key={shortcut.label}
              slug={shortcut.slug}
              type="button"
              onClick={() => router.push(shortcut.href)}
              className="flex min-h-[44px] lg:min-h-[40px] items-center gap-3 rounded-[18px] border border-[#e3e8f2] bg-white p-3 text-left shadow sm:p-4-[0_10px_30px_-18px_rgba(20,35,70,.18)] transition-colors hover:bg-[#f6faff] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-[10px]', shortcut.iconClass)}>
                <shortcut.icon size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-[#16263f]">{shortcut.label}</span>
                <span className="block truncate text-[11px] font-medium text-[#6f83a0]">
                  {shortcut.description}
                </span>
              </span>
              <ChevronRight size={17} className="shrink-0 text-slate-300" />
            </BtnAcao>
          ))}
        </div>

        {/* Alertas de parcelas */}
        <div className="grid grid-cols-1 gap-2 sm:gap-3 md:grid-cols-2">
          {alerts.map((alert) => (
            <Link
              key={alert.key}
              href="/contas-a-receber"
              className={cn(
                'flex min-h-[44px] lg:min-h-[40px] items-center gap-3 rounded-[18px] border p-4 transition-colors',
                alert.className,
              )}
            >
              <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-[10px]', alert.iconClass)}>
                <alert.icon size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-sm font-bold', alert.titleClass)}>{alert.title}</span>
                <span className="block text-[12px] font-medium leading-snug text-slate-600">
                  {alert.description}
                </span>
              </span>
              <ChevronRight size={17} className="shrink-0 text-slate-400" />
            </Link>
          ))}
        </div>

        {isEmpty ? (
          <section className={CARD}>
            <span className="absolute inset-x-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <EmptyState
              icon={Wallet}
              title="Nenhuma conta nem movimentação ainda"
              description="Cadastre a primeira conta do caixa e lance a primeira entrada ou saída para o saldo, o gráfico e as categorias aparecerem aqui."
              action={
                <>
                  <BtnAcao
                    slug="cashflow.create"
                    type="button"
                    onClick={() => router.push('/fluxo-caixa/contas')}
                    className="inline-flex min-h-[44px] lg:min-h-[40px] items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Plus size={16} /> Cadastrar conta
                  </BtnAcao>
                  <BtnAcao
                    slug="cashflow.create"
                    type="button"
                    onClick={() => router.push('/fluxo-caixa/movimentacoes?novo=entrada')}
                    className={cn(BTN_OUTLINE, 'min-h-[44px] lg:min-h-[40px]')}
                  >
                    <ArrowUpRight size={16} /> Lançar entrada
                  </BtnAcao>
                </>
              }
            />
          </section>
        ) : (
          <>
            {/* Gráfico de 30 dias */}
            <section className={cn(CARD, 'p-4 sm:p-6')}>
              <span className="absolute inset-x-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold tracking-tight text-[#16263f]">
                    Últimos 30 dias
                  </h2>
                  <p className="mt-0.5 text-[12px] font-medium text-[#6f83a0]">
                    {chartMode === 'saldo'
                      ? 'Saldo ao fim de cada dia, reconstruído a partir do saldo de hoje.'
                      : 'Entradas e saídas de cada dia.'}
                  </p>
                </div>
                <div
                  className="flex w-full shrink-0 gap-1 rounded-full border border-[#e3e8f2] bg-[#f9fbfe] p-1 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none"
                  role="group"
                  aria-label="Tipo de gráfico"
                >
                  {(
                    [
                      { key: 'saldo', label: 'Saldo acumulado' },
                      { key: 'fluxo', label: 'Entradas e saídas' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => setChartMode(option.key)}
                      aria-pressed={chartMode === option.key}
                      className={cn(
                        'min-h-[44px] lg:min-h-[40px] rounded-full px-3.5 text-[12px] font-bold transition-colors',
                        chartMode === option.key
                          ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
                          : 'text-slate-600 hover:bg-white hover:text-blue-700',
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="grid h-[260px] place-items-center text-sm font-medium text-[#6f83a0] sm:h-[320px]">
                  Carregando movimentações…
                </div>
              ) : !serieHasMovement ? (
                <EmptyState
                  icon={TrendingUp}
                  title="Sem movimentações nos últimos 30 dias"
                  description="Quando houver entradas ou saídas no período, o gráfico mostra a evolução do saldo dia a dia."
                  action={
                    <BtnAcao
                      slug="cashflow.create"
                      type="button"
                      onClick={() => router.push('/fluxo-caixa/movimentacoes?novo=entrada')}
                      className={cn(BTN_OUTLINE, 'min-h-[44px] lg:min-h-[40px]')}
                    >
                      <Plus size={16} /> Lançar movimentação
                    </BtnAcao>
                  }
                />
              ) : (
                <div className="h-[260px] min-h-[260px] w-full min-w-0 sm:h-[320px] sm:min-h-[320px]">
                  <ResponsiveContainer
                    width="100%"
                    height="100%"
                    minWidth={0}
                    minHeight={0}
                    initialDimension={{ width: 320, height: 260 }}
                  >
                    {chartMode === 'saldo' ? (
                      <AreaChart data={chartData} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="fluxoSaldo" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#2563eb" stopOpacity={0.28} />
                            <stop offset="100%" stopColor="#06b6d4" stopOpacity={0.04} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8eef5" />
                        <XAxis
                          dataKey="name"
                          axisLine={false}
                          tickLine={false}
                          tick={axisTick}
                          dy={10}
                          interval={4}
                        />
                        <YAxis
                          width={56}
                          axisLine={false}
                          tickLine={false}
                          tick={axisTick}
                          tickFormatter={axisMoney}
                          domain={['auto', 'auto']}
                        />
                        <Tooltip {...tooltipProps} />
                        <Area
                          type="monotone"
                          dataKey="Saldo"
                          stroke="#2563eb"
                          strokeWidth={2.5}
                          fill="url(#fluxoSaldo)"
                          dot={false}
                          activeDot={{ r: 4 }}
                        />
                      </AreaChart>
                    ) : (
                      <BarChart data={chartData} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8eef5" />
                        <XAxis
                          dataKey="name"
                          axisLine={false}
                          tickLine={false}
                          tick={axisTick}
                          dy={10}
                          interval={4}
                        />
                        <YAxis
                          width={56}
                          axisLine={false}
                          tickLine={false}
                          tick={axisTick}
                          tickFormatter={axisMoney}
                          domain={[0, 'auto']}
                        />
                        <Tooltip cursor={{ fill: '#f6faff' }} {...tooltipProps} />
                        <Bar dataKey="Entradas" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={12} />
                        <Bar dataKey="Saídas" fill="#f43f5e" radius={[6, 6, 0, 0]} maxBarSize={12} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              )}
              {chartMode === 'fluxo' && serieHasMovement && (
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="flex items-center gap-2 text-[11px] font-bold text-[#6f83a0]">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Entradas
                  </span>
                  <span className="flex items-center gap-2 text-[11px] font-bold text-[#6f83a0]">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Saídas
                  </span>
                </div>
              )}
            </section>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {/* Contas com saldo */}
              <section className={cn(CARD, 'p-4 sm:p-6')}>
                <span className="absolute inset-x-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-extrabold tracking-tight text-[#16263f]">Contas</h2>
                    <p className="mt-0.5 text-[12px] font-medium text-[#6f83a0]">
                      Saldo atual de cada conta. Toque para abrir Contas.
                    </p>
                  </div>
                  <Link
                    href="/fluxo-caixa/contas"
                    className="inline-flex min-h-[44px] lg:min-h-[40px] shrink-0 items-center gap-1 rounded-full border border-[#e3e8f2] bg-white px-3.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-[#f6faff] hover:text-blue-700"
                  >
                    Ver contas <ChevronRight size={15} />
                  </Link>
                </div>
                {data.accounts.length === 0 ? (
                  <EmptyState
                    icon={CreditCard}
                    title="Nenhuma conta cadastrada"
                    description="Cadastre as contas do caixa para acompanhar o saldo de cada uma aqui."
                    action={
                      <BtnAcao
                        slug="cashflow.create"
                        type="button"
                        onClick={() => router.push('/fluxo-caixa/contas')}
                        className={cn(BTN_OUTLINE, 'min-h-[44px] lg:min-h-[40px]')}
                      >
                        <Plus size={16} /> Cadastrar conta
                      </BtnAcao>
                    }
                  />
                ) : (
                  <ul className="divide-y divide-[#e8eef5]">
                    {data.accounts.map((account) => (
                      <li key={account.id}>
                        <Link
                          href="/fluxo-caixa/contas"
                          className="flex min-h-[44px] lg:min-h-[40px] items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-[#f6faff]"
                        >
                          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#edf5ff] text-blue-600">
                            <CreditCard size={18} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-[#16263f]">
                              {account.name}
                            </span>
                            {account.type ? (
                              <span className="block truncate text-[11px] font-medium capitalize text-[#6f83a0]">
                                {account.type}
                              </span>
                            ) : null}
                          </span>
                          <span
                            className={cn(
                              'shrink-0 text-sm font-extrabold tracking-tight',
                              Number(account.current_balance || 0) < 0
                                ? 'text-rose-600'
                                : 'text-[#16263f]',
                            )}
                          >
                            {formatCurrency(Number(account.current_balance || 0), visible)}
                          </span>
                          <ChevronRight size={16} className="shrink-0 text-slate-300" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Categorias do mês */}
              <section className={cn(CARD, 'p-4 sm:p-6')}>
                <span className="absolute inset-x-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-extrabold tracking-tight text-[#16263f]">
                      Categorias do mês
                    </h2>
                    <p className="mt-0.5 text-[12px] font-medium text-[#6f83a0]">
                      Maiores entradas e saídas por categoria neste mês.
                      {!categoryTotals && categoryRows.length > 0
                        ? ' Somando as movimentações exibidas.'
                        : ''}
                    </p>
                  </div>
                  <Link
                    href="/fluxo-caixa/categorias"
                    className="inline-flex min-h-[44px] lg:min-h-[40px] shrink-0 items-center gap-1 rounded-full border border-[#e3e8f2] bg-white px-3.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-[#f6faff] hover:text-blue-700"
                  >
                    Ver categorias <ChevronRight size={15} />
                  </Link>
                </div>
                {categoryRows.length === 0 ? (
                  <EmptyState
                    icon={PieChartIcon}
                    title="Sem categorias movimentadas neste mês"
                    description="As categorias com entradas ou saídas no mês aparecem aqui, da maior para a menor."
                    action={
                      <Link href="/fluxo-caixa/categorias" className={cn(BTN_OUTLINE, 'min-h-[44px] lg:min-h-[40px]')}>
                        <PieChartIcon size={16} /> Abrir Categorias
                      </Link>
                    }
                  />
                ) : (
                  <ul className="space-y-3.5">
                    {categoryRows.map((category) => (
                      <li key={category.id}>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 truncate text-sm font-bold text-[#16263f]">
                            {category.name}
                            <span
                              className={cn(
                                'ml-2 rounded-full px-2 py-0.5 align-middle text-[10px] font-bold',
                                category.type === 'income'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700',
                              )}
                            >
                              {category.type === 'income' ? 'Entrada' : 'Saída'}
                            </span>
                          </span>
                          <span className="shrink-0 break-words text-right text-sm font-extrabold tracking-tight text-[#16263f]">
                            {formatCurrency(category.total, visible)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#edf5ff]">
                          <div
                            className={cn(
                              'h-full rounded-full',
                              category.type === 'income'
                                ? 'bg-gradient-to-r from-blue-600 to-cyan-500'
                                : 'bg-rose-400',
                            )}
                            style={{
                              width: `${categoryMax > 0 ? Math.max(4, (category.total / categoryMax) * 100) : 0}%`,
                            }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Últimas movimentações */}
            <section className={CARD}>
              <span className="absolute inset-x-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 pb-3 sm:p-6 sm:pb-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#edf5ff] text-blue-600">
                    <History size={18} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base font-extrabold tracking-tight text-[#16263f]">
                      Últimas movimentações
                    </h2>
                    <p className="text-[12px] font-medium text-[#6f83a0]">
                      Entradas, saídas e transferências mais recentes.
                    </p>
                  </div>
                </div>
                <Link
                  href="/fluxo-caixa/movimentacoes"
                  className="inline-flex min-h-[44px] lg:min-h-[40px] shrink-0 items-center gap-1 rounded-full border border-[#e3e8f2] bg-white px-3.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-[#f6faff] hover:text-blue-700"
                >
                  Ver movimentações <ChevronRight size={15} />
                </Link>
              </div>

              {latestTransactions.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="Nenhuma movimentação registrada"
                  description="Lance a primeira entrada ou saída para ela aparecer aqui e alimentar o saldo e o gráfico."
                  action={
                    <>
                      <BtnAcao
                        slug="cashflow.create"
                        type="button"
                        onClick={() => router.push('/fluxo-caixa/movimentacoes?novo=entrada')}
                        className="inline-flex min-h-[44px] lg:min-h-[40px] items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ArrowUpRight size={16} /> Lançar entrada
                      </BtnAcao>
                      <BtnAcao
                        slug="cashflow.create"
                        type="button"
                        onClick={() => router.push('/fluxo-caixa/movimentacoes?novo=saida')}
                        className={cn(BTN_OUTLINE, 'min-h-[44px] lg:min-h-[40px]')}
                      >
                        <ArrowDownRight size={16} /> Lançar saída
                      </BtnAcao>
                    </>
                  }
                />
              ) : (
                <>
                  {/* Tabela (desktop/tablet largo) */}
                  <div className="syn-scroll hidden overflow-x-auto lg:block">
                    <table className="w-full min-w-[760px] table-fixed border-collapse text-left">
                      <thead>
                        <tr className="border-y border-[#e3e8f2] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb]">
                          <th className={cn(LABEL, 'w-[110px] px-6 py-3 text-[#6f83a0]')}>Data</th>
                          <th className={cn(LABEL, 'px-6 py-3 text-[#6f83a0]')}>Descrição</th>
                          <th className={cn(LABEL, 'w-[170px] px-6 py-3 text-[#6f83a0]')}>Categoria</th>
                          <th className={cn(LABEL, 'w-[170px] px-6 py-3 text-[#6f83a0]')}>Conta</th>
                          <th className={cn(LABEL, 'w-[160px] px-6 py-3 text-right text-[#6f83a0]')}>
                            Valor
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e8eef5]">
                        {latestTransactions.map((transaction) => (
                          <tr key={transaction.id} className="transition-colors hover:bg-[#f6faff]">
                            <td className="whitespace-nowrap px-6 py-3.5 text-[13px] font-semibold text-slate-600">
                              {formatDate(transaction.date)}
                            </td>
                            <td className="truncate px-6 py-3.5">
                              <span className="flex items-center gap-3">
                                <TransactionTypeIcon type={transaction.type} />
                                <span className="truncate text-sm font-bold text-[#16263f]">
                                  {transaction.description || 'Sem descrição'}
                                </span>
                              </span>
                            </td>
                            <td className="truncate px-6 py-3.5">
                              <span className="inline-flex max-w-full items-center truncate rounded-full bg-[#f6faff] px-2.5 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-[#e3e8f2]">
                                {transaction.financial_categories?.name || 'Sem categoria'}
                              </span>
                            </td>
                            <td className="truncate px-6 py-3.5 text-[13px] font-semibold text-slate-600">
                              {transaction.bank_accounts?.name || '—'}
                            </td>
                            <td
                              className={cn(
                                'whitespace-nowrap px-6 py-3.5 text-right text-sm font-extrabold tracking-tight',
                                amountColor(transaction),
                              )}
                            >
                              {amountLabel(transaction, visible)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Cartões (celular/tablet) */}
                  <ul className="divide-y divide-[#e8eef5] lg:hidden">
                    {latestTransactions.map((transaction) => (
                      <li key={transaction.id} className="flex items-center gap-3 px-4 py-3.5">
                        <TransactionTypeIcon type={transaction.type} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-[#16263f]">
                            {transaction.description || 'Sem descrição'}
                          </p>
                          <p className="truncate text-[11px] font-medium text-[#6f83a0]">
                            {formatDate(transaction.date)} ·{' '}
                            {transaction.financial_categories?.name || 'Sem categoria'}
                            {transaction.bank_accounts?.name
                              ? ` · ${transaction.bank_accounts.name}`
                              : ''}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 text-sm font-extrabold tracking-tight',
                            amountColor(transaction),
                          )}
                        >
                          {amountLabel(transaction, visible)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex justify-center border-t border-[#e8eef5] bg-[#f9fbfe] p-4">
                    <Link href="/fluxo-caixa/movimentacoes" className={cn(BTN_OUTLINE, 'min-h-[44px] lg:min-h-[40px]')}>
                      Ver histórico completo <ChevronRight size={15} />
                    </Link>
                  </div>
                </>
              )}
            </section>
          </>
        )}

        {/* Maior saída do mês: dado real da RPC, sem virar KPI solto */}
        {home && home.maiorSaidaMes > 0 && (
          <p className="px-1 text-[12px] font-medium text-[#6f83a0]">
            Maior saída do mês: {formatCurrency(home.maiorSaidaMes, visible)}.
          </p>
        )}
      </div>
    </DashboardLayout>
  )
}
