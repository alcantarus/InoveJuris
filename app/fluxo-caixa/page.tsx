'use client'

import React, { useState, useEffect, useRef } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { TruncationNotice } from '@/components/TruncationNotice'
import { partialKpiMessage } from '@/lib/truncation'
import { cashflowHomeErrorMessage, parseCashflowHome, type CashflowHome } from '@/lib/cashflow-home'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import { 
  Wallet, 
  TrendingUp, 
  TrendingDown, 
  ArrowUpRight, 
  ArrowDownRight,
  Plus,
  History,
  CreditCard,
  PieChart as PieChartIcon,
  AlertTriangle,
  ArrowRightLeft,
  Filter,
  Eye,
  EyeOff,
  ChevronRight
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
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts'
import { motion } from 'motion/react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatDate, cn, formatCurrency, formatCurrencyWith, getTodayBR } from '@/lib/utils'
import { BTN_ICON, BTN_OUTLINE, BTN_PRIMARY } from '@/lib/button-styles'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import Link from 'next/link'
import { AutoResizeText } from '@/components/ui/AutoResizeText'

const COLORS = ['#4f46e5', '#06b6d4', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981'];

/** Labeled row shared by all mobile record cards in this page. */
const CardField = ({ label, children }: { label: string, children: React.ReactNode }) => (
  <div className="min-w-0">
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="min-w-0 mt-1 break-words text-sm text-slate-900">{children}</div>
  </div>
)

const TransactionTypeIcon = ({ type }: { type: string }) => (
  <div className={cn(
    "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-sm",
    type === 'income' ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
  )}>
    {type === 'income' ? <ArrowUpRight size={18} /> : <ArrowDownRight size={18} />}
  </div>
)

const formatTransactionAmount = (transaction: any, isVisible: (key: string) => boolean) =>
  `${transaction.type === 'expense' ? '-' : '+'}${formatCurrency(transaction.amount, isVisible('cashflow_all'))}`

const getTransactionAmountColor = (transaction: any) =>
  transaction.type === 'income' ? 'text-emerald-600' : 'text-rose-600'

const StatCard = ({ stat, isVisible, toggleVisibility }: { stat: any, isVisible: (key: string) => boolean, toggleVisibility: (key: string) => void }) => {
  const textContainerRef = useRef<HTMLDivElement>(null);
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all duration-300 hover:shadow-lg sm:p-5"
    >
      {/* Blue → cyan accent bar shared by the SYNAPSE KPI cards */}
      <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />

      <div className="flex items-center justify-between">
        <div className={cn(
          "grid h-10 w-10 place-items-center rounded-[10px] text-white shadow-sm transition-transform duration-300 group-hover:scale-105",
          stat.color
        )}>
          <stat.icon size={20} />
        </div>
        <div className="flex flex-col items-end">
          {stat.trend === 'up' && (
            <div className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
              <ArrowUpRight size={12} />
              <span>Alta</span>
            </div>
          )}
          {stat.trend === 'down' && (
            <div className="flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600">
              <ArrowDownRight size={12} />
              <span>Baixa</span>
            </div>
          )}
        </div>
      </div>
      
      <div className="mt-4">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{stat.label}</p>
          <button 
            onClick={(e) => { e.preventDefault(); toggleVisibility('cashflow_all'); }} 
            className={BTN_ICON}
            title={isVisible('cashflow_all') ? "Ocultar valor" : "Mostrar valor"}
          >
            {isVisible('cashflow_all') ? <Eye size={12} /> : <EyeOff size={12} />}
          </button>
        </div>
        <div className="mt-1 overflow-hidden whitespace-nowrap" ref={textContainerRef}>
          <AutoResizeText 
            text={formatCurrency(stat.value, isVisible('cashflow_all'))}
            className="text-2xl font-extrabold tracking-tight text-slate-900"
            containerRef={textContainerRef}
          />
        </div>
      </div>
    </motion.div>
  );
};

export default function FluxoCaixaPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const [mounted, setMounted] = useState(false)
  const { user, activeOrganizationId, demoMode } = useAuth()
  const [home, setHome] = useState<CashflowHome | null>(null)
  const [homeUnavailable, setHomeUnavailable] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedAccountId, setSelectedAccountId] = useState<string | 'all'>('all')
  const [data, setData] = useState({
    accounts: [] as any[],
    transactions: [] as any[],
    categories: [] as any[],
    installments: [] as any[]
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
        const [accountsRes, transactionsRes, categoriesRes, installmentsRes, homeRes] = await Promise.all([
          supabase.from('bank_accounts').select('*'),
          supabase.from('financial_transactions').select('*, bank_accounts!account_id(name), financial_categories(name)').order('date', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100),
          supabase.from('financial_categories').select('*'),
          supabase.from('installments').select('*').in('status', ['Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado']),
          organizationId
            ? supabase.rpc('app_cashflow_home', { p_environment: environment, p_organization_id: organizationId, p_hoje: getTodayBR() })
            : Promise.resolve({ data: null, error: new Error('organização ausente na sessão') }),
        ])
        const parsedHome = homeRes.error ? null : parseCashflowHome(homeRes.data)
        setHome(parsedHome)
        setHomeUnavailable(parsedHome ? null : cashflowHomeErrorMessage(homeRes.error, homeRes.data))

        setData({
          accounts: accountsRes.data || [],
          transactions: transactionsRes.data || [],
          categories: categoriesRes.data || [],
          installments: installmentsRes.data || []
        })
      } catch (error) {
        console.error('Error fetching cash flow data:', error)
      } finally {
        setLoading(false)
        setMounted(true)
      }
    }

    fetchData()
  }, [])

  if (!mounted) return null

  const totalBalance = home ? home.saldoTotal : data.accounts.reduce((acc, curr) => acc + Number(curr.current_balance || 0), 0)
  
  const todayDate = getTodayBR()
  const startOfMonth = todayDate.substring(0, 8) + '01'
  
  const monthlyIncome = home ? home.entradasMes : data.transactions
    .filter(t => t.type === 'income' && t.date >= startOfMonth && t.date <= todayDate)
    .reduce((acc, curr) => acc + Number(curr.amount), 0)
    
  const monthlyExpense = home ? home.saidasMes : data.transactions
    .filter(t => t.type === 'expense' && t.date >= startOfMonth && t.date <= todayDate)
    .reduce((acc, curr) => acc + Number(curr.amount), 0)

  const receitasPrevistas = home ? home.receitasPrevistas30d : data.installments
    .filter(i => i.type === 'income')
    .reduce((acc, i) => acc + Math.max(0, Number(i.amount) - Number(i.amountPaid)), 0)

  const despesasPrevistas = home ? home.saidasPrevistas30d : data.installments
    .filter(i => i.type === 'expense')
    .reduce((acc, i) => acc + Math.max(0, Number(i.amount) - Number(i.amountPaid)), 0)

  const maiorSaida = home ? home.maiorSaidaMes : data.transactions
    .filter(t => t.type === 'expense' && t.date >= startOfMonth && t.date <= todayDate)
    .reduce((max, t) => Number(t.amount) > max ? Number(t.amount) : max, 0)

  // Chart Data: Daily Cash Flow (Last 30 days)
  const last30Days = [...Array(30)].map((_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - i)
    // Use toLocaleDateString with America/Sao_Paulo to get correct date for each of the last 30 days
    return d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  }).reverse()

  const dailyChartData = home && selectedAccountId === 'all'
    ? home.serie30d.map(point => ({
        name: new Date(point.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
        Entradas: point.entradas,
        Saídas: point.saidas,
      }))
    : last30Days.map(date => {
    const income = data.transactions
      .filter(t => t.type === 'income' && t.date === date && (selectedAccountId === 'all' || t.account_id === selectedAccountId))
      .reduce((acc, curr) => acc + Number(curr.amount), 0)
    const expense = data.transactions
      .filter(t => t.type === 'expense' && t.date === date && (selectedAccountId === 'all' || t.account_id === selectedAccountId))
      .reduce((acc, curr) => acc + Number(curr.amount), 0)
      return {
        name: new Date(date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
        Entradas: income,
        Saídas: expense
      }
    })

  const stats = [
    { label: 'Saldo Total', value: totalBalance, icon: Wallet, color: 'bg-blue-500', trend: 'neutral' },
    { label: 'Entradas (Mês)', value: monthlyIncome, icon: TrendingUp, color: 'bg-emerald-500', trend: 'up' },
    { label: 'Saídas (Mês)', value: monthlyExpense, icon: TrendingDown, color: 'bg-rose-500', trend: 'down' },
    { label: 'Receitas Previstas (30 dias)', value: receitasPrevistas, icon: ArrowUpRight, color: 'bg-sky-500', trend: 'up' },
    { label: 'Saídas Previstas (30 dias)', value: despesasPrevistas, icon: ArrowDownRight, color: 'bg-orange-500', trend: 'down' },
    { label: 'Maior Saída (Mês)', value: maiorSaida, icon: AlertTriangle, color: 'bg-rose-600', trend: 'neutral' },
    { label: 'Resultado Líquido', value: monthlyIncome - monthlyExpense, icon: ArrowRightLeft, color: 'bg-amber-500', trend: monthlyIncome - monthlyExpense >= 0 ? 'up' : 'down' },
  ]

  // Single source for both the desktop table and the mobile cards.
  const statementTransactions = data.transactions
    .filter(t => selectedAccountId === 'all' || t.account_id === selectedAccountId)
    .slice(0, 15)

  return (
    <DashboardLayout>
      <div className="space-y-6 sm:space-y-8">
        {/* Header Section */}
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader
              icon={Wallet}
              title="Fluxo de Caixa"
              description="Gestão inteligente de recursos, acompanhamento de receitas e controle rigoroso de despesas."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <Link 
              href="/fluxo-caixa/contas"
              className={BTN_OUTLINE}
            >
              <CreditCard size={16} className="text-slate-400" />
              Contas
            </Link>
            <Link 
              href="/fluxo-caixa/categorias"
              className={BTN_OUTLINE}
            >
              <History size={16} className="text-slate-400" />
              Categorias
            </Link>
            <Link 
              href="/fluxo-caixa/movimentacoes"
              className={BTN_PRIMARY}
            >
              <Plus size={18} />
              Nova Movimentação
            </Link>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <motion.div 
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-4 bg-amber-50 border border-amber-100 rounded-2xl flex items-center gap-4 text-amber-800 shadow-sm"
          >
            <div className="bg-amber-100 p-2 rounded-xl">
              <AlertTriangle className="text-amber-600" size={20} />
            </div>
            <p className="text-sm font-medium">
              <strong>Configuração Necessária:</strong> As tabelas financeiras ainda não foram detectadas no Supabase.
            </p>
          </motion.div>
        )}

        {homeUnavailable && (
          <TruncationNotice message={homeUnavailable} />
        )}
        {!home && data.transactions.length >= 100 && (
          <TruncationNotice message={partialKpiMessage(100)} />
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4 2xl:grid-cols-7">
          {stats.map((stat, index) => (
            <StatCard key={stat.label} stat={stat} isVisible={isVisible} toggleVisibility={toggleVisibility} />
          ))}
        </div>

        <div className="space-y-4 sm:space-y-8">
          {/* Daily Flow Chart */}
          <div className="relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-lg font-bold tracking-tight text-slate-900">Fluxo Diário</h3>
                <p className="text-sm font-medium text-slate-500">Análise de movimentações dos últimos 30 dias</p>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-emerald-500" />
                  <span className="text-xs font-bold text-slate-500">Entradas</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-rose-500" />
                  <span className="text-xs font-bold text-slate-500">Saídas</span>
                </div>
              </div>
            </div>
            
            <div className="h-[260px] min-h-[260px] w-full min-w-0 sm:h-[340px] sm:min-h-[340px] lg:h-[380px] lg:min-h-[380px]">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 260 }}>
                <BarChart data={dailyChartData} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f8fafc" />
                  <XAxis 
                    dataKey="name" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 600 }} 
                    dy={10}
                    interval={4}
                  />
                  <YAxis 
                    width={52}
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 600 }} 
                    tickFormatter={(value) => formatCurrencyWith(value, n => `R$ ${n >= 1000 ? (n/1000).toFixed(0) + 'k' : n}`)} 
                    domain={[0, 8000]}
                  />
                  <Tooltip 
                    cursor={{ fill: '#f1f5f9', radius: 8 }}
                    contentStyle={{ 
                      borderRadius: '20px', 
                      border: 'none', 
                      boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
                      padding: '16px'
                    }}
                    itemStyle={{ fontWeight: 'bold', fontSize: '13px' }}
                    labelStyle={{ marginBottom: '8px', color: '#64748b', fontWeight: 'bold' }}
                    formatter={(value: any) => [formatCurrency(value, isVisible('cashflow_all')), '']}
                  />
                  <Bar dataKey="Entradas" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={12} />
                  <Bar dataKey="Saídas" fill="#f43f5e" radius={[6, 6, 0, 0]} maxBarSize={12} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Accounts Summary (Compact) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold tracking-tight text-slate-900">Minhas Contas</h3>
                  <button 
                    onClick={(e) => { e.preventDefault(); toggleVisibility('cashflow_all'); }} 
                    className={BTN_ICON}
                    title={isVisible('cashflow_all') ? "Ocultar valor" : "Mostrar valor"}
                  >
                    {isVisible('cashflow_all') ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                </div>
                <p className="text-sm font-medium text-slate-500">Saldos atuais por instituição</p>
              </div>
              <Link href="/fluxo-caixa/contas" className={BTN_ICON}>
                <ChevronRight size={20} />
              </Link>
            </div>
            
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
              {data.accounts.length > 0 ? (
                data.accounts.map((account, idx) => (
                  <motion.button 
                    key={account.id} 
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: idx * 0.1 }}
                    onClick={() => setSelectedAccountId(selectedAccountId === account.id ? 'all' : account.id)}
                    className={cn(
                      "group relative overflow-hidden rounded-2xl border p-4 text-left transition-all duration-300 sm:p-5",
                      selectedAccountId === account.id 
                        ? "border-blue-600 bg-blue-600 text-white shadow-lg shadow-blue-200/60" 
                        : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-md"
                    )}
                  >
                    <div className="relative z-10 mb-4 flex items-center justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className={cn(
                          "grid h-9 w-9 shrink-0 place-items-center rounded-[10px] transition-colors",
                          selectedAccountId === account.id ? "bg-white/20 text-white" : "bg-blue-50 text-blue-600"
                        )}>
                          <CreditCard size={18} />
                        </div>
                        <span className={cn(
                          "truncate font-bold tracking-tight text-sm",
                          selectedAccountId === account.id ? "text-white" : "text-slate-900"
                        )}>{account.name}</span>
                      </div>
                    </div>
                    
                    <div className="relative z-10">
                      <p className={cn(
                        "text-[10px] font-bold uppercase tracking-[0.08em]",
                        selectedAccountId === account.id ? "text-white/70" : "text-slate-500"
                      )}>Saldo</p>
                      <p className={cn(
                        "break-words text-lg font-extrabold tracking-tight",
                        selectedAccountId === account.id ? "text-white" : "text-slate-900"
                      )}>
                        {formatCurrency(account.current_balance, isVisible('cashflow_all'))}
                      </p>
                    </div>
                  </motion.button>
                ))
              ) : (
                <div className="col-span-full text-center py-8 text-slate-300">
                  <p className="text-sm font-bold">Nenhuma conta encontrada</p>
                </div>
              )}
            </div>
          </div>
        </div>


        {/* Recent Transactions / Bank Statement */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-4 sm:p-6 md:flex-row md:items-center md:gap-6">
            <div>
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 place-items-center rounded-[10px] bg-blue-50 text-blue-600">
                  <History size={18} />
                </div>
                <h3 className="text-lg font-bold tracking-tight text-slate-900">
                  {selectedAccountId === 'all' ? 'Extrato Geral' : `Extrato: ${data.accounts.find(a => a.id === selectedAccountId)?.name}`}
                </h3>
                <button 
                  onClick={(e) => { e.preventDefault(); toggleVisibility('cashflow_all'); }} 
                  className={BTN_ICON}
                  title={isVisible('cashflow_all') ? "Ocultar valor" : "Mostrar valor"}
                >
                  {isVisible('cashflow_all') ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
              <p className="text-sm text-slate-400 font-medium mt-2">
                {selectedAccountId === 'all' 
                  ? 'Visão consolidada de todas as suas movimentações financeiras' 
                  : `Exibindo apenas movimentações da conta ${data.accounts.find(a => a.id === selectedAccountId)?.name}`}
              </p>
            </div>
            
            <div className="flex w-full items-center gap-4 md:w-auto">
              <div className="relative w-full md:w-auto">
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                  <Filter size={14} />
                </div>
                <select 
                  className="min-h-[44px] w-full cursor-pointer appearance-none rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-10 text-sm font-semibold text-slate-700 focus:ring-2 focus:ring-blue-500 md:w-auto"
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                >
                  <option value="all">Todas as Contas</option>
                  {data.accounts.map(account => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </div>
              <Link 
                href="/fluxo-caixa/movimentacoes" 
                className={BTN_OUTLINE}
              >
                Ver Tudo
                <ChevronRight size={16} />
              </Link>
            </div>
          </div>
          
          <div className="syn-scroll hidden overflow-x-auto lg:block">
            <table className="w-full text-left border-collapse table-fixed min-w-[800px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/50">
                  <th className="w-[100px] px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] whitespace-nowrap">Data</th>
                  <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] whitespace-nowrap">Descrição</th>
                  <th className="w-[150px] px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] whitespace-nowrap">Categoria</th>
                  {selectedAccountId === 'all' && <th className="w-[150px] px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] whitespace-nowrap">Conta</th>}
                  <th className="w-[150px] px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] text-right whitespace-nowrap">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {statementTransactions.map((transaction, idx) => (
                  <motion.tr 
                    key={transaction.id} 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.03 }}
                    className="group hover:bg-slate-50/50 transition-all duration-200"
                  >
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="text-sm font-bold text-slate-900">{formatDate(transaction.date).split('/')[0]}</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">{formatDate(transaction.date).split('/').slice(1).join('/')}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 truncate">
                      <div className="flex items-center gap-3">
                        <TransactionTypeIcon type={transaction.type} />
                        <span className="truncate text-sm font-bold text-slate-900 transition-colors group-hover:text-blue-600">{transaction.description}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 truncate">
                      <span className="inline-flex items-center px-3 py-1 bg-slate-100 text-slate-600 rounded-full text-[10px] font-black uppercase tracking-wider truncate">
                        {transaction.financial_categories?.name || 'Sem categoria'}
                      </span>
                    </td>
                    {selectedAccountId === 'all' && (
                      <td className="px-6 py-4 truncate">
                        <div className="flex items-center gap-2">
                          <div className="w-2 h-2 rounded-full bg-slate-300" />
                          <span className="text-xs font-bold text-slate-500 truncate">{transaction.bank_accounts?.name}</span>
                        </div>
                      </td>
                    )}
                    <td className={cn(
                      "px-6 py-4 text-right text-base font-black tracking-tight whitespace-nowrap",
                      getTransactionAmountColor(transaction)
                    )}>
                      {formatTransactionAmount(transaction, isVisible)}
                    </td>
                  </motion.tr>
                ))}
                {statementTransactions.length === 0 && (
                  <tr>
                    <td colSpan={selectedAccountId === 'all' ? 5 : 4} className="px-8 py-20 text-center">
                      <div className="flex flex-col items-center justify-center text-slate-300">
                        <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                          <History size={40} />
                        </div>
                        <p className="text-base font-bold">Nenhuma movimentação registrada</p>
                        <p className="text-sm font-medium mt-1">Comece adicionando uma nova entrada ou saída.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="divide-y divide-slate-100 lg:hidden">
            {statementTransactions.map((transaction) => (
              <div key={transaction.id} className="p-4 space-y-3">
                <CardField label="Descrição">
                  <div className="flex items-center gap-3">
                    <TransactionTypeIcon type={transaction.type} />
                    <span className="font-semibold">{transaction.description}</span>
                  </div>
                </CardField>
                <CardField label="Data">{formatDate(transaction.date)}</CardField>
                <CardField label="Categoria">
                  <span className="inline-flex items-center px-3 py-1 bg-slate-100 text-slate-600 rounded-full text-[10px] font-black uppercase tracking-wider">
                    {transaction.financial_categories?.name || 'Sem categoria'}
                  </span>
                </CardField>
                {selectedAccountId === 'all' && (
                  <CardField label="Conta">
                    <span className="text-slate-600">{transaction.bank_accounts?.name}</span>
                  </CardField>
                )}
                <CardField label="Valor">
                  <span className={cn("text-base font-black tracking-tight", getTransactionAmountColor(transaction))}>
                    {formatTransactionAmount(transaction, isVisible)}
                  </span>
                </CardField>
              </div>
            ))}
            {statementTransactions.length === 0 && (
              <div className="p-12 text-center text-slate-400">
                <p className="text-sm font-bold">Nenhuma movimentação registrada</p>
                <p className="text-sm font-medium mt-1">Comece adicionando uma nova entrada ou saída.</p>
              </div>
            )}
          </div>
          
          <div className="flex items-center justify-center border-t border-slate-100 bg-slate-50/50 p-4 sm:p-6">
            <Link 
              href="/fluxo-caixa/movimentacoes" 
              className={BTN_OUTLINE}
            >
              Ver Histórico Completo de Transações
              <ChevronRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    </DashboardLayout>
  )
}