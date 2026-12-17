'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import DashboardLayout from '../../dashboard-layout'
import {
  Plus,
  Trash2,
  Edit2,
  AlertTriangle,
  Wallet,
  Eye,
  EyeOff,
  Check,
  X,
  Landmark,
  Download,
  FileText,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRightLeft,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import { checkFinancialDelete } from '@/lib/financial-delete'
import { parseAccountBalances, runningBalancesDesc, toCsv, type AccountBalance } from '@/lib/cashflow-home'
import { useAuth } from '@/lib/auth'
import { formatCurrency, formatDate, getTodayBR } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { BtnAcao } from '@/components/BtnAcao'
import { BTN_ICON, BTN_ICON_DANGER, BTN_OUTLINE, BTN_PRIMARY, BTN_PRIMARY_FOOTER, BTN_SECONDARY } from '@/lib/button-styles'
import { SynapseSubpageHeader } from '../_components/SynapseSubpageHeader'

interface BankAccount {
  id: number
  name: string
  type: string
  initial_balance: number
  current_balance: number
  created_at: string
}

interface StatementRow {
  id: number
  date: string
  description: string | null
  type: 'income' | 'expense' | 'transfer'
  amount: number
  account_id: number
  destination_account_id: number | null
  financial_categories?: { name: string } | null
}

const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'min-h-[44px] w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
const CARD =
  'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_-18px_rgba(20,35,70,.18)]'
const TOUCH_ICON = 'grid min-h-[44px] lg:min-h-[40px] min-w-[44px] lg:min-w-[40px] place-items-center'

const MODULE_TABS = [
  { href: '/fluxo-caixa', label: 'Visão geral' },
  { href: '/fluxo-caixa/movimentacoes', label: 'Movimentações' },
  { href: '/fluxo-caixa/contas', label: 'Contas' },
  { href: '/fluxo-caixa/categorias', label: 'Categorias' },
]

function ModuleTabs({ active }: { active: string }) {
  return (
    <nav aria-label="Seções do Fluxo de Caixa" className="ij-tabbar -mx-1 overflow-x-auto px-1 pb-1">
      <div className="flex w-max gap-2">
        {MODULE_TABS.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.href === active ? 'page' : undefined}
            className={
              tab.href === active
                ? 'inline-flex min-h-[44px] lg:min-h-[40px] items-center rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
                : 'inline-flex min-h-[44px] lg:min-h-[40px] items-center rounded-full border border-[#e3e8f2] bg-white px-4 text-sm font-semibold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700'
            }
          >
            {tab.label}
          </Link>
        ))}
      </div>
    </nav>
  )
}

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

const STATEMENT_PAGE = 50

/** Direção do lançamento em relação à conta do extrato. */
function directionOf(row: StatementRow, accountId: number): 'in' | 'out' {
  if (row.type === 'income') return 'in'
  if (row.type === 'expense') return 'out'
  return row.destination_account_id === accountId && row.account_id !== accountId ? 'in' : 'out'
}

function typeLabel(row: StatementRow, accountId: number): string {
  if (row.type === 'income') return 'Receita'
  if (row.type === 'expense') return 'Despesa'
  return directionOf(row, accountId) === 'in' ? 'Transferência recebida' : 'Transferência enviada'
}

