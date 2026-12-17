'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import DashboardLayout from '../../dashboard-layout'
import {
  Plus,
  Search,
  TrendingUp,
  TrendingDown,
  ArrowRightLeft,
  CreditCard,
  Tag,
  Trash2,
  FileText,
  Download,
  AlertTriangle,
  Eye,
  EyeOff,
  PieChart as PieChartIcon,
  RefreshCw,
  Pencil,
  Check,
  X,
  LayoutGrid,
  Receipt,
  Undo2,
  CheckCircle2,
  CalendarClock
} from 'lucide-react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts'
import { Modal } from '@/components/Modal'
import { NewTransactionModal, type NewTransactionData } from '@/components/cashflow/NewTransactionModal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import { checkFinancialDelete } from '@/lib/financial-delete'
import { pageRange, PAGE_SIZE, clampPage } from '@/lib/pagination'
import { PaginationBar } from '@/components/PaginationBar'
import { rpcScoped } from '@/lib/rpc-scope'
import { useAuth } from '@/lib/auth'
import { formatDate, formatCurrency, getTodayBR } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { BtnAcao } from '@/components/BtnAcao'
import { BTN_DANGER, BTN_ICON, BTN_ICON_DANGER, BTN_OUTLINE, BTN_PRIMARY_FOOTER, BTN_SECONDARY } from '@/lib/button-styles'
import { toCsv } from '@/lib/cashflow-home'

interface Transaction {
  id: number
  date: string
  amount: number
  type: 'income' | 'expense' | 'transfer'
  account_id: number
  category_id?: number | null
  description: string
  destination_account_id?: number | null
  created_by?: string | number | null
  environment?: string | null
  organization_id?: string | null
  bank_accounts?: { name: string }
  financial_categories?: { name: string }
}

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ')
}