export default function ContasBancariasPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [accounts, setAccounts] = useState<BankAccount[]>([])
  /** Saldos do período filtrado, quando há filtro de datas. */
  const [periodBalances, setPeriodBalances] = useState<Map<number, AccountBalance> | null>(null)
  const [balancesError, setBalancesError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null)
  const [formData, setFormData] = useState({ name: '', type: 'Corrente', initial_balance: 0 })
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  const [statementAccountId, setStatementAccountId] = useState<number | null>(null)
  const [statementRows, setStatementRows] = useState<StatementRow[]>([])
  const [statementTotal, setStatementTotal] = useState(0)
  const [statementLoading, setStatementLoading] = useState(false)
  const [statementError, setStatementError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const statementRef = useRef<HTMLDivElement | null>(null)

  const hasPeriod = Boolean(startDate || endDate)
  const visible = isVisible('cashflow_all')

  const fetchBalances = useCallback(
    async (organizationId: string, start: string | null, end: string) => {
      const res = await supabase.rpc('app_cashflow_account_balances', {
        p_environment: getAppEnv(),
        p_organization_id: organizationId,
        p_start: start,
        p_end: end,
      })
      const parsed = res.error ? null : parseAccountBalances(res.data)
      return { map: parsed ? new Map(parsed.map((b) => [b.accountId, b])) : null, error: res.error }
    },
    [],
  )

  useEffect(() => {
    const fetchAccounts = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        setLoading(false)
        return
      }
      await awaitSessionReady()
      const organizationId = getSessionOrganizationId()
      if (!organizationId) {
        setLoadError('Organização ativa não identificada na sessão. Saia e entre novamente para ver as contas.')
        setLoading(false)
        setMounted(true)
        return
      }
      setLoading(true)
      try {
        const { data: accountsData, error: accError } = await supabase
          .from('bank_accounts')
          .select('id, name, type, initial_balance, current_balance, created_at')
          .eq('environment', getAppEnv())
          .eq('organization_id', organizationId)
          .order('name')
        if (accError) throw accError
        setAccounts((accountsData || []) as BankAccount[])
        setLoadError(null)

        // Saldo atual é o saldo gravado (bank_accounts.current_balance),
        // mantido pelo trigger trigger_update_balance — a mesma fonte da
        // tela principal do Fluxo de Caixa e do app_cashflow_home.
        // Recalcular por initial_balance + transações diverge do gravado
        // (agendadas futuras já entram no trigger, reclassificação/edição
        // antiga pode não ter migrado saldo, initial_balance não é
        // necessariamente a abertura). A RPC agregada serve só ao
        // período filtrado, ancorada no saldo gravado.
        if (startDate || endDate) {
          const period = await fetchBalances(organizationId, startDate || null, endDate || getTodayBR())
          if (period.map) {
            setPeriodBalances(period.map)
            setBalancesError(null)
          } else {
            console.error('app_cashflow_account_balances (período) indisponível:', period.error)
            setPeriodBalances(null)
            setBalancesError('Os saldos do período não carregaram; os cartões mostram o saldo atual.')
          }
        } else {
          setPeriodBalances(null)
          setBalancesError(null)
        }
      } catch (error: any) {
        console.error('Error fetching accounts:', error)
        setLoadError(`Não foi possível carregar as contas: ${error?.message || 'tente novamente.'}`)
      } finally {
        setLoading(false)
        setMounted(true)
      }
    }
    fetchAccounts()
  }, [startDate, endDate, fetchBalances])

  /** Saldo atual da conta: sempre o saldo gravado, como na tela antiga. */
  const currentBalanceOf = useCallback(
    (account: BankAccount) => Number(account.current_balance || 0),
    [],
  )

  const totalBalance = useMemo(
    () => accounts.reduce((sum, account) => sum + currentBalanceOf(account), 0),
    [accounts, currentBalanceOf],
  )

  const statementAccount = accounts.find((a) => a.id === statementAccountId) || null

  const fetchStatementPage = useCallback(async (accountId: number, offset: number) => {
    const organizationId = getSessionOrganizationId()
    if (!organizationId) throw new Error('organização ativa não identificada na sessão')
    const { data, error, count } = await supabase
      .from('financial_transactions')
      .select('id, date, description, type, amount, account_id, destination_account_id, financial_categories(name)', {
        count: 'exact',
      })
      .eq('environment', getAppEnv())
      .eq('organization_id', organizationId)
      .or(`account_id.eq.${accountId},destination_account_id.eq.${accountId}`)
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + STATEMENT_PAGE - 1)
    if (error) throw error
    return { rows: (data || []) as unknown as StatementRow[], total: count ?? (data || []).length }
  }, [])

  const openStatement = async (account: BankAccount) => {
    if (statementAccountId === account.id) {
      setStatementAccountId(null)
      return
    }
    setStatementAccountId(account.id)
    setStatementRows([])
    setStatementTotal(0)
    setStatementError(null)
    setStatementLoading(true)
    try {
      const { rows, total } = await fetchStatementPage(account.id, 0)
      setStatementRows(rows)
      setStatementTotal(total)
      requestAnimationFrame(() => statementRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    } catch (error: any) {
      console.error('Error fetching statement:', error)
      setStatementError(`Não foi possível carregar o extrato: ${error?.message || 'tente novamente.'}`)
    } finally {
      setStatementLoading(false)
    }
  }

  const loadMoreStatement = async () => {
    if (!statementAccount || statementLoading) return
    setStatementLoading(true)
    try {
      const { rows, total } = await fetchStatementPage(statementAccount.id, statementRows.length)
      setStatementRows((prev) => [...prev, ...rows])
      setStatementTotal(total)
    } catch (error: any) {
      console.error('Error fetching statement page:', error)
      setStatementError(`Não foi possível carregar mais lançamentos: ${error?.message || 'tente novamente.'}`)
    } finally {
      setStatementLoading(false)
    }
  }

  // Saldo após cada lançamento: parte do saldo atual e anda para trás
  // sobre os lançamentos já carregados (do mais recente ao mais antigo).
  const statementWithBalance = useMemo(() => {
    if (!statementAccount) return []
    const normalized = statementRows.map((row) => ({
      ...row,
      type: directionOf(row, statementAccount.id) === 'in' ? 'income' : 'expense',
    }))
    const withBalance = runningBalancesDesc(normalized, currentBalanceOf(statementAccount))
    return statementRows.map((row, i) => ({ row, saldoApos: withBalance[i].saldoApos }))
  }, [statementRows, statementAccount, currentBalanceOf])

  const exportStatementCsv = async () => {
    if (!statementAccount || exporting) return
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      alert('Não foi possível exportar: organização ativa não identificada na sessão.')
      return
    }
    setExporting(true)
    try {
      // Extrato completo da conta, em lotes, com o mesmo escopo da tela.
      const all: StatementRow[] = []
      const BATCH = 1000
      for (let offset = 0; ; offset += BATCH) {
        const { data, error } = await supabase
          .from('financial_transactions')
          .select('id, date, description, type, amount, account_id, destination_account_id, financial_categories(name)')
          .eq('environment', getAppEnv())
          .eq('organization_id', organizationId)
          .or(`account_id.eq.${statementAccount.id},destination_account_id.eq.${statementAccount.id}`)
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + BATCH - 1)
        if (error) throw error
        const rows = (data || []) as unknown as StatementRow[]
        all.push(...rows)
        if (rows.length < BATCH) break
      }
      const normalized = all.map((row) => ({
        ...row,
        type: directionOf(row, statementAccount.id) === 'in' ? 'income' : 'expense',
      }))
      const withBalance = runningBalancesDesc(normalized, currentBalanceOf(statementAccount))
      const money = (v: number) => v.toFixed(2).replace('.', ',')
      const csv = toCsv(
        ['Data', 'Descrição', 'Categoria', 'Tipo', 'Valor', 'Saldo após o lançamento'],
        all.map((row, i) => {
          const signed =
            directionOf(row, statementAccount.id) === 'in' ? Math.abs(Number(row.amount)) : -Math.abs(Number(row.amount))
          return [
            formatDate(row.date),
            row.description || '',
            row.financial_categories?.name || (row.type === 'transfer' ? 'Transferência' : 'Sem categoria'),
            typeLabel(row, statementAccount.id),
            money(signed),
            money(withBalance[i].saldoApos),
          ]
        }),
      )
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const slug = statementAccount.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
      link.href = url
      link.download = `extrato-${slug || 'conta'}-${getTodayBR()}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error: any) {
      console.error('Error exporting statement:', error)
      alert(`Não foi possível exportar o extrato: ${error?.message || 'tente novamente.'}`)
    } finally {
      setExporting(false)
    }
  }

  if (!mounted) return null

  const handleOpenModal = (account?: BankAccount) => {
    if (account) {
      setEditingAccount(account)
      setFormData({ name: account.name, type: account.type, initial_balance: account.initial_balance })
    } else {
      setEditingAccount(null)
      setFormData({ name: '', type: 'Corrente', initial_balance: 0 })
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      alert('Não foi possível salvar a conta: organização ativa não identificada na sessão. Nada foi alterado.')
      return
    }
    setSaving(true)
    try {
      if (editingAccount) {
        const { data, error } = await supabase
          .from('bank_accounts')
          .update({ name: formData.name.trim(), type: formData.type })
          .eq('id', editingAccount.id)
          .eq('environment', getAppEnv())
          .eq('organization_id', organizationId)
          .select('id, name, type, initial_balance, current_balance, created_at')
        if (error) throw error
        if (!data || data.length !== 1) {
          alert('Não foi possível atualizar a conta: o registro não foi encontrado neste ambiente e organização. Nada foi alterado.')
          return
        }
        setAccounts((prev) => prev.map((a) => (a.id === editingAccount.id ? { ...a, ...(data[0] as BankAccount) } : a)))
        setIsModalOpen(false)
      } else {
        const { data, error } = await supabase
          .from('bank_accounts')
          .insert([
            {
              name: formData.name.trim(),
              type: formData.type,
              initial_balance: formData.initial_balance,
              current_balance: formData.initial_balance,
              environment: getAppEnv(),
              organization_id: organizationId,
              created_by: user?.id || null,
            },
          ])
          .select('id, name, type, initial_balance, current_balance, created_at')
        if (error) throw error
        if (!data || data.length !== 1) {
          alert('A conta não foi criada: o banco não confirmou o registro. Nada foi alterado.')
          return
        }
        setAccounts((prev) => [...prev, data[0] as BankAccount].sort((a, b) => a.name.localeCompare(b.name)))
        setIsModalOpen(false)
      }
    } catch (error: any) {
      console.error('Error saving account:', error)
      alert(`Erro ao salvar a conta: ${error?.message || 'tente novamente.'}`)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (account: BankAccount) => {
    if (!window.confirm(`Tem certeza que deseja excluir a conta "${account.name}"? Todas as movimentações vinculadas serão afetadas.`)) return
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      alert('Não foi possível excluir a conta: organização ativa não identificada na sessão. Nada foi alterado.')
      return
    }
    const result = await supabase
      .from('bank_accounts')
      .delete()
      .eq('id', account.id)
      .eq('environment', getAppEnv())
      .eq('organization_id', organizationId)
      .select('id')
    const check = checkFinancialDelete(result, 'a conta')
    if (!check.ok) {
      console.error('Error deleting account:', result.error)
      alert(check.error)
    } else {
      setAccounts((prev) => prev.filter((a) => a.id !== account.id))
      if (statementAccountId === account.id) setStatementAccountId(null)
    }
  }

  return (
    <DashboardLayout>
      <div className="space-y-5">
        <SynapseSubpageHeader
          page="Contas"
          title="Contas Bancárias"
          description="Gerencie suas contas, caixas e carteiras."
          icon={Wallet}
          action={
            <button
              onClick={() => toggleVisibility('cashflow_all')}
              className={`${BTN_ICON} ${TOUCH_ICON}`}
              title={visible ? 'Ocultar valores' : 'Mostrar valores'}
              aria-label={visible ? 'Ocultar valores' : 'Mostrar valores'}
            >
              {visible ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
          }
          actions={
            <BtnAcao slug="cashflow.create" type="button" onClick={() => handleOpenModal()} className={`${BTN_PRIMARY} min-h-[44px] w-full justify-center sm:w-auto lg:min-h-0`}>
              <Plus size={18} />
              Nova Conta
            </BtnAcao>
          }
        />

        <ModuleTabs active="/fluxo-caixa/contas" />

        {/* Hero: saldo consolidado das contas */}
        <section className="relative overflow-hidden rounded-[20px] bg-gradient-to-r from-blue-600 to-cyan-500 p-4 sm:rounded-3xl sm:p-6 text-white shadow-[0_18px_36px_-18px_rgba(37,99,235,.55)] sm:p-6">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80">Saldo total das contas</p>
          <p className="mt-1 break-words text-[26px] font-extrabold leading-tight tracking-tight sm:text-4xl">
            {loading ? '—' : formatCurrency(totalBalance, visible)}
          </p>
          <p className="mt-1 text-sm text-white/85">
            {accounts.length === 0
              ? 'Nenhuma conta cadastrada ainda.'
              : accounts.length === 1
                ? 'Saldo atual da única conta cadastrada.'
                : `Soma dos saldos atuais das ${accounts.length} contas cadastradas.`}
          </p>
        </section>

        <div className="grid w-full grid-cols-1 gap-2 min-[420px]:grid-cols-2 md:w-auto md:max-w-md">
          <label className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2">
            <span className="text-xs font-medium text-slate-500">De:</span>
            <input
              type="date"
              className="w-full min-w-0 bg-transparent text-sm text-slate-700 outline-none"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </label>
          <label className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2">
            <span className="text-xs font-medium text-slate-500">Até:</span>
            <input
              type="date"
              className="w-full min-w-0 bg-transparent text-sm text-slate-700 outline-none"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </label>
        </div>

        {hasPeriod && (
          <div className="flex items-center gap-3 rounded-[18px] border border-blue-200 bg-[#edf5ff] p-4 text-sm text-blue-800">
            <AlertTriangle size={18} className="shrink-0 text-blue-600" />
            <p>
              Visualizando o período {startDate ? `de ${formatDate(startDate)}` : ''}{' '}
              {endDate ? `até ${formatDate(endDate)}` : ''}. Entradas e saídas fora deste período não entram no
              cálculo dos cartões.
            </p>
          </div>
        )}

        {balancesError && (
          <div className="flex items-center gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertTriangle size={18} className="shrink-0 text-amber-600" />
            <p>{balancesError}</p>
          </div>
        )}

        {loadError ? (
          <div className={`${CARD} p-8 text-center sm:p-12`}>
            <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-[14px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
              <AlertTriangle size={26} />
            </span>
            <h3 className="text-lg font-bold text-slate-900">As contas não carregaram</h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{loadError}</p>
          </div>
        ) : loading ? (
          <p className="py-10 text-center text-sm text-slate-500">Carregando contas…</p>
        ) : accounts.length === 0 ? (
          <div className={`${CARD} p-8 text-center sm:p-12`}>
            <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-[14px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
              <Landmark size={26} />
            </span>
            <h3 className="text-lg font-bold text-slate-900">Nenhuma conta cadastrada</h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              Cadastre sua primeira conta bancária, caixa ou carteira para acompanhar o saldo e o extrato.
            </p>
            <BtnAcao slug="cashflow.create" type="button" onClick={() => handleOpenModal()} className={`mt-6 ${BTN_PRIMARY} min-h-[44px] w-full justify-center sm:w-auto lg:min-h-0`}>
              <Plus size={18} />
              Cadastrar agora
            </BtnAcao>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
            {accounts.map((account) => {
              const period = hasPeriod ? periodBalances?.get(account.id) : undefined
              const selected = statementAccountId === account.id
              return (
                <motion.article
                  key={account.id}
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className={`${CARD} p-3.5 sm:p-5 ${selected ? 'border-blue-400 ring-4 ring-blue-500/10' : ''}`}
                >
                  <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
                  <div className="mb-4 flex items-start justify-between gap-2">
                    <div className="grid h-11 w-11 place-items-center rounded-[10px] bg-[#edf5ff] text-blue-600">
                      <Wallet size={22} />
                    </div>
                    <div className="flex items-center gap-1">
                      <BtnAcao
                        slug="cashflow.update"
                        type="button"
                        onClick={() => handleOpenModal(account)}
                        className={`${BTN_ICON} ${TOUCH_ICON}`}
                        title="Editar Conta"
                        aria-label={`Editar conta ${account.name}`}
                      >
                        <Edit2 size={16} />
                      </BtnAcao>
                      <BtnAcao
                        slug="cashflow.delete"
                        type="button"
                        onClick={() => handleDelete(account)}
                        className={`${BTN_ICON_DANGER} ${TOUCH_ICON}`}
                        title="Excluir Conta"
                        aria-label={`Excluir conta ${account.name}`}
                      >
                        <Trash2 size={16} />
                      </BtnAcao>
                    </div>
                  </div>

                  <h3 className="break-words text-lg font-bold text-[#16263f]">{account.name}</h3>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{account.type}</p>

                  <div className="mt-5 space-y-2 border-t border-slate-100 pt-5">
                    {period ? (
                      <>
                        <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs">
                          <span className="text-slate-500">Saldo anterior</span>
                          <span className="font-medium text-slate-700">{formatCurrency(period.previousBalance, visible)}</span>
                        </div>
                        <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs">
                          <span className="text-emerald-600">Entradas no período</span>
                          <span className="font-medium text-emerald-600">+{formatCurrency(period.periodIncome, visible)}</span>
                        </div>
                        <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs">
                          <span className="text-rose-600">Saídas no período</span>
                          <span className="font-medium text-rose-600">-{formatCurrency(period.periodExpense, visible)}</span>
                        </div>
                        <div className="flex items-end justify-between gap-3 border-t border-slate-50 pt-2">
                          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                            Saldo no fim do período
                          </span>
                          <span className="min-w-0 break-words text-right text-lg font-extrabold text-[#16263f] sm:text-xl">
                            {formatCurrency(period.finalBalance, visible)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Saldo atual</p>
                        <p className="break-words text-[17px] font-extrabold sm:text-2xl tracking-tight text-[#16263f] sm:text-2xl">
                          {formatCurrency(currentBalanceOf(account), visible)}
                        </p>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openStatement(account)}
                    aria-expanded={selected}
                    className="mt-4 inline-flex min-h-[44px] lg:min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-[#f6faff] px-4 text-sm font-bold text-blue-700 transition-colors hover:bg-[#edf5ff]"
                  >
                    <FileText size={16} />
                    {selected ? 'Fechar extrato' : 'Ver extrato'}
                  </button>
                </motion.article>
              )
            })}
          </div>
        )}

        {/* Extrato da conta selecionada */}
        {statementAccount && (
          <section ref={statementRef} className={`${CARD} scroll-mt-4`}>
            <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-5">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Extrato da conta</p>
                <h2 className="break-words text-lg font-extrabold tracking-tight text-[#16263f]">{statementAccount.name}</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Saldo atual:{' '}
                  <span className="font-bold text-slate-800">{formatCurrency(currentBalanceOf(statementAccount), visible)}</span>
                  {' · '}o saldo após cada lançamento é calculado a partir do saldo atual, andando para trás.
                </p>
              </div>
              <button
                type="button"
                onClick={exportStatementCsv}
                disabled={exporting || statementTotal === 0}
                className={`${BTN_OUTLINE} min-h-[44px] lg:min-h-[40px]`}
                title="Exportar o extrato completo desta conta em CSV"
              >
                <Download size={16} />
                {exporting ? 'Exportando…' : 'Exportar CSV'}
              </button>
            </div>

            {statementError && (
              <div className="m-5 flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                <AlertTriangle size={18} className="shrink-0 text-rose-600" />
                <p>{statementError}</p>
              </div>
            )}

            {statementLoading && statementRows.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">Carregando extrato…</p>
            ) : statementRows.length === 0 && !statementError ? (
              <div className="p-8 text-center sm:p-10">
                <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-[14px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
                  <FileText size={26} />
                </span>
                <h3 className="text-base font-bold text-slate-900">Nenhuma movimentação nesta conta</h3>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  Quando uma receita, despesa ou transferência usar esta conta, ela aparece aqui com o saldo após o
                  lançamento.
                </p>
                <Link href="/fluxo-caixa/movimentacoes" className={`mt-5 ${BTN_PRIMARY} min-h-[44px] w-full justify-center sm:w-auto lg:min-h-0`}>
                  <Plus size={18} />
                  Lançar movimentação
                </Link>
              </div>
            ) : (
              <>
                {/* Desktop: tabela */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gradient-to-b from-[#f9fbfe] to-white text-left">
                        <th className="px-5 py-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Data</th>
                        <th className="px-5 py-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Descrição</th>
                        <th className="px-5 py-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Categoria</th>
                        <th className="px-5 py-3 text-right text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Valor</th>
                        <th className="px-5 py-3 text-right text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                          Saldo após
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {statementWithBalance.map(({ row, saldoApos }) => {
                        const direction = directionOf(row, statementAccount.id)
                        return (
                          <tr key={row.id} className="transition-colors hover:bg-[#f9fbfe]">
                            <td className="whitespace-nowrap px-5 py-3 text-slate-500">{formatDate(row.date)}</td>
                            <td className="px-5 py-3">
                              <span className="font-semibold text-slate-800">{row.description || typeLabel(row, statementAccount.id)}</span>
                              <span className="block text-[11px] text-slate-400">{typeLabel(row, statementAccount.id)}</span>
                            </td>
                            <td className="px-5 py-3 text-slate-500">
                              {row.financial_categories?.name || (row.type === 'transfer' ? 'Transferência' : 'Sem categoria')}
                            </td>
                            <td className={`whitespace-nowrap px-5 py-3 text-right font-bold ${direction === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {direction === 'in' ? '+' : '-'}
                              {formatCurrency(Math.abs(Number(row.amount)), visible)}
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-slate-700">
                              {formatCurrency(saldoApos, visible)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Celular: cartões */}
                <div className="divide-y divide-slate-100 md:hidden">
                  {statementWithBalance.map(({ row, saldoApos }) => {
                    const direction = directionOf(row, statementAccount.id)
                    const Icon = row.type === 'transfer' ? ArrowRightLeft : direction === 'in' ? ArrowDownLeft : ArrowUpRight
                    return (
                      <div key={row.id} className="flex items-start gap-3 p-4">
                        <span
                          className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] ${
                            direction === 'in' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
                          }`}
                        >
                          <Icon size={18} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold text-slate-800">
                            {row.description || typeLabel(row, statementAccount.id)}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {formatDate(row.date)} · {typeLabel(row, statementAccount.id)} ·{' '}
                            {row.financial_categories?.name || (row.type === 'transfer' ? 'Transferência' : 'Sem categoria')}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            Saldo após: <span className="font-semibold text-slate-700">{formatCurrency(saldoApos, visible)}</span>
                          </p>
                        </div>
                        <p className={`shrink-0 break-words text-right text-sm font-bold ${direction === 'in' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {direction === 'in' ? '+' : '-'}
                          {formatCurrency(Math.abs(Number(row.amount)), visible)}
                        </p>
                      </div>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4 sm:px-5">
                  <p className="text-xs font-medium text-slate-500">
                    Mostrando <b className="text-slate-800">{statementRows.length}</b> de{' '}
                    <b className="text-slate-800">{statementTotal}</b> lançamentos, do mais recente ao mais antigo.
                  </p>
                  {statementRows.length < statementTotal && (
                    <button
                      type="button"
                      onClick={loadMoreStatement}
                      disabled={statementLoading}
                      className={`${BTN_OUTLINE} min-h-[44px] lg:min-h-[40px]`}
                    >
                      <ChevronDown size={16} />
                      {statementLoading ? 'Carregando…' : `Carregar mais ${Math.min(STATEMENT_PAGE, statementTotal - statementRows.length)}`}
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        <Modal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title={editingAccount ? 'Editar Conta' : 'Nova Conta Bancária'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <FormSection title="Dados da conta" icon={Landmark}>
              <div>
                <label className={SYNAPSE_LABEL}>Nome da Conta / Banco</label>
                <input
                  required
                  type="text"
                  className={SYNAPSE_INPUT}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ex: Itaú, Caixa, Pix, Dinheiro"
                />
              </div>

              <div>
                <label className={SYNAPSE_LABEL}>Tipo de Conta</label>
                <select
                  className={SYNAPSE_INPUT}
                  value={formData.type}
                  onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                >
                  <option>Corrente</option>
                  <option>Poupança</option>
                  <option>Investimento</option>
                  <option>Caixa Interno</option>
                  <option>Outros</option>
                </select>
              </div>

              {!editingAccount && (
                <div>
                  <label className={SYNAPSE_LABEL}>Saldo Inicial</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-medium text-slate-400">R$</span>
                    <input
                      required
                      type="number"
                      step="0.01"
                      className={`${SYNAPSE_INPUT} pl-12`}
                      value={formData.initial_balance}
                      onChange={(e) => setFormData({ ...formData, initial_balance: Number(e.target.value) })}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-400">Este valor será o saldo de abertura da conta.</p>
                </div>
              )}
            </FormSection>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button type="button" onClick={() => setIsModalOpen(false)} className={`${BTN_SECONDARY} min-h-[44px] sm:min-h-0`}>
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug={editingAccount ? 'cashflow.update' : 'cashflow.create'}
                type="submit"
                disabled={saving}
                className={`${BTN_PRIMARY_FOOTER} min-h-[44px] sm:min-h-0`}
              >
                <Check size={16} />
                {saving ? 'Salvando…' : 'Salvar'}
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}