/** Soma dias a uma data ISO (yyyy-mm-dd) sem depender do fuso do navegador. */
function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function monthBounds(iso: string): { start: string; end: string } {
  const [y, m] = iso.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const mm = String(m).padStart(2, '0')
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` }
}

const TYPE_LABEL: Record<Transaction['type'], string> = {
  income: 'Entrada',
  expense: 'Saída',
  transfer: 'Transferência'
}

const isScheduledTx = (tx: Transaction, today: string) => String(tx.date).slice(0, 10) > today

const TransactionTypeIcon = ({ type }: { type: string }) => (
  <>
    {type === 'income' && <TrendingUp size={14} className="text-emerald-500 shrink-0" />}
    {type === 'expense' && <TrendingDown size={14} className="text-rose-500 shrink-0" />}
    {type === 'transfer' && <ArrowRightLeft size={14} className="text-blue-500 shrink-0" />}
  </>
)

const getTransactionCategoryName = (transaction: Transaction) =>
  transaction.financial_categories?.name || (transaction.type === 'transfer' ? 'Transferência' : 'Sem categoria')

const formatTransactionAmount = (transaction: Transaction, isVisible: (key: string) => boolean) =>
  `${transaction.type === 'expense' ? '-' : transaction.type === 'income' ? '+' : ''}${formatCurrency(transaction.amount, isVisible('cashflow_all'))}`

const getTransactionAmountColor = (transaction: Transaction) =>
  transaction.type === 'income' ? 'text-emerald-600' :
  transaction.type === 'expense' ? 'text-rose-600' : 'text-blue-600'

const SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

const CARD =
  'rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_-18px_rgba(20,35,70,.18)]'

const FormSection = ({
  title,
  icon,
  children,
}: {
  title: string
  icon: React.ReactNode
  children: React.ReactNode
}) => (
  <section className="rounded-[18px] border border-[#e3e8f2] bg-white p-4">
    <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
      <span className={SECTION_ICON}>{icon}</span>
      <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
    </div>
    <div className="space-y-4">{children}</div>
  </section>
)

/** Abas pill do módulo Fluxo de Caixa (ativa em gradiente azul→ciano). */
const ModuleTabs = () => {
  const tabs = [
    { href: '/fluxo-caixa', label: 'Visão geral', icon: LayoutGrid, active: false },
    { href: '/fluxo-caixa/movimentacoes', label: 'Movimentações', icon: ArrowRightLeft, active: true },
    { href: '/fluxo-caixa/contas', label: 'Contas', icon: CreditCard, active: false },
    { href: '/fluxo-caixa/categorias', label: 'Categorias', icon: Tag, active: false },
    { href: '/contas-a-receber', label: 'Contas a Receber', icon: Receipt, active: false },
  ]
  return (
    <nav aria-label="Fluxo de Caixa" className="ij-tabbar -mx-1 flex gap-2 px-1 pb-1">
      {tabs.map(tab => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.active ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-[44px] lg:min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold transition-colors',
            tab.active
              ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
              : 'border border-[#e3e8f2] bg-white text-slate-600 hover:bg-[#f6faff] hover:text-blue-700'
          )}
        >
          <tab.icon size={15} />
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}

/**
 * Ações de uma movimentação, compartilhadas entre tabela e cartões.
 * Conferir é marcação local da sessão (não há coluna de conciliação no
 * banco): o botão diz isso no título e a legenda da lista reforça.
 */
const TransactionActions = ({
  transaction, checked, busy, onToggleChecked, onEdit, onReclassify, onDelete, className = '', touchOptimized = false
}: {
  transaction: Transaction
  checked: boolean
  busy: boolean
  onToggleChecked: (t: Transaction) => void
  onEdit: (t: Transaction) => void
  onReclassify: (t: Transaction) => void
  onDelete: (t: Transaction) => void
  className?: string
  touchOptimized?: boolean
}) => {
  if (touchOptimized) {
    const tile = 'flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40'
    return (
      <div className={cn('grid grid-cols-2 gap-2 min-[480px]:grid-cols-4', className)}>
        <BtnAcao slug="cashflow.update" type="button" disabled={busy} onClick={() => onEdit(transaction)} className={cn(tile, 'bg-slate-50 text-slate-600 hover:bg-[#f6faff] hover:text-blue-700')} title="Editar descrição" aria-label="Editar descrição">
          <Pencil size={15} /> <span className="truncate">Editar</span>
        </BtnAcao>
        <BtnAcao slug="cashflow.update" type="button" disabled={busy} onClick={() => onReclassify(transaction)} className={cn(tile, 'bg-slate-50 text-slate-600 hover:bg-[#f6faff] hover:text-blue-700')} title="Reclassificar conta/categoria" aria-label="Reclassificar conta/categoria">
          <RefreshCw size={15} /> <span className="truncate">Reclass.</span>
        </BtnAcao>
        <button
          type="button"
          aria-pressed={checked}
          onClick={() => onToggleChecked(transaction)}
          className={cn(tile, checked ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-50 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700')}
          title="Conferir nesta sessão (marcação local, não salva no banco)"
          aria-label="Conferir nesta sessão (marcação local, não salva no banco)"
        >
          <CheckCircle2 size={15} /> <span className="truncate">{checked ? 'Conferida' : 'Conferir'}</span>
        </button>
        <BtnAcao slug="cashflow.delete" type="button" disabled={busy} onClick={() => onDelete(transaction)} className={cn(tile, 'bg-slate-50 text-slate-600 hover:bg-rose-50 hover:text-rose-600')} title="Excluir movimentação" aria-label="Excluir movimentação">
          <Trash2 size={15} /> <span className="truncate">Excluir</span>
        </BtnAcao>
      </div>
    )
  }

  const touchSize = 'min-h-[44px] lg:min-h-[40px] min-w-[44px] lg:min-w-[40px]'
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <button
        type="button"
        aria-pressed={checked}
        onClick={() => onToggleChecked(transaction)}
        className={cn(
          'grid place-items-center rounded-lg p-2 transition-colors',
          touchSize,
          checked ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-50 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 md:bg-transparent'
        )}
        title={checked ? 'Conferida nesta sessão (marcação local). Toque para desmarcar.' : 'Conferir nesta sessão (marcação local, não salva no banco)'}
        aria-label="Conferir nesta sessão (marcação local, não salva no banco)"
      >
        <CheckCircle2 size={16} />
      </button>
      <BtnAcao slug="cashflow.update" type="button" disabled={busy} onClick={() => onEdit(transaction)} className={cn(BTN_ICON, touchSize, 'grid place-items-center')} title="Editar descrição" aria-label="Editar descrição">
        <Pencil size={16} />
      </BtnAcao>
      <BtnAcao slug="cashflow.update" type="button" disabled={busy} onClick={() => onReclassify(transaction)} className={cn(BTN_ICON, touchSize, 'grid place-items-center')} title="Reclassificar conta/categoria" aria-label="Reclassificar conta/categoria">
        <RefreshCw size={16} />
      </BtnAcao>
      <BtnAcao slug="cashflow.delete" type="button" disabled={busy} onClick={() => onDelete(transaction)} className={cn(BTN_ICON_DANGER, touchSize, 'grid place-items-center')} title="Excluir movimentação" aria-label="Excluir movimentação">
        <Trash2 size={16} />
      </BtnAcao>
    </div>
  )
}

const CategoryDistributionChart = React.memo(function CategoryDistributionChart({
  title,
  data,
  color,
  iconColor,
  visible,
}: {
  title: string
  data: any[]
  color: string
  iconColor: string
  visible: boolean
}) {
  return (
    <div className={cn(CARD, 'overflow-hidden p-4 sm:p-6')}>
      <h3 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900">
        <span className={cn('grid h-8 w-8 place-items-center rounded-[10px] bg-slate-50', iconColor)}>
          <PieChartIcon size={18} />
        </span>
        {title}
      </h3>
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">Sem valores neste período para distribuir.</p>
      ) : (
        <>
          <div className="mb-4 h-52 min-h-52 w-full min-w-0 sm:h-64 sm:min-h-64">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 208 }}>
              <BarChart data={data} layout="vertical" margin={{ top: 5, right: 8, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" tickFormatter={(value) => visible ? value : '•••'} />
                <YAxis dataKey="category_name" type="category" width={84} tick={{ fontSize: 10 }} />
                <Tooltip formatter={(value: any) => formatCurrency(Number(value || 0), visible)} />
                <Bar dataKey="total_amount" fill={color} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="max-h-40 overflow-y-auto pr-3 [scrollbar-gutter:stable]">
            <table className="w-full text-xs table-fixed">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="text-left py-1 pr-2">Categoria</th>
                  <th className="text-right py-1 pl-2 w-[128px] sm:w-[130px]">Valor</th>
                </tr>
              </thead>
              <tbody>
                {data.map((item: any, index: number) => (
                  <tr key={index} className="border-b border-slate-100 last:border-0">
                    <td className="py-1.5 pr-2 truncate" title={item.category_name}>{item.category_name}</td>
                    <td className="break-words text-right py-1.5 pl-2 text-[11px] tabular-nums sm:text-xs">{formatCurrency(Number(item.total_amount), visible)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
})

/** Colunas que sabemos recriar com segurança ao desfazer uma exclusão. */
const RECREATABLE_KEYS = new Set([
  'id', 'date', 'amount', 'type', 'account_id', 'category_id', 'description',
  'destination_account_id', 'created_by', 'environment', 'organization_id',
  'created_at', 'updated_at', 'bank_accounts', 'financial_categories'
])

/**
 * Desfazer só é seguro quando a linha não carrega dado além do que sabemos
 * recriar. Campo extra preenchido (vínculo, marcação etc.) = exclusão pede
 * confirmação honesta de que não haverá desfazer.
 */
function hasUnrecreatableData(tx: Transaction): boolean {
  return Object.entries(tx as unknown as Record<string, unknown>).some(
    ([key, value]) => !RECREATABLE_KEYS.has(key) && value !== null && value !== undefined && value !== ''
  )
}

type DeletedSnapshot = {
  description: string
  payload: Record<string, unknown>
}

export default function MovimentacoesPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [transactionsTotal, setTransactionsTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [accounts, setAccounts] = useState<any[]>([])
  const [categories, setCategories] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [modalInitialType, setModalInitialType] = useState<NewTransactionData['type'] | undefined>(undefined)
  const [submitting, setSubmitting] = useState(false)
  const [confirmModalOpen, setConfirmModalOpen] = useState(false)
  const [pendingTransaction, setPendingTransaction] = useState<any>(null)
  const [pendingSubmitData, setPendingSubmitData] = useState<NewTransactionData | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [accountFilter, setAccountFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [totalIncome, setTotalIncome] = useState(0)
  const [totalExpense, setTotalExpense] = useState(0)
  const [chartDataExpense, setChartDataExpense] = useState<any[]>([])
  const [chartDataIncome, setChartDataIncome] = useState<any[]>([])
  const [isReclassifyModalOpen, setIsReclassifyModalOpen] = useState(false)
  const [reclassifyingTx, setReclassifyingTx] = useState<Transaction | null>(null)
  const [reclassifyAccountId, setReclassifyAccountId] = useState('')
  const [reclassifyCategoryId, setReclassifyCategoryId] = useState('')
  const [savingReclassify, setSavingReclassify] = useState(false)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [editingTx, setEditingTx] = useState<Transaction | null>(null)
  const [editDescription, setEditDescription] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [deletedSnapshot, setDeletedSnapshot] = useState<DeletedSnapshot | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [undoing, setUndoing] = useState(false)
  // Conferência local da sessão: sem coluna de conciliação no banco, a
  // marcação vive só neste navegador/sessão e é rotulada assim na tela.
  const [checkedIds, setCheckedIds] = useState<number[]>([])
  const checkedSet = useMemo(() => new Set(checkedIds), [checkedIds])
  const today = getTodayBR()
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showNotice = (text: string) => {
    setNotice(text)
    if (noticeTimer.current) clearTimeout(noticeTimer.current)
    noticeTimer.current = setTimeout(() => setNotice(null), 8000)
  }

  const checkedStorageKey = () =>
    `inovejuris:movimentacoes:conferidas:${getAppEnv()}:${getSessionOrganizationId() || 'sem-organizacao'}`

  useEffect(() => {
    // Filtros iniciais e abertura direta do lançamento (?novo=entrada|saida).
    const params = new URLSearchParams(window.location.search)
    const catId = params.get('categoryId')
    const start = params.get('startDate')
    const end = params.get('endDate')
    const accId = params.get('accountId')
    const novo = params.get('novo')

    if (catId) setCategoryFilter(catId)
    if (start) setStartDate(start)
    if (end) setEndDate(end)
    if (accId) setAccountFilter(accId)
    if (novo === 'entrada' || novo === 'saida') {
      setModalInitialType(novo === 'entrada' ? 'income' : 'expense')
      setIsModalOpen(true)
      params.delete('novo')
      const rest = params.toString()
      window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''))
    }

    // Espera a sessão para a chave local sair com a organização certa.
    awaitSessionReady().then(() => {
      try {
        const raw = window.sessionStorage.getItem(checkedStorageKey())
        const parsed = raw ? JSON.parse(raw) : []
        if (Array.isArray(parsed)) setCheckedIds(parsed.filter((v: any) => Number.isFinite(Number(v))).map(Number))
      } catch {
        // Marcação local ilegível: começa vazia, sem quebrar a tela.
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 350)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // O desfazer fica disponível por 15 segundos após a exclusão.
  useEffect(() => {
    if (!deletedSnapshot || undoing) return
    const timer = setTimeout(() => setDeletedSnapshot(null), 15000)
    return () => clearTimeout(timer)
  }, [deletedSnapshot, undoing])

  useEffect(() => {
    const fetchData = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        setLoading(false)
        return
      }

      // Paginação real (Fase 2 Lote 5): filtros e total no servidor,
      // página estável por data+id. KPI continua vindo do resumo agregado.
      // Escopo environment+organization explícito, além do guard da sessão.
      await awaitSessionReady()
      const environment = getAppEnv()
      const organizationId = getSessionOrganizationId()
      const { from, to } = pageRange(page, PAGE_SIZE)
      let query = supabase
        .from('financial_transactions')
        .select('*, bank_accounts!account_id(name), financial_categories(name)', { count: 'exact' })
        .eq('environment', environment)
        .order('date', { ascending: false })
        .order('id', { ascending: false })
      if (organizationId) query = query.eq('organization_id', organizationId)
      if (startDate) query = query.gte('date', startDate)
      if (endDate) query = query.lte('date', endDate)
      if (accountFilter !== 'all') query = query.eq('account_id', accountFilter)
      if (categoryFilter !== 'all') query = query.eq('category_id', categoryFilter)
      if (typeFilter !== 'all') query = query.eq('type', typeFilter)
      if (debouncedSearch) query = query.ilike('description', `%${debouncedSearch}%`)
      query = query.range(from, to)

      let accountsQuery = supabase.from('bank_accounts').select('*').eq('environment', environment).order('name')
      if (organizationId) accountsQuery = accountsQuery.eq('organization_id', organizationId)
      let categoriesQuery = supabase.from('financial_categories').select('*').eq('environment', environment).order('name')
      if (organizationId) categoriesQuery = categoriesQuery.eq('organization_id', organizationId)

      const [transRes, accRes, catRes, summaryRes, incomeRes, expenseRes] = await Promise.all([
        query,
        accountsQuery,
        categoriesQuery,
        rpcScoped(supabase, 'get_financial_summary', {
          p_start_date: startDate || '1900-01-01',
          p_end_date: endDate || '2100-01-01',
          p_account_id: accountFilter === 'all' ? null : accountFilter,
          p_category_id: categoryFilter === 'all' ? null : categoryFilter,
          p_environment: environment
        }, { p_organization_id: organizationId }),
        rpcScoped(supabase, 'get_financial_chart_data', {
          p_start_date: startDate || '1900-01-01',
          p_end_date: endDate || '2100-01-01',
          p_type: 'income',
          p_environment: environment
        }, { p_organization_id: organizationId }),
        rpcScoped(supabase, 'get_financial_chart_data', {
          p_start_date: startDate || '1900-01-01',
          p_end_date: endDate || '2100-01-01',
          p_type: 'expense',
          p_environment: environment
        }, { p_organization_id: organizationId })
      ])

      if (transRes.error) {
        // Sem fingir lista vazia: mantém o que estava na tela e avisa.
        console.error('Erro ao buscar movimentações:', transRes.error.message || transRes.error)
        setLoadError(`Não foi possível carregar as movimentações: ${transRes.error.message || 'tente novamente.'}`)
      } else {
        const rows = (transRes.data || []) as Transaction[]
        const total = transRes.count ?? rows.length
        // Página que ficou vazia após excluir o último item: volta à última válida.
        if (rows.length === 0 && total > 0 && page > 1) {
          setLoading(true)
          setPage(clampPage(page, total))
        }
        setTransactions(rows)
        setTransactionsTotal(total)
        setLoadError(null)
      }
      if (!accRes.error) setAccounts(accRes.data || [])
      if (!catRes.error) setCategories(catRes.data || [])

      const rpcError = summaryRes.error || incomeRes.error || expenseRes.error
      if (rpcError) {
        // Sem fingir zero: o resumo/gráfico não carregou.
        console.error('Erro ao buscar resumo financeiro:', rpcError.message || rpcError)
        setLoadError(prev => prev || `O resumo financeiro não carregou: ${rpcError.message || 'tente novamente.'} Os totais do topo podem estar desatualizados.`)
      } else {
        const summaryData = summaryRes.data || []
        setTotalIncome(Number(summaryData.find((s: any) => s.transaction_type === 'income')?.total_amount || 0))
        setTotalExpense(Number(summaryData.find((s: any) => s.transaction_type === 'expense')?.total_amount || 0))
        setChartDataIncome(incomeRes.data || [])
        setChartDataExpense(expenseRes.data || [])
      }

      setLoading(false)
      setMounted(true)
    }

    fetchData()
  }, [startDate, endDate, accountFilter, categoryFilter, typeFilter, debouncedSearch, page, refreshKey])

  const processChartData = (chartData: any[]) => {
    if (!chartData || chartData.length === 0) return []
    const total = chartData.reduce((sum: number, item: any) => sum + Number(item.total_amount), 0)
    const threshold = total * 0.03
    const mainItems = chartData.filter((item: any) => Number(item.total_amount) >= threshold)
    const othersTotal = chartData
      .filter((item: any) => Number(item.total_amount) < threshold)
      .reduce((sum: number, item: any) => sum + Number(item.total_amount), 0)
    const result = [...mainItems]
    if (othersTotal > 0) result.push({ category_name: 'Outros', total_amount: othersTotal })
    return result.sort((a: any, b: any) => Number(b.total_amount) - Number(a.total_amount))
  }

  const processedExpenseData = useMemo(() => processChartData(chartDataExpense), [chartDataExpense])
  const processedIncomeData = useMemo(() => processChartData(chartDataIncome), [chartDataIncome])

  if (!mounted) return null

  // Filtros já aplicados no servidor; a página exibida é a lista.
  const filteredTransactions = transactions
  const chartValuesVisible = isVisible('cashflow_all')
  const valuesVisible = chartValuesVisible

  /** Escopo da escrita: sem organização ativa, nada é gravado. */
  const writeScope = (action: string) => {
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      alert(`Não foi possível ${action}: organização ativa não identificada na sessão. Nada foi alterado.`)
      return null
    }
    return { environment: getAppEnv(), organizationId }
  }

  const openNewTransaction = (type: NewTransactionData['type']) => {
    setModalInitialType(type)
    setIsModalOpen(true)
  }

  const applyQuickFilter = (quick: 'todos' | 'hoje' | 'mes' | 'entradas' | 'saidas' | 'agendadas') => {
    setPage(1)
    if (quick === 'todos') { setStartDate(''); setEndDate(''); setTypeFilter('all') }
    if (quick === 'hoje') { setStartDate(today); setEndDate(today); setTypeFilter('all') }
    if (quick === 'mes') { const b = monthBounds(today); setStartDate(b.start); setEndDate(b.end); setTypeFilter('all') }
    if (quick === 'entradas') { setStartDate(''); setEndDate(''); setTypeFilter('income') }
    if (quick === 'saidas') { setStartDate(''); setEndDate(''); setTypeFilter('expense') }
    // "Atrasadas" não se aplica a movimentação já lançada (sem status de
    // vencimento); o equivalente útil aqui é o que está agendado à frente.
    // Parcela atrasada se resolve em Contas a Receber (atalho na tela).
    if (quick === 'agendadas') { setStartDate(addDaysISO(today, 1)); setEndDate(''); setTypeFilter('all') }
  }

  const month = monthBounds(today)
  const activeQuick =
    !startDate && !endDate && typeFilter === 'all' ? 'todos' :
    startDate === today && endDate === today && typeFilter === 'all' ? 'hoje' :
    startDate === month.start && endDate === month.end && typeFilter === 'all' ? 'mes' :
    !startDate && !endDate && typeFilter === 'income' ? 'entradas' :
    !startDate && !endDate && typeFilter === 'expense' ? 'saidas' :
    startDate === addDaysISO(today, 1) && !endDate && typeFilter === 'all' ? 'agendadas' : null

  const clearFilters = () => {
    setSearchTerm('')
    setDebouncedSearch('')
    setTypeFilter('all')
    setAccountFilter('all')
    setCategoryFilter('all')
    setStartDate('')
    setEndDate('')
    setPage(1)
  }

  const toggleChecked = (tx: Transaction) => {
    setCheckedIds(prev => {
      const next = prev.includes(tx.id) ? prev.filter(id => id !== tx.id) : [...prev, tx.id]
      try {
        window.sessionStorage.setItem(checkedStorageKey(), JSON.stringify(next))
      } catch {
        // Sem storage, a marcação vale só enquanto a tela estiver aberta.
      }
      return next
    })
  }

  const handleExportCsv = () => {
    if (filteredTransactions.length === 0) return
    if (!valuesVisible && !window.confirm('Os valores estão ocultos na tela. Exportar mesmo assim, com os valores reais na planilha?')) return
    const csv = toCsv(
      ['Data', 'Descrição', 'Tipo', 'Categoria', 'Conta', 'Valor', 'Conferida (só nesta sessão)'],
      filteredTransactions.map(tx => [
        formatDate(tx.date),
        tx.description,
        TYPE_LABEL[tx.type],
        getTransactionCategoryName(tx),
        tx.bank_accounts?.name || '',
        (tx.type === 'expense' ? -Number(tx.amount) : Number(tx.amount)).toFixed(2).replace('.', ','),
        checkedSet.has(tx.id) ? 'Sim' : 'Não'
      ])
    )
    // BOM para o Excel abrir o CSV pt-BR com acentos certos.
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `movimentacoes-pagina-${page}-${today}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    showNotice(`Planilha gerada com as ${filteredTransactions.length} movimentações desta página, no filtro atual.`)
  }

  const handlePreSubmit = (submission: NewTransactionData) => {
    // Agendada para o futuro não se julga pelo saldo de hoje.
    if (submission.date <= today && (submission.type === 'expense' || submission.type === 'transfer')) {
      const selectedAccount = accounts.find(a => a.id.toString() === submission.account_id?.toString())
      if (selectedAccount) {
        const currentBalance = Number(selectedAccount.current_balance || 0)
        const amountToDeduct = Number(submission.amount)
        if (currentBalance < amountToDeduct) {
          setPendingSubmitData(submission)
          setPendingTransaction({ accountName: selectedAccount.name, currentBalance })
          setConfirmModalOpen(true)
          return
        }
      }
    }
    executeTransaction(submission)
  }

  const matchesCurrentFilter = (submission: NewTransactionData) => {
    if (typeFilter !== 'all' && submission.type !== typeFilter) return false
    if (startDate && submission.date < startDate) return false
    if (endDate && submission.date > endDate) return false
    if (accountFilter !== 'all' && String(submission.account_id) !== accountFilter) return false
    if (categoryFilter !== 'all' && String(submission.category_id || '') !== categoryFilter) return false
    if (debouncedSearch && !submission.description.toLowerCase().includes(debouncedSearch.toLowerCase())) return false
    return true
  }

  const executeTransaction = async (submission: NewTransactionData) => {
    const scope = writeScope('salvar a movimentação')
    if (!scope) return
    setConfirmModalOpen(false)
    setPendingSubmitData(null)
    setSubmitting(true)

    const transactionData = {
      date: submission.date,
      amount: Number(submission.amount),
      type: submission.type,
      account_id: submission.account_id ? String(submission.account_id) : null,
      category_id: submission.category_id ? String(submission.category_id) : null,
      description: submission.description,
      destination_account_id: submission.type === 'transfer' ? (submission.destination_account_id ? String(submission.destination_account_id) : null) : null,
      created_by: user?.id ? String(user.id) : null,
      environment: scope.environment,
      organization_id: scope.organizationId
    }

    try {
      // O saldo é atualizado exclusivamente pelo trigger trigger_update_balance.
      let result = await supabase
        .from('financial_transactions')
        .insert([transactionData])
        .select('*, bank_accounts!account_id(name), financial_categories(name)')

      // Retry para created_by inválido (chave estrangeira), mantendo o escopo.
      if (result.error && result.error.code === '23503') {
        console.warn('Erro de chave estrangeira (usuário inválido?), tentando salvar sem created_by...')
        result = await supabase
          .from('financial_transactions')
          .insert([{ ...transactionData, created_by: null }])
          .select('*, bank_accounts!account_id(name), financial_categories(name)')
      }

      if (result.error) throw result.error
      if (!result.data || result.data.length !== 1) {
        throw new Error('o banco não confirmou a gravação (0 linhas). Nada foi lançado.')
      }

      setIsModalOpen(false)
      const scheduled = submission.date > today
      const label = TYPE_LABEL[submission.type]
      showNotice(
        (scheduled ? `${label} agendada para ${formatDate(submission.date)}.` : `${label} lançada.`) +
        (matchesCurrentFilter(submission) ? '' : ' Ela não aparece na lista porque o filtro atual não a inclui.')
      )
      setPage(1)
      setRefreshKey(k => k + 1)
    } catch (error: any) {
      console.error('Error saving transaction:', error)
      alert(`Erro ao salvar movimentação: ${error.message || error.details || JSON.stringify(error)}`)
    } finally {
      setSubmitting(false)
    }
  }

  const openReclassifyModal = (tx: Transaction) => {
    setReclassifyingTx(tx)
    setReclassifyAccountId(tx.account_id ? tx.account_id.toString() : '')
    setReclassifyCategoryId(tx.category_id ? tx.category_id.toString() : '')
    setIsReclassifyModalOpen(true)
  }

  const openEditModal = (tx: Transaction) => {
    setEditingTx(tx)
    setEditDescription(tx.description || '')
    setIsEditModalOpen(true)
  }

  const handleReclassifySubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reclassifyingTx || savingReclassify) return
    if (!reclassifyAccountId) {
      alert('Selecione a conta bancária.')
      return
    }
    const scope = writeScope('reclassificar a movimentação')
    if (!scope) return
    setSavingReclassify(true)
    try {
      const result = await supabase
        .from('financial_transactions')
        .update({
          account_id: Number(reclassifyAccountId),
          category_id: reclassifyCategoryId ? Number(reclassifyCategoryId) : null
        })
        .eq('id', reclassifyingTx.id)
        .eq('environment', scope.environment)
        .eq('organization_id', scope.organizationId)
        .select('id')

      if (result.error) throw result.error
      if (!result.data || result.data.length !== 1) {
        throw new Error('a movimentação não foi encontrada neste ambiente e organização. Nada foi alterado.')
      }

      setIsReclassifyModalOpen(false)
      setReclassifyingTx(null)
      showNotice('Movimentação reclassificada.')
      setRefreshKey(k => k + 1)
    } catch (err: any) {
      console.error('Erro ao reclassificar:', err)
      alert(`Erro ao reclassificar: ${err.message || err.details || JSON.stringify(err)}`)
    } finally {
      setSavingReclassify(false)
    }
  }

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingTx || savingEdit) return
    const newDesc = editDescription.trim()
    if (!newDesc) {
      alert('A descrição é obrigatória.')
      return
    }
    const scope = writeScope('editar a descrição')
    if (!scope) return
    setSavingEdit(true)
    try {
      const result = await supabase
        .from('financial_transactions')
        .update({ description: newDesc })
        .eq('id', editingTx.id)
        .eq('environment', scope.environment)
        .eq('organization_id', scope.organizationId)
        .select('id')

      if (result.error) throw result.error
      if (!result.data || result.data.length !== 1) {
        throw new Error('a movimentação não foi encontrada neste ambiente e organização. Nada foi alterado.')
      }

      setIsEditModalOpen(false)
      setEditingTx(null)
      showNotice('Descrição atualizada.')
      setRefreshKey(k => k + 1)
    } catch (err: any) {
      console.error('Erro ao editar descrição:', err)
      alert(`Erro ao editar descrição: ${err.message || err.details || JSON.stringify(err)}`)
    } finally {
      setSavingEdit(false)
    }
  }

  const handleDelete = async (transaction: Transaction) => {
    if (deletingId !== null) return
    const scope = writeScope('excluir a movimentação')
    if (!scope) return

    const safeToUndo = !hasUnrecreatableData(transaction)
    if (!safeToUndo) {
      // Sem desfazer seguro, a confirmação diz isso antes de excluir.
      const confirmed = window.confirm(
        `Excluir "${transaction.description}" de forma definitiva?\n\n` +
        'Este lançamento tem dados adicionais que não dá para recriar com segurança, então não haverá botão Desfazer. ' +
        'O saldo das contas será estornado.'
      )
      if (!confirmed) return
    }

    setDeletingId(transaction.id)
    try {
      // O estorno de saldo é feito pelo trigger trigger_update_balance no DELETE.
      // Escopo explícito environment+organization e retorno conferido:
      // a linha só sai da tela com 1 linha excluída confirmada pelo banco.
      const result = await supabase
        .from('financial_transactions')
        .delete()
        .eq('id', transaction.id)
        .eq('environment', scope.environment)
        .eq('organization_id', scope.organizationId)
        .select('id')
      const check = checkFinancialDelete(result, 'a movimentação')
      if (!check.ok) {
        alert(check.error)
        return
      }

      setTransactions(prev => prev.filter(t => t.id !== transaction.id))
      setTransactionsTotal(prev => Math.max(0, prev - 1))
      if (safeToUndo) {
        setDeletedSnapshot({
          description: transaction.description,
          payload: {
            date: String(transaction.date).slice(0, 10),
            amount: Number(transaction.amount),
            type: transaction.type,
            account_id: transaction.account_id,
            category_id: transaction.category_id ?? null,
            description: transaction.description,
            destination_account_id: transaction.destination_account_id ?? null,
            created_by: transaction.created_by ?? null,
            environment: scope.environment,
            organization_id: scope.organizationId
          }
        })
      } else {
        showNotice('Movimentação excluída de forma definitiva.')
      }
      setRefreshKey(k => k + 1)
    } catch (error: any) {
      console.error('Error deleting transaction:', error)
      alert(`Não foi possível excluir a movimentação: ${error?.message || 'erro inesperado'}. Nada foi alterado.`)
    } finally {
      setDeletingId(null)
    }
  }

  const handleUndoDelete = async () => {
    if (!deletedSnapshot || undoing) return
    const scope = writeScope('desfazer a exclusão')
    if (!scope) return
    setUndoing(true)
    try {
      // Recria com os mesmos dados e o mesmo escopo (o registro ganha um id
      // novo; o saldo volta pelo trigger). Retorno conferido: 1 linha.
      const payload = { ...deletedSnapshot.payload, environment: scope.environment, organization_id: scope.organizationId }
      let result = await supabase
        .from('financial_transactions')
        .insert([payload])
        .select('*, bank_accounts!account_id(name), financial_categories(name)')
      if (result.error && result.error.code === '23503') {
        result = await supabase
          .from('financial_transactions')
          .insert([{ ...payload, created_by: null }])
          .select('*, bank_accounts!account_id(name), financial_categories(name)')
      }
      if (result.error) throw result.error
      if (!result.data || result.data.length !== 1) {
        throw new Error('o banco não confirmou a recriação (0 linhas).')
      }
      setDeletedSnapshot(null)
      showNotice('Exclusão desfeita: lançamento recriado com os mesmos dados.')
      setRefreshKey(k => k + 1)
    } catch (error: any) {
      console.error('Error undoing delete:', error)
      alert(`Não foi possível desfazer a exclusão: ${error?.message || 'erro inesperado'}. O botão Desfazer continua disponível por mais alguns segundos.`)
      // Renova a janela do desfazer para dar tempo de tentar de novo.
      setDeletedSnapshot(prev => (prev ? { ...prev } : prev))
    } finally {
      setUndoing(false)
    }
  }

  const quickPills: Array<{ key: Parameters<typeof applyQuickFilter>[0]; label: string }> = [
    { key: 'todos', label: 'Todos' },
    { key: 'hoje', label: 'Hoje' },
    { key: 'mes', label: 'Este mês' },
    { key: 'entradas', label: 'Entradas' },
    { key: 'saidas', label: 'Saídas' },
    { key: 'agendadas', label: 'Agendadas' },
  ]

  const inputClass =
    'min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] px-3 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-500/10'

  const emptyState = (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-3 grid h-12 w-12 place-items-center rounded-[14px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
        <ArrowRightLeft size={22} />
      </span>
      <p className="text-sm font-bold text-slate-800">Nenhuma movimentação neste filtro</p>
      <p className="mt-1 max-w-sm text-[13px] text-slate-500">
        Ajuste a busca e os filtros ou lance a primeira entrada ou saída deste período.
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <BtnAcao slug="cashflow.create" type="button" onClick={() => openNewTransaction('income')} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40">
          <Plus size={16} /> Nova entrada
        </BtnAcao>
        <button type="button" onClick={clearFilters} className={cn(BTN_OUTLINE, 'min-h-[44px]')}>
          Limpar filtros
        </button>
      </div>
    </div>
  )

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-5">
        {/* Hero compacto Synapse: título, lançamento em poucos toques e
            totais do período filtrado (resumo agregado do servidor). */}
        <section className="overflow-hidden rounded-[20px] bg-gradient-to-r from-blue-600 to-cyan-500 p-4 sm:rounded-3xl sm:p-6 text-white shadow-[0_18px_40px_-20px_rgba(37,99,235,.65)] sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-white/70">
                <span>InoveJuris</span>
                <span className="text-white/40">/</span>
                <Link href="/fluxo-caixa" className="transition-colors hover:text-white">Fluxo de Caixa</Link>
                <span className="text-white/40">/</span>
                <span className="text-white">Movimentações</span>
              </div>
              <h1 className="mt-2 flex flex-wrap items-center gap-2 text-[20px] font-extrabold leading-tight sm:text-3xl tracking-tight sm:text-3xl">
                Movimentações
                <button
                  type="button"
                  onClick={() => toggleVisibility('cashflow_all')}
                  className="grid min-h-[44px] lg:min-h-[40px] min-w-[44px] lg:min-w-[40px] place-items-center rounded-lg bg-white/15 text-white transition-colors hover:bg-white/25"
                  title={valuesVisible ? 'Ocultar valores' : 'Mostrar valores'}
                  aria-label={valuesVisible ? 'Ocultar valores' : 'Mostrar valores'}
                >
                  {valuesVisible ? <Eye size={18} /> : <EyeOff size={18} />}
                </button>
              </h1>
              <p className="mt-1 text-sm text-white/85">
                Extrato de entradas, saídas e transferências. Data futura entra como lançamento agendado.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:justify-center sm:[&>*]:flex-none">
              <BtnAcao
                slug="cashflow.create"
                type="button"
                onClick={() => openNewTransaction('income')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-blue-700 shadow-sm transition-colors hover:bg-[#edf5ff] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <TrendingUp size={17} /> Nova entrada
              </BtnAcao>
              <BtnAcao
                slug="cashflow.create"
                type="button"
                onClick={() => openNewTransaction('expense')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/40 bg-white/15 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <TrendingDown size={17} /> Nova saída
              </BtnAcao>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
            {[
              { label: 'Entradas no período filtrado', value: `+${formatCurrency(totalIncome, valuesVisible)}`, icon: TrendingUp },
              { label: 'Saídas no período filtrado', value: `-${formatCurrency(totalExpense, valuesVisible)}`, icon: TrendingDown },
              { label: 'Saldo do período filtrado', value: formatCurrency(totalIncome - totalExpense, valuesVisible), icon: ArrowRightLeft },
            ].map(kpi => (
              <div key={kpi.label} className="min-w-0 rounded-2xl border border-white/25 bg-white/10 px-3.5 py-3 last:col-span-2 sm:px-4 sm:last:col-span-1">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-white/75">
                  <kpi.icon size={13} /> {kpi.label}
                </p>
                <p className="mt-1 break-words text-[14px] font-extrabold leading-snug sm:text-xl tracking-tight min-[420px]:text-xl">{kpi.value}</p>
              </div>
            ))}
          </div>
        </section>

        <ModuleTabs />

        {loadError && (
          <div role="alert" className="flex items-start gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-amber-900">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
            <p className="min-w-0 flex-1 text-sm font-medium">{loadError}</p>
            <button type="button" onClick={() => setRefreshKey(k => k + 1)} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-100 lg:min-h-[40px]">
              <RefreshCw size={14} /> Tentar de novo
            </button>
          </div>
        )}

        {notice && (
          <div role="status" className="flex items-start gap-3 rounded-[18px] border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
            <p className="min-w-0 flex-1 text-sm font-medium">{notice}</p>
            <button type="button" onClick={() => setNotice(null)} className="grid min-h-[44px] lg:min-h-[40px] min-w-[44px] lg:min-w-[40px] shrink-0 place-items-center rounded-lg text-emerald-700 transition-colors hover:bg-emerald-100" aria-label="Fechar aviso">
              <X size={16} />
            </button>
          </div>
        )}

        {/* Receber/estornar parcela mora em Contas a Receber (Fase 2);
            aqui é só o atalho, sem duplicar a lógica. */}
        <section className={cn(CARD, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5')}>
          <div className="flex min-w-0 items-start gap-3">
            <span className={SECTION_ICON}><Receipt size={16} /></span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900">Parcela para receber ou estornar?</h2>
              <p className="mt-0.5 text-[13px] text-slate-500">
                Recebimento, parcela atrasada e estorno ficam em Contas a Receber, onde essas operações já são tratadas com segurança.
              </p>
            </div>
          </div>
          <Link href="/contas-a-receber" className={cn(BTN_OUTLINE, 'min-h-[44px] shrink-0')}>
            <Receipt size={16} className="text-slate-400" /> Abrir Contas a Receber
          </Link>
        </section>

        {/* Filtros rápidos + busca/filtros existentes, todos no servidor. */}
        <section className={cn(CARD, 'space-y-4 p-4 sm:p-5')}>
          <div className="ij-tabbar -mx-1 flex gap-2 px-1 pb-1" role="group" aria-label="Filtros rápidos">
            {quickPills.map(pill => (
              <button
                key={pill.key}
                type="button"
                aria-pressed={activeQuick === pill.key}
                onClick={() => applyQuickFilter(pill.key)}
                className={cn(
                  'inline-flex min-h-[44px] lg:min-h-[40px] shrink-0 items-center rounded-full px-4 py-2 text-[13px] font-bold transition-colors',
                  activeQuick === pill.key
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
                    : 'border border-[#e3e8f2] bg-white text-slate-600 hover:bg-[#f6faff] hover:text-blue-700'
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            <div className="relative min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                type="text"
                placeholder="Buscar por descrição..."
                aria-label="Buscar por descrição"
                className={cn(inputClass, 'pl-10 pr-4')}
                value={searchTerm}
                onChange={e => { setSearchTerm(e.target.value); setPage(1) }}
              />
            </div>

            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:col-span-2">
              <label className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] px-3 py-2">
                <span className="text-xs font-medium text-slate-500">De:</span>
                <input
                  type="date"
                  aria-label="Data inicial"
                  className="w-full min-w-0 bg-transparent text-sm text-slate-700 outline-none"
                  value={startDate}
                  onChange={e => { setStartDate(e.target.value); setPage(1) }}
                />
              </label>
              <label className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl border border-[#e3e8f2] bg-[#f9fbfe] px-3 py-2">
                <span className="text-xs font-medium text-slate-500">Até:</span>
                <input
                  type="date"
                  aria-label="Data final"
                  className="w-full min-w-0 bg-transparent text-sm text-slate-700 outline-none"
                  value={endDate}
                  onChange={e => { setEndDate(e.target.value); setPage(1) }}
                />
              </label>
            </div>

            <select
              aria-label="Tipo de movimentação"
              className={cn(inputClass, 'font-medium text-slate-700')}
              value={typeFilter}
              onChange={e => { setTypeFilter(e.target.value); setPage(1) }}
            >
              <option value="all">Todos os Tipos</option>
              <option value="income">Entradas</option>
              <option value="expense">Saídas</option>
              <option value="transfer">Transferências</option>
            </select>

            <select
              aria-label="Conta bancária"
              className={cn(inputClass, 'font-medium text-slate-700')}
              value={accountFilter}
              onChange={e => { setAccountFilter(e.target.value); setPage(1) }}
            >
              <option value="all">Todas as Contas</option>
              {accounts.map(acc => (
                <option key={acc.id} value={acc.id}>{acc.name}</option>
              ))}
            </select>

            <select
              aria-label="Categoria financeira"
              className={cn(inputClass, 'font-medium text-slate-700')}
              value={categoryFilter}
              onChange={e => { setCategoryFilter(e.target.value); setPage(1) }}
            >
              <option value="all">Todas as Categorias</option>
              {categories.map(cat => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs font-medium text-slate-500">
              <b className="text-slate-800">{transactionsTotal}</b> {transactionsTotal === 1 ? 'movimentação' : 'movimentações'} no filtro atual
              {transactionsTotal > PAGE_SIZE ? ` · página ${page}` : ''}. A exportação leva só esta página.
            </p>
            <BtnAcao
              slug="cashflow.read"
              type="button"
              onClick={handleExportCsv}
              disabled={filteredTransactions.length === 0}
              className={cn(BTN_OUTLINE, 'min-h-[44px] w-full sm:w-auto')}
              title="Exportar as movimentações desta página, no filtro atual, em planilha CSV"
            >
              <Download size={17} />
              Exportar página (CSV)
            </BtnAcao>
          </div>

          <p className="flex items-start gap-1.5 text-xs text-slate-500">
            <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
            <span>
              <b className="text-slate-700">Conferir</b> é uma marcação só desta sessão, neste navegador: ajuda a revisar o extrato,
              mas não é salva no banco, não é conciliação e não vale para outra pessoa ou aparelho.
            </span>
          </p>
        </section>

        {/* Lista: tabela no desktop, cartões no celular/tablet. */}
        <section className={cn(CARD, 'overflow-hidden')}>
          <div className="syn-scroll hidden w-full overflow-x-auto lg:block">
            <table className="w-full min-w-[860px] table-fixed border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e3e8f2] bg-gradient-to-b from-[#f9fbfe] to-white">
                  <th className="w-[104px] px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Data</th>
                  <th className="px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Descrição</th>
                  <th className="w-[150px] px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Categoria</th>
                  <th className="w-[150px] px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Conta</th>
                  <th className="w-[140px] px-5 py-3.5 text-right text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Valor</th>
                  <th className="w-[184px] px-4 py-3.5 text-center text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center">
                      <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                      <p className="mt-3 text-sm text-slate-500">Carregando movimentações...</p>
                    </td>
                  </tr>
                ) : filteredTransactions.length === 0 ? (
                  <tr><td colSpan={6}>{emptyState}</td></tr>
                ) : filteredTransactions.map(transaction => (
                  <tr key={transaction.id} className={cn('transition-colors hover:bg-[#f9fbfe]', checkedSet.has(transaction.id) && 'bg-emerald-50/50')}>
                    <td className="whitespace-nowrap px-5 py-3.5 text-sm text-slate-600">{formatDate(transaction.date)}</td>
                    <td className="min-w-0 px-5 py-3.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <TransactionTypeIcon type={transaction.type} />
                        <span className="truncate font-medium text-slate-900" title={transaction.description}>{transaction.description}</span>
                        {isScheduledTx(transaction, today) && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                            <CalendarClock size={11} /> Agendada
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="truncate px-5 py-3.5">
                      <span className="inline-flex max-w-full items-center truncate rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        {getTransactionCategoryName(transaction)}
                      </span>
                    </td>
                    <td className="truncate px-5 py-3.5 text-sm text-slate-500">{transaction.bank_accounts?.name || '—'}</td>
                    <td className={cn('whitespace-nowrap px-5 py-3.5 text-right font-bold tabular-nums', getTransactionAmountColor(transaction))}>
                      {formatTransactionAmount(transaction, isVisible)}
                    </td>
                    <td className="px-3 py-2">
                      <TransactionActions
                        transaction={transaction}
                        checked={checkedSet.has(transaction.id)}
                        busy={deletingId === transaction.id}
                        onToggleChecked={toggleChecked}
                        onEdit={openEditModal}
                        onReclassify={openReclassifyModal}
                        onDelete={handleDelete}
                        className="justify-end"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-slate-100 lg:hidden">
            {loading ? (
              <div className="p-12 text-center">
                <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
                <p className="mt-3 text-sm text-slate-500">Carregando movimentações...</p>
              </div>
            ) : filteredTransactions.length === 0 ? emptyState : filteredTransactions.map(transaction => (
              <article key={transaction.id} className={cn('space-y-3 p-4', checkedSet.has(transaction.id) && 'bg-emerald-50/50')}>
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="mt-0.5"><TransactionTypeIcon type={transaction.type} /></span>
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold leading-snug text-slate-900">{transaction.description}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {TYPE_LABEL[transaction.type]} · {formatDate(transaction.date)}
                        {transaction.bank_accounts?.name ? ` · ${transaction.bank_accounts.name}` : ''}
                      </p>
                    </div>
                  </div>
                  <p className={cn('shrink-0 break-words text-right text-base font-extrabold tabular-nums', getTransactionAmountColor(transaction))}>
                    {formatTransactionAmount(transaction, isVisible)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="inline-flex max-w-full items-center truncate rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    {getTransactionCategoryName(transaction)}
                  </span>
                  {isScheduledTx(transaction, today) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                      <CalendarClock size={11} /> Agendada
                    </span>
                  )}
                  {checkedSet.has(transaction.id) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      <CheckCircle2 size={11} /> Conferida nesta sessão
                    </span>
                  )}
                </div>
                <TransactionActions
                  transaction={transaction}
                  checked={checkedSet.has(transaction.id)}
                  busy={deletingId === transaction.id}
                  onToggleChecked={toggleChecked}
                  onEdit={openEditModal}
                  onReclassify={openReclassifyModal}
                  onDelete={handleDelete}
                  touchOptimized
                />
              </article>
            ))}
          </div>
        </section>

        <PaginationBar page={page} total={transactionsTotal} onPage={setPage} />

        {/* Distribuição por categoria do período (resumo do servidor). */}
        <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-2">
          <CategoryDistributionChart
            title="Distribuição de Entradas"
            data={processedIncomeData}
            color="#10b981"
            iconColor="text-emerald-500"
            visible={chartValuesVisible}
          />
          <CategoryDistributionChart
            title="Distribuição de Saídas"
            data={processedExpenseData}
            color="#f43f5e"
            iconColor="text-rose-500"
            visible={chartValuesVisible}
          />
        </div>

        <NewTransactionModal
          isOpen={isModalOpen}
          onClose={() => { if (!submitting) setIsModalOpen(false) }}
          accounts={accounts}
          categories={categories}
          onSubmit={handlePreSubmit}
          initialType={modalInitialType}
          isSubmitting={submitting}
        />

        <Modal
          isOpen={confirmModalOpen}
          onClose={() => setConfirmModalOpen(false)}
          title="Atenção: Saldo Insuficiente"
          className="max-w-2xl"
        >
          <div className="space-y-6">
            <div className="flex items-start gap-3 rounded-xl border border-rose-100 bg-rose-50 p-4">
              <AlertTriangle className="mt-0.5 shrink-0 text-rose-600" size={20} />
              <div>
                <p className="text-sm font-medium text-rose-800">
                  A conta <strong>{pendingTransaction?.accountName}</strong> possui saldo de apenas <strong>{formatCurrency(pendingTransaction?.currentBalance, valuesVisible)}</strong>.
                </p>
                <p className="mt-1 text-sm text-rose-700">
                  Esta operação deixará a conta com saldo negativo. Deseja continuar mesmo assim?
                </p>
              </div>
            </div>
            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex gap-2 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:gap-3 sm:px-6 sm:py-4">
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className={cn(BTN_SECONDARY, 'min-h-[44px]')}
              >
                Cancelar
              </button>
              <BtnAcao
                slug="cashflow.create"
                type="button"
                disabled={submitting}
                onClick={() => { if (pendingSubmitData) executeTransaction(pendingSubmitData) }}
                className={cn(BTN_DANGER, 'min-h-[44px]')}
              >
                <Check size={16} strokeWidth={3} />
                {submitting ? 'Salvando...' : 'Sim, Continuar'}
              </BtnAcao>
            </div>
          </div>
        </Modal>

        <Modal
          isOpen={isReclassifyModalOpen}
          onClose={() => { if (!savingReclassify) setIsReclassifyModalOpen(false) }}
          title="Reclassificar Movimentação"
          className="max-w-2xl"
        >
          <form onSubmit={handleReclassifySubmit} className="space-y-4">
            <p className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm text-slate-600">
              Alterando classificação para: <strong className="text-slate-900">{reclassifyingTx?.description}</strong> ({formatCurrency(reclassifyingTx?.amount || 0, valuesVisible)})
            </p>

            <FormSection title="Classificação" icon={<Tag size={16} />}>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Conta Bancária</label>
                <select
                  required
                  className={inputClass}
                  value={reclassifyAccountId}
                  onChange={e => setReclassifyAccountId(e.target.value)}
                >
                  <option value="">Selecione...</option>
                  {accounts.map(acc => (
                    <option key={acc.id} value={acc.id}>{acc.name}</option>
                  ))}
                </select>
              </div>

              {reclassifyingTx?.type !== 'transfer' && (
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Categoria Financeira</label>
                  <select
                    className={inputClass}
                    value={reclassifyCategoryId}
                    onChange={e => setReclassifyCategoryId(e.target.value)}
                  >
                    <option value="">Sem categoria</option>
                    {categories
                      .filter(c => !reclassifyingTx || c.type === reclassifyingTx.type)
                      .map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))}
                  </select>
                </div>
              )}
            </FormSection>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button
                type="button"
                disabled={savingReclassify}
                onClick={() => setIsReclassifyModalOpen(false)}
                className={cn(BTN_SECONDARY, 'min-h-[44px]')}
              >
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug="cashflow.update"
                type="submit"
                disabled={savingReclassify}
                className={cn(BTN_PRIMARY_FOOTER, 'min-h-[44px]')}
              >
                <Check size={16} />
                {savingReclassify ? 'Salvando...' : 'Salvar'}
              </BtnAcao>
            </div>
          </form>
        </Modal>

        <Modal
          isOpen={isEditModalOpen}
          onClose={() => { if (!savingEdit) setIsEditModalOpen(false) }}
          title="Editar descrição do lançamento"
          className="max-w-2xl"
        >
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <FormSection title="Descrição do lançamento" icon={<FileText size={16} />}>
              <div>
                <p className="mb-4 rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm text-slate-600">
                  Lançamento: <strong className="text-slate-900">{formatDate(editingTx?.date || '')} • {formatCurrency(editingTx?.amount || 0, valuesVisible)}</strong>
                </p>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Descrição</label>
                <input
                  required
                  type="text"
                  className={inputClass}
                  value={editDescription}
                  onChange={e => setEditDescription(e.target.value)}
                  placeholder="Ex: Presente Aniversário Janaina"
                />
                <p className="mt-2 text-xs text-slate-500">Apenas a descrição será alterada. Valor, data, tipo, conta e categoria permanecem inalterados.</p>
              </div>
            </FormSection>
            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setIsEditModalOpen(false)}
                className={cn(BTN_SECONDARY, 'min-h-[44px]')}
              >
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug="cashflow.update"
                type="submit"
                disabled={savingEdit}
                className={cn(BTN_PRIMARY_FOOTER, 'min-h-[44px]')}
              >
                <Check size={16} />
                {savingEdit ? 'Salvando...' : 'Salvar'}
              </BtnAcao>
            </div>
          </form>
        </Modal>

        {/* Desfazer exclusão: recria o lançamento com os mesmos dados. */}
        {deletedSnapshot && (
          <div
            role="status"
            className="fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-xl flex-col gap-3 rounded-[18px] border border-slate-700 bg-slate-900 p-4 text-white shadow-[0_18px_40px_-16px_rgba(15,23,42,.6)] sm:inset-x-6 sm:flex-row sm:items-center"
            style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
          >
            <p className="min-w-0 flex-1 text-sm">
              Movimentação <strong className="break-words">“{deletedSnapshot.description}”</strong> excluída.
              <span className="mt-0.5 block text-xs text-slate-300">Desfazer recria o lançamento com os mesmos dados, como um novo registro.</span>
            </p>
            <div className="flex shrink-0 gap-2">
              <BtnAcao
                slug="cashflow.create"
                type="button"
                disabled={undoing}
                onClick={handleUndoDelete}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
              >
                <Undo2 size={16} /> {undoing ? 'Desfazendo...' : 'Desfazer'}
              </BtnAcao>
              <button
                type="button"
                disabled={undoing}
                onClick={() => setDeletedSnapshot(null)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/25 bg-white/10 px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
                aria-label="Fechar aviso de exclusão"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
