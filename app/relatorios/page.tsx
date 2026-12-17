'use client'

import { contractLookup, containsIdentifier } from '@/lib/record-links'
import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { motion } from 'motion/react'
import { ModuleHeader } from '@/components/ModuleHeader'
import { Modal } from '@/components/Modal'
import { CurrencyInput } from '@/components/CurrencyInput'
import { 
  BarChart3, 
  Calendar, 
  ArrowUpCircle, 
  ArrowDownCircle,
  AlertCircle,
  Baby,
  Clock,
  Scale,
  Gift,
  Coins,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Receipt,
  Eye,
  EyeOff,
  Download,
  Printer
} from 'lucide-react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { BTN_CHIP, BTN_CHIP_ACTIVE, BTN_ICON, BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY_SM } from '@/lib/button-styles'
import DashboardLayout from '../dashboard-layout'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { BtnAcao } from '@/components/BtnAcao'
import { cn, formatDate, formatCurrency, formatPercent } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { useAuth } from '@/lib/auth'
import { buildGpsPaymentPayload } from '@/lib/gps-payment'
import { TruncationNotice } from '@/components/TruncationNotice'
import { FINANCIAL_LIST_CAP, applyCap, truncationMessage } from '@/lib/truncation'
import { idFilterArg, parseReportPage, reportRowKey, installmentTypeLabel, reportErrorMessage, } from '@/lib/reports'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'

interface ChildbirthReportItem {
  id: number
  clientName: string
  document: string
  phone: string
  childbirthDate: string
  rn_birth_date: string | null
  /** true quando a Data Parto está preenchida (o bebê já nasceu). */
  isBorn: boolean
  daysRemaining: number
  isProBono: boolean
  isFinanced: boolean
  status: string
}

interface DeadlineReportItem {
  id: number
  processNumber: string
  clientName: string
  deadlineDate: string
  daysRemaining: number
  description?: string
}

interface BirthdayReportItem {
  id: number
  clientName: string
  document: string
  phone: string
  birthDate: string
  nextBirthday: string
  daysRemaining: number
  age: number
  type: 'cliente' | 'indicador'
}

interface CommissionReportItem {
  id: number
  clientName: string
  productName: string
  indicatorName: string
  contractValue: number
  base_comissao: number
  commissionPercent: number
  commissionValue: number
  commissionPaidAmount?: number
  status: string
  contractDate: string
}

// Uma coluna serve tanto para a tabela (desktop) quanto para o card (mobile),
// evitando duplicar a regra de negócio de cada relatório.
interface ReportColumn {
  key: string
  label: string
  cellClassName: string
  value: React.ReactNode
}

const SYNAPSE_CARD =
  'rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'

// Chaves de privacidade exibidas pelos relatórios sensíveis (mesmas usadas nas células).
const PRIVACY_KEYS_BY_REPORT: Partial<Record<ReportType, string[]>> = {
  gps: ['reports_gps'],
  recebimentos: ['reports_recebimentos'],
  commissions: ['reports_commissions'],
  'a-receber': ['reports_total_pendente', 'reports_vencendo', 'reports_atraso', 'reports_residuais'],
}

// Extrai texto simples de uma célula (string, número ou JSX) para o CSV.
const nodeToText = (node: React.ReactNode): string => {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(nodeToText).filter(Boolean).join(' ')
  if (React.isValidElement(node)) {
    const { children } = node.props as { children?: React.ReactNode }
    return nodeToText(children)
  }
  return ''
}

const ReportCardField = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="min-w-0 first:col-span-2">
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-slate-600 break-words min-w-0 mt-0.5">{value}</div>
  </div>
)

interface RecebimentoItem {
  id: number
  typeLabel?: string
  date: string
  clientName: string
  description: string
  accountName: string
  categoryName: string
  amount: number
}

type ReportType = 'childbirth' | 'deadlines' | 'birthdays' | 'commissions' | 'gps' | 'recebimentos' | 'a-receber'

/**
 * Ordena a Previsão de Partos em dois blocos cronológicos: os partos que
 * ainda vão acontecer no topo (do mais próximo ao mais distante) e os que já
 * ocorreram no fim (do mais recente ao mais antigo). O botão
 * Crescente/Decrescente apenas inverte a ordem interna de cada bloco, sem
 * nunca trazer um parto já ocorrido para cima de um futuro.
 */
const sortChildbirthData = (
  items: ChildbirthReportItem[],
  direction: 'asc' | 'desc'
): ChildbirthReportItem[] => {
  const dateValue = (value: string | null | undefined) => {
    if (!value) return Number.NaN
    // Datas "YYYY-MM-DD" são interpretadas no fuso local, não em UTC.
    return new Date(`${value.slice(0, 10)}T00:00:00`).getTime()
  }

  return [...items].sort((a, b) => {
    const aOccurred = a.isBorn || a.daysRemaining < 0
    const bOccurred = b.isBorn || b.daysRemaining < 0

    if (aOccurred !== bOccurred) return aOccurred ? 1 : -1

    // Partos já ocorridos usam a data real do nascimento quando existir.
    const dateA = dateValue(aOccurred ? a.rn_birth_date || a.childbirthDate : a.childbirthDate)
    const dateB = dateValue(bOccurred ? b.rn_birth_date || b.childbirthDate : b.childbirthDate)

    if (Number.isNaN(dateA) && Number.isNaN(dateB)) return 0
    if (Number.isNaN(dateA)) return 1
    if (Number.isNaN(dateB)) return -1

    // "Crescente": futuros do mais próximo ao mais distante e já ocorridos do
    // mais recente ao mais antigo. Em "Decrescente" cada bloco inverte.
    const asc = direction === 'asc'
    return aOccurred
      ? (asc ? dateB - dateA : dateA - dateB)
      : (asc ? dateA - dateB : dateB - dateA)
  })
}

// Componente de Badge para o status do INSS
const StatusBadge = ({ protocolNumber }: { protocolNumber: string | null | undefined }) => {
  const isProtocolled = protocolNumber && protocolNumber.trim() !== ''
  
  return (
    <div className={cn(
      "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium",
      isProtocolled 
        ? "bg-emerald-50 text-emerald-700 border border-emerald-200" 
        : "bg-rose-50 text-rose-700 border border-rose-200"
    )}>
      {isProtocolled ? (
        <>
          <CheckCircle2 size={12} />
          <span>Sim: {protocolNumber}</span>
        </>
      ) : (
        <>
          <XCircle size={12} />
          <span>Não</span>
        </>
      )}
    </div>
  )
}

// Componente de Barra de Progresso para o status do processo
const ProcessProgressBar = ({ generated, paid }: { generated: boolean, paid: boolean }) => {
  const progress = paid ? 100 : generated ? 50 : 0
  
  return (
    <div className="w-24">
      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
        <div 
          className={cn(
            "h-full transition-all duration-500",
            paid ? "bg-emerald-500" : generated ? "bg-amber-500" : "bg-slate-300"
          )}
          style={{ width: `${progress}%` }}
        />
      </div>
      <span className="text-[10px] text-slate-500 mt-1 block text-center">
        {paid ? 'Concluído' : generated ? 'Gerada' : 'Pendente'}
      </span>
    </div>
  )
}

const SubtotalStrip = ({ items, visible }: { items: { label: string; value: number }[]; visible: boolean }) => (
  <div className="flex flex-wrap gap-2" aria-label="Subtotais por tipo">
    {items.map(item => (
      <span key={item.label} className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border border-[#e3e8f2] bg-[#f9fbfe] px-3 py-1.5 text-[11px] font-semibold text-[#16263f]">
        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{item.label}</span>
        {formatCurrency(item.value, visible)}
      </span>
    ))}
  </div>
)

function RelatoriosPageContent() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const { activeOrganizationId, demoMode } = useAuth()
  const searchParams = useSearchParams()
  const tab = searchParams.get('tab')
  const [activeReport, setActiveReport] = useState<ReportType>('deadlines')

  useEffect(() => {
    if (tab === 'gps') {
      setActiveReport('gps')
    } else if (tab === 'childbirth') {
      setActiveReport('childbirth')
    } else if (tab === 'birthdays') {
      setActiveReport('birthdays')
    } else if (tab === 'commissions') {
      setActiveReport('commissions')
    } else if (tab === 'deadlines') {
      setActiveReport('deadlines')
    }
  }, [tab])
  const [childbirthData, setChildbirthData] = useState<ChildbirthReportItem[]>([])
  const [childbirthFilter, setChildbirthFilter] = useState<'all' | 'probono' | 'financed'>('all')
  const [deadlineData, setDeadlineData] = useState<DeadlineReportItem[]>([])
  const [birthdayData, setBirthdayData] = useState<BirthdayReportItem[]>([])
  const [commissionData, setCommissionData] = useState<CommissionReportItem[]>([])
  const [truncatedReports, setTruncatedReports] = useState<Record<string, boolean>>({})
  // Totais do banco (Fase 2 item 3.2): KPI = soma da lista filtrada inteira,
  // não só da página exibida. Null = função ainda não aplicada, total parcial.
  const [serverTotals, setServerTotals] = useState<Record<string, Record<string, number> | null>>({})
  const recebimentosServerRef = useRef(false)
  const [gpsData, setGpsData] = useState<any[]>([]) // Adicionado estado para GPS
  const [gpsFilter, setGpsFilter] = useState<'all' | 'paid' | 'unpaid' | 'financed' | 'normal' | 'divergence'>('all')
  const [recebimentosData, setRecebimentosData] = useState<RecebimentoItem[]>([])
  const [recebimentosStartDate, setRecebimentosStartDate] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
  })
  const [recebimentosEndDate, setRecebimentosEndDate] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0]
  })
  const [recebimentosAccountFilter, setRecebimentosAccountFilter] = useState('all')
  const [recebimentosTagFilter, setRecebimentosTagFilter] = useState('')
  const [aReceberData, setAReceberData] = useState<any[]>([])
  const [aReceberTagFilter, setAReceberTagFilter] = useState('')
  const [aReceberShowAllPeriods, setAReceberShowAllPeriods] = useState(true)
  const [aReceberSearch, setAReceberSearch] = useState('')
  const [aReceberStartDate, setAReceberStartDate] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
  })
  const [aReceberEndDate, setAReceberEndDate] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear() + 1, now.getMonth(), 0).toISOString().split('T')[0]
  })
  const [aReceberStatusFilter, setAReceberStatusFilter] = useState<'all' | 'pending' | 'overdue'>('all')
  const [accountsList, setAccountsList] = useState<any[]>([])
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const [selectedGps, setSelectedGps] = useState<any>(null)
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')
  const [loading, setLoading] = useState(true)
  const [reportErrors, setReportErrors] = useState<Partial<Record<ReportType, string>>>({})
  const fetchSeqRef = useRef(0)

  // Escopo único de todos os relatórios: espera a sessão, environment da
  // base em uso (produção × homologação) + organization da sessão.
  const reportScope = async () => {
    await awaitSessionReady()
    const organizationId = getSessionOrganizationId() || activeOrganizationId
    if (!organizationId) throw new Error('Organização ativa não identificada na sessão. Saia e entre novamente para ver os relatórios.')
    return { environment: demoMode ? 'test' : 'production', organizationId }
  }
  const setReportError = (report: ReportType, error: unknown) =>
    setReportErrors(prev => ({ ...prev, [report]: reportErrorMessage(error) }))
  const clearReportError = (report: ReportType) =>
    setReportErrors(prev => { const next = { ...prev }; delete next[report]; return next })

  useEffect(() => {
    if (tab === 'gps') {
      setActiveReport('gps')
    } else if (tab === 'childbirth') {
      setActiveReport('childbirth')
    } else if (tab === 'birthdays') {
      setActiveReport('birthdays')
    } else if (tab === 'commissions') {
      setActiveReport('commissions')
    } else if (tab === 'deadlines') {
      setActiveReport('deadlines')
    } else if (tab === 'recebimentos') {
      setActiveReport('recebimentos')
    }
  }, [tab])

  // Estado isolado por relatório: trocar de aba ou de escopo limpa TODAS as
  // listas antes de buscar. Sem isso, linha de um relatório vazava para o
  // topo do outro (chaves repetidas reaproveitavam a linha antiga).
  useEffect(() => {
    fetchSeqRef.current += 1
    setChildbirthData([]); setDeadlineData([]); setBirthdayData([])
    setCommissionData([]); setGpsData([]); setRecebimentosData([])
setAReceberData([])
    setServerTotals({}); setTruncatedReports({}); setReportErrors({})
    setLoading(true)
  }, [activeReport, activeOrganizationId, demoMode])

  useEffect(() => {
    if (activeReport === 'childbirth') {
      fetchChildbirthData()
    } else if (activeReport === 'deadlines') {
      fetchDeadlineData()
    } else if (activeReport === 'birthdays') {
      fetchBirthdayData()
    } else if (activeReport === 'commissions') {
      fetchCommissionData()
    } else if (activeReport === 'gps') {
      fetchGpsData()
    } else if (activeReport === 'recebimentos') {
      fetchRecebimentosData()
    } else if (activeReport === 'a-receber') {
      fetchAReceberData()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReport, activeOrganizationId, demoMode, recebimentosStartDate, recebimentosEndDate, recebimentosAccountFilter, recebimentosTagFilter, aReceberStartDate, aReceberEndDate, aReceberShowAllPeriods, aReceberSearch, aReceberTagFilter, aReceberStatusFilter, gpsFilter])

  const fetchRecebimentosData = async () => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    const seq = ++fetchSeqRef.current
    try {
      setLoading(true); clearReportError('recebimentos')
      const { environment, organizationId } = await reportScope()
      if (accountsList.length === 0) {
        const { data: accs } = await supabase.from('bank_accounts').select('id, name')
          .eq('environment', environment).eq('organization_id', organizationId)
        if (accs && seq === fetchSeqRef.current) setAccountsList(accs)
      }
      const { data: rpcData, error: rpcError } = await supabase.rpc('app_report_recebimentos', {
        p_environment: environment, p_organization_id: organizationId,
        p_start: recebimentosStartDate, p_end: recebimentosEndDate,
        p_account_id: idFilterArg(recebimentosAccountFilter),
        p_tag: recebimentosTagFilter || '',
        p_limit: FINANCIAL_LIST_CAP, p_offset: 0,
      })
      if (seq !== fetchSeqRef.current) return
      const page = rpcError ? null : parseReportPage(rpcData)
      if (!page) throw rpcError || new Error((rpcData as any)?.error || 'Relatório de recebimentos indisponível no banco. Rode o SQL de correção dos relatórios.')
      recebimentosServerRef.current = true
      setRecebimentosData(page.rows.map((item: any) => ({
        id: item.id, date: item.payment_date,
        typeLabel: item.type_label || installmentTypeLabel(item.installment_kind, item.expense_id),
        clientName: item.client_name || 'Cliente Avulso / Não informado',
        description: item.description || (item.installment_number
          ? `Parcela ${item.installment_path || item.installment_number}${item.process_number ? ` - Processo ${item.process_number}` : ''}`
          : 'Recebimento de Parcela'),
        accountName: item.account_name || 'Conta não informada',
        categoryName: item.category_name || 'Receitas de Contratos',
        amount: Number(item.amount || 0),
      })))
      setServerTotals(prev => ({ ...prev, recebimentos: page.totals }))
      setTruncatedReports(prev => ({ ...prev, recebimentos: page.totalCount > page.rows.length }))
    } catch (error) {
      if (seq === fetchSeqRef.current) { setRecebimentosData([]); setReportError('recebimentos', error) }
    } finally { if (seq === fetchSeqRef.current) setLoading(false) }
  }

  const fetchAReceberData = async () => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    const seq = ++fetchSeqRef.current
    try {
      setLoading(true); clearReportError('a-receber')
      const { environment, organizationId } = await reportScope()
      const { data: rpcData, error: rpcError } = await supabase.rpc('app_report_a_receber', {
        p_environment: environment, p_organization_id: organizationId,
        p_start: aReceberStartDate, p_end: aReceberEndDate,
        p_show_all: aReceberShowAllPeriods,
        p_search: aReceberSearch || '', p_tag: aReceberTagFilter || '',
        p_status_filter: aReceberStatusFilter,
        p_limit: FINANCIAL_LIST_CAP, p_offset: 0,
      })
      if (seq !== fetchSeqRef.current) return
      const page = rpcError ? null : parseReportPage(rpcData)
      if (!page) throw rpcError || new Error((rpcData as any)?.error || 'Relatório A Receber indisponível no banco. Rode o SQL de correção dos relatórios.')
      setAReceberData(page.rows.map((item: any) => ({
        id: item.id, amount: item.amount, amountPaid: item.amount_paid,
        dueDate: item.due_date, status: item.status, kind: item.kind,
        expense_id: item.expense_id, expense_type: item.expense_type,
        typeLabel: item.type_label || installmentTypeLabel(item.kind, item.expense_id),
        installmentNumber: item.installment_number, contract_id: item.contract_id,
        installment_path: item.installment_path ?? null,
        parent_installment_id: item.parent_installment_id ?? null,
        is_excess: item.is_excess ?? null,
        contracts: { processNumber: item.process_number, status: item.contract_status,
          clients: { name: item.client_name, tags: item.client_tags } },
      })))
      setServerTotals(prev => ({ ...prev, 'a-receber': page.totals }))
      setTruncatedReports(prev => ({ ...prev, 'a-receber': page.totalCount > page.rows.length }))
    } catch (error) {
      if (seq === fetchSeqRef.current) { setAReceberData([]); setReportError('a-receber', error) }
    } finally { if (seq === fetchSeqRef.current) setLoading(false) }
  }

  const filteredAReceberData = useMemo(() => {
    const now = new Date()
    const queryText = aReceberSearch ? aReceberSearch.toLowerCase() : ''
    const tagQuery = aReceberTagFilter ? aReceberTagFilter.toLowerCase() : ''

    const filtered = aReceberData.filter(item => {
      // 0. Search filter
      if (queryText) {
        const clientName = (item.contracts?.clients?.name || '').toLowerCase();
        const processNum = (item.contracts?.processNumber || '').toLowerCase();
        if (!clientName.includes(queryText) && !processNum.includes(queryText) && !containsIdentifier(processNum, queryText)) {
          return false;
        }
      }

      // 1. Tag filter
      if (tagQuery) {
        const tags = item.contracts?.clients?.tags || [];
        const hasTag = tags.some((t: string) => t.toLowerCase().includes(tagQuery));
        if (!hasTag) return false;
      }

      // 2. Status Filter
      if (aReceberStatusFilter === 'pending' || aReceberStatusFilter === 'overdue') {
        const isOverdue = new Date(item.dueDate) < now;
        if (aReceberStatusFilter === 'pending' ? isOverdue : !isOverdue) return false;
      }

      return true;
    });

    // 3. Sort by dueDate
    return filtered.sort((a, b) => {
      const dateA = new Date(a.dueDate).getTime();
      const dateB = new Date(b.dueDate).getTime();
      return sortOrder === 'asc' ? dateA - dateB : dateB - dateA;
    });
  }, [aReceberData, aReceberSearch, aReceberTagFilter, aReceberStatusFilter, sortOrder]);

  // Filtro compartilhado pela tabela desktop e pelos cards mobile.
  const reportRows = useMemo((): any[] => {
    if (activeReport === 'deadlines') return deadlineData
    if (activeReport === 'childbirth') {
      return childbirthData.filter(item => {
        if (childbirthFilter === 'all') return true;
        if (childbirthFilter === 'probono') return item.isProBono;
        if (childbirthFilter === 'financed') return item.isFinanced;
        return true;
      })
    }
    if (activeReport === 'birthdays') return birthdayData
    if (activeReport === 'gps') {
      return gpsData.filter(item => {
        if (gpsFilter === 'all') return true;
        if (gpsFilter === 'paid') return item.gpsPaid;
        if (gpsFilter === 'unpaid') return !item.gpsPaid;
        if (gpsFilter === 'financed') return item.isFinanced;
        if (gpsFilter === 'normal') return !item.isFinanced;
        if (gpsFilter === 'divergence') return item.gps_value !== (item.gps_paid_value || 0);
        return true;
      })
    }
    if (activeReport === 'recebimentos') return recebimentosData
    if (activeReport === 'a-receber') return filteredAReceberData
    return commissionData
  }, [activeReport, deadlineData, childbirthData, childbirthFilter, birthdayData, gpsData, gpsFilter, recebimentosData, filteredAReceberData, commissionData])

  // Colunas compartilhadas: a mesma célula alimenta o <td> e o card mobile.
  const getReportColumns = (item: any): ReportColumn[] => {
    if (activeReport === 'recebimentos') {
      return [
        { key: 'date', label: 'Data do Recebimento', cellClassName: 'font-medium text-slate-900', value: formatDate(item.date) },
        { key: 'client', label: 'Cliente / Parte', cellClassName: 'font-semibold text-slate-900', value: item.clientName },
        { key: 'type', label: 'Tipo', cellClassName: '', value: <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-[#edf5ff] text-blue-700 border border-blue-200">{item.typeLabel || 'Honorários'}</span> },
        { key: 'description', label: 'Descrição / Título', cellClassName: 'text-slate-600', value: item.description },
        {
          key: 'account',
          label: 'Conta Creditada',
          cellClassName: 'text-slate-600 font-medium',
          value: <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs bg-slate-100 text-slate-700">{item.accountName}</span>
        },
        {
          key: 'category',
          label: 'Categoria',
          cellClassName: 'text-slate-600',
          value: <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs bg-blue-50 text-blue-700">{item.categoryName}</span>
        },
        {
          key: 'amount',
          label: 'Valor Recebido',
          cellClassName: 'text-right font-bold text-emerald-600',
          value: formatCurrency(item.amount, isVisible('reports_recebimentos'))
        }
      ]
    }

    if (activeReport === 'a-receber') {
      const isOverdue = new Date(item.dueDate) < new Date()
      return [
        { key: 'dueDate', label: 'Data Venc.', cellClassName: 'font-medium text-slate-900', value: formatDate(item.dueDate) },
        { key: 'client', label: 'Cliente / Contrato', cellClassName: 'font-semibold text-slate-900', value: item.contracts?.clients?.name || 'Cliente Avulso' },
        { key: 'process', label: 'Processo', cellClassName: 'text-slate-600', value: item.contracts?.processNumber || '-' },
        { key: 'type', label: 'Tipo', cellClassName: '', value: <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-[#edf5ff] text-blue-700 border border-blue-200">{item.typeLabel || 'Honorários'}</span> },
        {
          key: 'tags',
          label: 'TAGs',
          cellClassName: '',
          value: (
            <div className="flex gap-1 flex-wrap">
              {(item.contracts?.clients?.tags || []).map((tag: string) => (
                <span key={tag} className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full text-[10px]">{tag}</span>
              ))}
            </div>
          )
        },
        {
          key: 'amount',
          label: 'Valor',
          cellClassName: 'text-right font-bold text-slate-900',
          value: formatCurrency(Number(item.amount || 0) - Number(item.amountPaid || 0))
        },
        {
          key: 'status',
          label: 'Status',
          cellClassName: '',
          value: (
            <span className={cn(
              "px-2 py-1 rounded-full text-[10px] font-medium",
              isOverdue ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"
            )}>
              {item.status || (isOverdue ? 'Atrasada' : 'Aberto')}
            </span>
          )
        }
      ]
    }

    if (activeReport === 'deadlines') {
      return [
        { key: 'process', label: 'Processo', cellClassName: 'font-medium text-slate-900', value: item.processNumber },
        { key: 'client', label: 'Cliente', cellClassName: 'text-slate-600', value: item.clientName },
        { key: 'description', label: 'Descrição', cellClassName: 'text-slate-600', value: item.description || '-' },
        { key: 'deadlineDate', label: 'Data do Prazo', cellClassName: 'text-slate-900 font-medium', value: formatDate(item.deadlineDate) },
        {
          key: 'daysRemaining',
          label: 'Dias Restantes',
          cellClassName: 'text-right',
          value: (
            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
              item.daysRemaining < 0
                ? 'bg-slate-100 text-slate-600'
                : item.daysRemaining <= 5
                  ? 'bg-rose-100 text-rose-700'
                  : item.daysRemaining <= 15
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-emerald-100 text-emerald-700'
            }`}>
              {item.daysRemaining < 0
                ? `Venceu há ${Math.abs(item.daysRemaining)} dias`
                : item.daysRemaining === 0
                  ? 'Vence hoje!'
                  : `Faltam ${item.daysRemaining} dias`}
            </span>
          )
        }
      ]
    }

    if (activeReport === 'childbirth') {
      const canceledClass = item.status === 'Cancelado' ? 'line-through text-slate-400 opacity-60' : ''
      const badgeCanceledClass = item.status === 'Cancelado' ? 'line-through opacity-60' : ''
      return [
        { key: 'client', label: 'Cliente', cellClassName: cn('p-4 font-medium text-slate-900', canceledClass), value: item.clientName },
        {
          key: 'modality',
          label: 'Modalidade',
          cellClassName: '',
          value: item.isProBono ? (
            <span className={cn("inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-blue-100 text-blue-700", badgeCanceledClass)}>Pro Bono</span>
          ) : item.isFinanced ? (
            <span className={cn("inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-100 text-rose-700", badgeCanceledClass)}>Financiado</span>
          ) : (
            <span className={cn("inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-600", badgeCanceledClass)}>Normal</span>
          )
        },
        { key: 'document', label: 'CPF', cellClassName: cn('p-4 text-slate-600', canceledClass), value: item.document },
        { key: 'phone', label: 'WhatsApp', cellClassName: cn('p-4 text-slate-600', canceledClass), value: item.phone },
        { key: 'forecast', label: 'Previsão Parto', cellClassName: cn('p-4 text-slate-900 font-medium', canceledClass), value: formatDate(item.childbirthDate) },
        { key: 'birthDate', label: 'Data Parto', cellClassName: cn('p-4 text-slate-900 font-medium', canceledClass), value: item.rn_birth_date ? formatDate(item.rn_birth_date) : '-' },
        {
          key: 'daysRemaining',
          label: 'Dias Faltantes',
          cellClassName: 'text-right',
          value: (
            <span className={cn(`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold`,
              item.status === 'Cancelado'
                ? 'bg-[#ea9999]/10 text-slate-400 line-through'
                : item.isBorn || item.daysRemaining < 0
                  ? 'bg-slate-100 text-slate-600'
                  : item.daysRemaining <= 30
                    ? 'bg-rose-100 text-rose-700'
                    : item.daysRemaining <= 90
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-emerald-100 text-emerald-700'
            )}>
              {item.status === 'Cancelado'
                ? 'CANCELADO'
                : item.daysRemaining < 0
                  ? `Ocorreu há ${Math.abs(item.daysRemaining)} dias`
                  : item.isBorn
                    ? 'Nasceu hoje'
                    : item.daysRemaining === 0
                      ? 'É hoje!'
                      : `Faltam ${item.daysRemaining} dias`}
            </span>
          )
        }
      ]
    }

    if (activeReport === 'birthdays') {
      return [
        {
          key: 'client',
          label: 'Cliente',
          cellClassName: 'font-medium text-slate-900',
          value: (
            <div className="flex items-center gap-2 break-words">
              <span className="min-w-0 break-words">{item.clientName}</span>
              <span className={cn(
                "text-[10px] px-1.5 py-0.5 rounded-full font-bold uppercase shrink-0",
                item.type === 'cliente' ? "bg-blue-100 text-blue-700" : "bg-cyan-50 text-cyan-700 border border-cyan-200"
              )}>
                {item.type}
              </span>
            </div>
          )
        },
        { key: 'document', label: 'CPF', cellClassName: 'text-slate-600', value: item.document },
        { key: 'phone', label: 'WhatsApp', cellClassName: 'text-slate-600', value: item.phone },
        { key: 'birthDate', label: 'Data de Nasc.', cellClassName: 'text-slate-900 font-medium', value: formatDate(item.birthDate) },
        { key: 'age', label: 'Idade', cellClassName: 'text-right text-slate-600 font-medium', value: `${item.age} anos` },
        {
          key: 'daysRemaining',
          label: 'Dias Faltantes',
          cellClassName: 'text-right',
          value: (
            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
              item.daysRemaining === 0
                ? 'bg-emerald-100 text-emerald-700'
                : item.daysRemaining <= 7
                  ? 'bg-rose-100 text-rose-700'
                  : item.daysRemaining <= 30
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-slate-100 text-slate-700'
            }`}>
              {item.daysRemaining === 0 ? 'É hoje!' : `Faltam ${item.daysRemaining} dias`}
            </span>
          )
        }
      ]
    }

    if (activeReport === 'gps') {
      const isCanceled = item.status?.toLowerCase().trim() === 'cancelado'
      return [
        {
          key: 'client',
          label: 'Cliente',
          cellClassName: '',
          value: (
            <div className="min-w-0">
              <div className="font-medium text-slate-900 break-words">{item.clientName}</div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-[#edf5ff] text-blue-700 border border-blue-200 mt-1">
                {item.source === 'despesa' ? `Despesa financiada${item.expense_type ? ` · ${item.expense_type}` : ''}` : item.source === 'guia' ? 'Guia GPS' : 'GPS'}
                {item.isFinanced ? ' · Financiado' : ''}
              </span>
            </div>
          )
        },
        { key: 'birthDate', label: 'Data Parto', cellClassName: 'text-slate-600 font-medium', value: formatDate(item.childbirthDate) },
        { key: 'protocol', label: 'Req. INSS', cellClassName: '', value: <StatusBadge protocolNumber={item.protocolNumber} /> },
        {
          key: 'status',
          label: 'Status',
          cellClassName: '',
          value: (
            <span className={cn(
              "inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
              isCanceled ? "bg-rose-100 text-rose-700" : item.gpsPaid ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
            )}>
              {isCanceled ? 'Cancelado' : (item.gpsPaid ? 'Pago' : 'Pendente')}
            </span>
          )
        },
        {
          key: 'forecast',
          label: 'Previsão',
          cellClassName: '',
          value: <div className="flex items-center gap-2 font-medium text-slate-900 break-words">{formatDate(item.gps_forecast_date)}</div>
        },
        {
          key: 'payment',
          label: 'Pagto',
          cellClassName: '',
          value: isCanceled ? (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-700">Cancelado</span>
          ) : item.gpsPaid ? (
            <span className="text-slate-600 font-medium">{formatDate(item.gps_payment_date)}</span>
          ) : (
            <BtnAcao
              slug="contracts.update"
              type="button"
              onClick={() => {
                setSelectedGps(item)
                setIsPaymentModalOpen(true)
              }}
              className={BTN_OUTLINE + ' min-h-[44px] px-3 py-1.5 text-xs md:min-h-0'}
            >
              Registrar
            </BtnAcao>
          )
        },
        {
          key: 'expectedValue',
          label: 'Valor Previsto',
          cellClassName: 'text-right font-medium text-slate-900',
          value: formatCurrency(item.gps_value, isVisible('reports_gps'))
        },
        {
          key: 'paidValue',
          label: 'Valor Pago',
          cellClassName: 'text-right font-medium text-emerald-600',
          value: formatCurrency(item.gps_paid_value, isVisible('reports_gps'))
        },
        {
          key: 'difference',
          label: 'Diferença',
          cellClassName: 'text-right font-bold text-slate-900',
          value: formatCurrency(item.gps_value - (item.gps_paid_value || 0), isVisible('reports_gps'))
        }
      ]
    }

    return [
      { key: 'indicator', label: 'Indicador', cellClassName: 'font-bold text-slate-900', value: item.indicatorName },

      {
        key: 'clientProduct',
        label: 'Cliente / Produto',
        cellClassName: '',
        value: (
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 break-words">{item.clientName}</div>
            <div className="text-xs text-slate-500 break-words">{item.productName}</div>
          </div>
        )
      },
      { key: 'contractValue', label: 'Valor Contrato', cellClassName: 'text-slate-600', value: formatCurrency(item.contractValue, isVisible('reports_commissions')) },
      { key: 'base', label: 'Base Comissão', cellClassName: 'text-slate-600', value: formatCurrency(item.base_comissao, isVisible('reports_commissions')) },
      { key: 'percent', label: '%', cellClassName: 'text-slate-600 font-medium', value: formatPercent(item.commissionPercent, isVisible('reports_commissions')) },
      { key: 'commission', label: 'Comissão', cellClassName: 'text-blue-600 font-bold', value: formatCurrency(item.commissionValue, isVisible('reports_commissions')) },
      {
        key: 'status',
        label: 'Status',
        cellClassName: 'text-right',
        value: (
          <span className={cn(
            "inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider",
            item.status === 'Quitado' ? "bg-emerald-100 text-emerald-700" :
            item.status === 'Cancelado' ? "bg-rose-100 text-rose-700" :
            "bg-amber-100 text-amber-700"
          )}>
            {item.status}
          </span>
        )
      }
    ]
  }

  // Agregações calculadas uma vez por mudança de dados (evita new Date() por linha).
  const aReceberKpis = useMemo(() => {
    const server = serverTotals['a-receber']
    if (server) return {
      totalPendente: server.total_pendente || 0,
      vencendoEsteMes: server.vencendo_este_mes || 0,
      totalEmAtraso: server.total_em_atraso || 0,
      totalResiduais: server.total_residuais || 0,
    }
    const now = new Date()
    const remaining = (item: any) => Number(item.amount || 0) - Number(item.amountPaid || 0)

    const vencendoEsteMes = aReceberData.filter(item => {
      if (!item.dueDate) return false;
      const d = new Date(item.dueDate);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).reduce((acc, item) => acc + remaining(item), 0);

    const totalEmAtraso = aReceberData.filter(item => {
      if (!item.dueDate) return false;
      const d = new Date(item.dueDate);
      const dDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const nowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return dDate < nowDate;
    }).reduce((acc, item) => acc + remaining(item), 0);

    const totalResiduais = aReceberData.filter(item => {
      const paid = Number(item.amountPaid || 0);
      const total = Number(item.amount || 0);
      return paid > 0 && paid < total;
    }).reduce((acc, item) => acc + remaining(item), 0);

    return {
      totalPendente: aReceberData.reduce((acc, item) => acc + remaining(item), 0),
      vencendoEsteMes,
      totalEmAtraso,
      totalResiduais,
    }
  }, [aReceberData, serverTotals])

  const gpsKpis = useMemo(() => {
    const server = serverTotals['gps']
    if (server) return {
      totalPendente: server.total_pendente || 0,
      totalPago: server.total_pago || 0,
      totalGeral: server.total_geral || 0,
      totalGps: server.total_gps || 0,
    }
    const active = gpsData.filter(item => item.status?.toLowerCase().trim() !== 'cancelado')
    return {
      totalPendente: active.reduce((acc, item) => acc + (item.gps_value - (item.gps_paid_value || 0)), 0),
      totalPago: active.reduce((acc, item) => acc + (item.gps_paid_value || 0), 0),
      totalGeral: active.reduce((acc, item) => acc + (item.gps_value || 0), 0),
      totalGps: gpsData.reduce((acc, i) => acc + (i.gps_value || 0), 0),
    }
  }, [gpsData, serverTotals])

  // Re-sort when sortOrder changes
  useEffect(() => {
    if (activeReport === 'childbirth' && childbirthData.length > 0) {
      setChildbirthData(prev => sortChildbirthData(prev, sortOrder))
    } else if (activeReport === 'deadlines' && deadlineData.length > 0) {
      const sorted = [...deadlineData].sort((a, b) => {
        const dateA = new Date(a.deadlineDate).getTime()
        const dateB = new Date(b.deadlineDate).getTime()
        return sortOrder === 'asc' ? dateA - dateB : dateB - dateA
      })
      setDeadlineData(sorted)
    } else if (activeReport === 'birthdays' && birthdayData.length > 0) {
      const sorted = [...birthdayData].sort((a, b) => {
        const dateA = new Date(a.nextBirthday).getTime()
        const dateB = new Date(b.nextBirthday).getTime()
        return sortOrder === 'asc' ? dateA - dateB : dateB - dateA
      })
      setBirthdayData(sorted)
    } else if (activeReport === 'commissions' && commissionData.length > 0) {
      const sorted = [...commissionData].sort((a, b) => {
        const dateA = new Date(a.contractDate).getTime()
        const dateB = new Date(b.contractDate).getTime()
        return sortOrder === 'asc' ? dateA - dateB : dateB - dateA
      })
      setCommissionData(sorted)
    } else if (activeReport === 'gps' && gpsData.length > 0) {
      const sorted = [...gpsData].sort((a, b) => {
        const dateA = new Date(a.gps_forecast_date || '9999-12-31').getTime()
        const dateB = new Date(b.gps_forecast_date || '9999-12-31').getTime()
        return sortOrder === 'asc' ? dateA - dateB : dateB - dateA
      })
      setGpsData(sorted)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortOrder])

  const fetchGpsData = async () => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    const seq = ++fetchSeqRef.current
    try {
      setLoading(true); clearReportError('gps')
      const { environment, organizationId } = await reportScope()
      const { data: rpcData, error: rpcError } = await supabase.rpc('app_report_gps', {
        p_environment: environment, p_organization_id: organizationId,
        p_filter: gpsFilter, p_limit: FINANCIAL_LIST_CAP, p_offset: 0,
      })
      if (seq !== fetchSeqRef.current) return
      const page = rpcError ? null : parseReportPage(rpcData)
      if (!page) throw rpcError || new Error((rpcData as any)?.error || 'Relatório de GPS indisponível no banco. Rode o SQL de correção dos relatórios.')
      setGpsData(page.rows.map((item: any) => ({
        id: item.id, source: item.source || 'legado', expense_type: item.expense_type,
        clientName: item.client_name || 'Cliente não encontrado',
        childbirthDate: item.childbirth_date,
        gps_forecast_date: item.gps_forecast_date,
        gpsGenerated: item.gps_generated || false,
        gpsPaid: item.gps_paid || false,
        gps_payment_date: item.gps_payment_date,
        gps_value: Number(item.gps_value || 0),
        gps_paid_value: Number(item.gps_paid_value || 0),
        inss_protocol_number: item.inss_protocol_number,
        isFinanced: item.is_financed || false,
        status: item.status,
      })))
      setServerTotals(prev => ({ ...prev, gps: page.totals }))
      setTruncatedReports(prev => ({ ...prev, gps: page.totalCount > page.rows.length }))
    } catch (error) {
      if (seq === fetchSeqRef.current) { setGpsData([]); setReportError('gps', error) }
    } finally { if (seq === fetchSeqRef.current) setLoading(false) }
  }

  const fetchBirthdayData = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    const seq = ++fetchSeqRef.current
    try {
      setLoading(true); clearReportError('birthdays')
      const { environment, organizationId } = await reportScope()
      const [clientsRes, indicatorsRes] = await Promise.all([
        supabase
          .from('clients')
          .select('id, name, document, phone, birthDate')
          .eq('environment', environment).eq('organization_id', organizationId)
          .not('birthDate', 'is', null),
        supabase
          .from('indicators')
          .select('id, name, cpf, phone, data_nascimento')
          .eq('environment', environment).eq('organization_id', organizationId)
          .not('data_nascimento', 'is', null)
      ])

      if (clientsRes.error) throw clientsRes.error
      if (indicatorsRes.error) throw indicatorsRes.error

      // Parceiros F1: relatório de aniversários só papel cliente.
      const { fetchRolesForPeople, filterByRoles } = await import('@/lib/clients')
      const rolesMap = await fetchRolesForPeople((clientsRes.data || []).map((c: any) => c.id), environment as any)
      const birthdayClients = filterByRoles((clientsRes.data || []).map((c: any) => ({
        ...c,
        roles: rolesMap ? (rolesMap.get(c.id) || []) : ['cliente'],
        rolesKnown: rolesMap !== null,
      })), ['cliente'])

      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const currentYear = today.getFullYear()

      const processData = (data: any[], type: 'cliente' | 'indicador'): BirthdayReportItem[] => {
        return data.map((item: any) => {
          const birthDate = type === 'cliente' ? item.birthDate : item.data_nascimento
          const bDate = new Date(birthDate)
          const bDateLocal = new Date(bDate.getTime() + bDate.getTimezoneOffset() * 60000)
          
          let nextBday = new Date(currentYear, bDateLocal.getMonth(), bDateLocal.getDate())
          if (nextBday.getTime() < today.getTime()) {
            nextBday.setFullYear(currentYear + 1)
          }
          
          const diffTime = nextBday.getTime() - today.getTime()
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
          const age = nextBday.getFullYear() - bDateLocal.getFullYear()

          return {
            id: item.id,
            clientName: item.name || 'Sem nome',
            document: (type === 'cliente' ? item.document : item.cpf) || 'N/A',
            phone: item.phone || 'N/A',
            birthDate: birthDate,
            nextBirthday: nextBday.toISOString(),
            daysRemaining: diffDays,
            age: age,
            type: type
          }
        })
      }

      const clientsData = processData(birthdayClients, 'cliente')
      const indicatorsData = processData(indicatorsRes.data || [], 'indicador')
      
      const processedData = [...clientsData, ...indicatorsData]

      processedData.sort((a, b) => {
        const dateA = new Date(a.nextBirthday).getTime()
        const dateB = new Date(b.nextBirthday).getTime()
        return sortOrder === 'asc' ? dateA - dateB : dateB - dateA
      })

      if (seq === fetchSeqRef.current) setBirthdayData(processedData)
    } catch (error) {
      if (seq === fetchSeqRef.current) { setBirthdayData([]); setReportError('birthdays', error) }
    } finally { if (seq === fetchSeqRef.current) setLoading(false) }
  }

  const fetchChildbirthData = async () => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    const seq = ++fetchSeqRef.current
    try {
      setLoading(true); clearReportError('childbirth')
      const { environment, organizationId } = await reportScope()
      const { data, error } = await supabase
        .from('contracts')
        .select(`
          id,
          childbirthDate,
          rn_birth_date,
          isProBono,
          isFinanced,
          status,
          clients (
            name,
            document,
            phone
          )
        `)
        .eq('environment', environment).eq('organization_id', organizationId)
        .not('childbirthDate', 'is', null)

      if (error) throw error

      if (data) {
        const today = new Date()
        today.setHours(0, 0, 0, 0)

        const processedData: ChildbirthReportItem[] = data.map((item: any) => {
          const isBorn = Boolean(item.rn_birth_date)
          // A Data Parto prevalece; a Previsão Parto só é usada quando ela não existe.
          const reference = (isBorn ? item.rn_birth_date : item.childbirthDate) || item.childbirthDate
          // Datas "YYYY-MM-DD" são interpretadas no fuso local, não em UTC.
          const [year, month, day] = reference.slice(0, 10).split('-').map(Number);
          const referenceDate = new Date(year, month - 1, day);
          
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          
          const diffTime = referenceDate.getTime() - today.getTime();
          const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24)); // Usar round para evitar erros de arredondamento próximos à meia-noite
          
          return {
            id: item.id,
            clientName: item.clients?.name || 'Cliente não encontrado',
            document: item.clients?.document || 'N/A',
            phone: item.clients?.phone || 'N/A',
            childbirthDate: item.childbirthDate,
            rn_birth_date: item.rn_birth_date,
            isBorn,
            daysRemaining: diffDays,
            isProBono: item.isProBono || false,
            isFinanced: item.isFinanced || false,
            status: item.status || 'Aberto'
          }
        })

        if (seq === fetchSeqRef.current) setChildbirthData(sortChildbirthData(processedData, sortOrder))
      }
    } catch (error) {
      if (seq === fetchSeqRef.current) { setChildbirthData([]); setReportError('childbirth', error) }
    } finally { if (seq === fetchSeqRef.current) setLoading(false) }
  }

  const fetchDeadlineData = async () => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    const seq = ++fetchSeqRef.current
    try {
      setLoading(true); clearReportError('deadlines')
      const { environment, organizationId } = await reportScope()
      const scoped = (q: any) => q.eq('environment', environment).eq('organization_id', organizationId)
      const [deadlinesRes, processesRes, contractsRes, clientsRes] = await Promise.all([
        scoped(supabase.from('process_deadlines').select('*')),
        scoped(supabase.from('processes').select('id, number, client, client_id')),
        scoped(supabase.from('contracts').select('processNumber, client_id')),
        scoped(supabase.from('clients').select('id, name'))
      ])

      if (deadlinesRes.error) throw deadlinesRes.error
      const lookup = contractLookup<any>(contractsRes.data || [])

      if (deadlinesRes.data) {
        const today = new Date()
        today.setHours(0, 0, 0, 0)

        const processedData: DeadlineReportItem[] = deadlinesRes.data.map((item: any) => {
          const dlDate = new Date(item.deadline_date)
          dlDate.setHours(0, 0, 0, 0)
          
          const diffTime = dlDate.getTime() - today.getTime()
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))

          // Tenta encontrar o processo vinculado para este prazo
          const process = (processesRes.data || []).find((p: any) => p.id === item.process_id);
          // Tenta encontrar o cliente real vinculado via contrato
          const linkedId = process?.client_id ?? lookup(process)?.client_id
          const client = (clientsRes.data || []).find((cl: any) => cl.id === linkedId)

          return {
            id: item.id,
            processNumber: process ? process.number : 'Sem número',
            clientName: client ? client.name : (process ? process.client : 'Cliente não informado'),
            deadlineDate: item.deadline_date,
            daysRemaining: diffDays,
            description: item.description
          }
        })

        processedData.sort((a, b) => {
          const dateA = new Date(a.deadlineDate).getTime()
          const dateB = new Date(b.deadlineDate).getTime()
          return sortOrder === 'asc' ? dateA - dateB : dateB - dateA
        })

        if (seq === fetchSeqRef.current) setDeadlineData(processedData)
      }
    } catch (error) {
      if (seq === fetchSeqRef.current) { setDeadlineData([]); setReportError('deadlines', error) }
    } finally { if (seq === fetchSeqRef.current) setLoading(false) }
  }

  const fetchCommissionData = async () => {
    if (!isSupabaseConfigured) { setLoading(false); return }
    const seq = ++fetchSeqRef.current
    try {
      setLoading(true); clearReportError('commissions')
      const { environment, organizationId } = await reportScope()
      const { data: rpcData, error: rpcError } = await supabase.rpc('app_report_comissoes', {
        p_environment: environment, p_organization_id: organizationId,
        p_limit: FINANCIAL_LIST_CAP, p_offset: 0,
      })
      if (seq !== fetchSeqRef.current) return
      const page = rpcError ? null : parseReportPage(rpcData)
      if (!page) throw rpcError || new Error((rpcData as any)?.error || 'Relatório de comissões indisponível no banco. Rode o SQL de correção dos relatórios.')
      const processedData: CommissionReportItem[] = page.rows.map((item: any) => ({
        id: item.id,
        clientName: item.client_name || 'N/A',
        productName: item.product_name || 'N/A',
        indicatorName: item.indicator_name || 'Sem Indicador',
        contractValue: Number(item.contract_value || 0),
        base_comissao: Number(item.base_comissao || 0),
        commissionPercent: Number(item.commission_percent || 0),
        commissionValue: Number(item.commission_value || 0),
        commissionPaidAmount: Number(item.commission_paid_amount || 0),
        status: item.status,
        contractDate: item.contract_date,
      }))
      processedData.sort((a, b) => {
        const dateA = new Date(a.contractDate).getTime()
        const dateB = new Date(b.contractDate).getTime()
        return sortOrder === 'asc' ? dateA - dateB : dateB - dateA
      })
      setCommissionData(processedData)
      setServerTotals(prev => ({ ...prev, commissions: page.totals }))
      setTruncatedReports(prev => ({ ...prev, commissions: page.totalCount > page.rows.length }))
    } catch (error) {
      if (seq === fetchSeqRef.current) { setCommissionData([]); setReportError('commissions', error) }
    } finally { if (seq === fetchSeqRef.current) setLoading(false) }
  }

  const [paymentDate, setPaymentDate] = useState('')
  const [paymentValue, setPaymentValue] = useState(0)

  const handleRegisterPayment = async () => {
    if (!isSupabaseConfigured || !selectedGps) return

    const validation = buildGpsPaymentPayload({ paymentValue, paymentDate })
    if (!validation.ok) {
      alert(validation.error)
      return
    }
    if (!activeOrganizationId) {
      alert('Organização ativa não identificada. Recarregue a página e tente de novo.')
      return
    }

    try {
      // Escopo explícito: environment + organization da sessão. O valor pago
      // vai para gps_paid_value; gps_value (previsto) não é sobrescrito.
      const { data, error } = await supabase
        .from('contracts')
        .update(validation.payload)
        .eq('id', selectedGps.id)
        .eq('environment', demoMode ? 'test' : 'production')
        .eq('organization_id', activeOrganizationId)
        .select('id')

      if (error) throw error
      if (!data || data.length !== 1) {
        alert('Pagamento não registrado: o contrato não foi encontrado neste ambiente e organização. Nada foi alterado.')
        return
      }

      setIsPaymentModalOpen(false)
      setSelectedGps(null)
      // Refresh data
      fetchGpsData()
    } catch (error) {
      console.error('Error registering payment:', error)
      alert('Erro ao registrar pagamento.')
    }
  }

  const activePrivacyKeys = PRIVACY_KEYS_BY_REPORT[activeReport] ?? []
  const activeValuesVisible = activePrivacyKeys.every(key => isVisible(key))
  const toggleActiveValues = () => {
    const show = !activeValuesVisible
    activePrivacyKeys.forEach(key => {
      if (isVisible(key) !== show) toggleVisibility(key)
    })
  }

  // Exporta exatamente as linhas/colunas exibidas (mesmo filtro da tela).
  const exportActiveReportCsv = () => {
    if (reportRows.length === 0) return
    const columns = reportRows.map(item => getReportColumns(item))
    const headers = columns[0].map(column => column.label)
    const lines = columns.map(row => row.map(column => nodeToText(column.value)))
    const csv = [headers, ...lines]
      .map(line => line.map(value => `"${value.replace(/"/g, '""')}"`).join(';'))
      .join('\r\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `relatorio-${activeReport}-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <DashboardLayout>
      <div className="space-y-4 sm:space-y-6">
        <ModuleHeader 
          icon={BarChart3}
          title="Relatórios" 
          description="Acompanhe métricas e relatórios estratégicos."
        />

        {truncatedReports[activeReport] && (
          <TruncationNotice message={truncationMessage(FINANCIAL_LIST_CAP)} />
        )}

        {reportErrors[activeReport] && (
          <div role="alert" className="rounded-[18px] border border-rose-200 bg-rose-50 p-4 flex items-start gap-3 text-rose-800">
            <AlertCircle className="text-rose-500 shrink-0 mt-0.5" size={20} />
            <div className="min-w-0">
              <p className="text-sm font-bold">Não foi possível carregar este relatório.</p>
              <p className="text-sm mt-0.5 break-words">{reportErrors[activeReport]}</p>
            </div>
          </div>
        )}

        {!isSupabaseConfigured && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-800">
            <AlertCircle className="text-amber-500 shrink-0" size={20} />
            <p className="text-sm">
              <strong>Supabase não configurado:</strong> Configure as variáveis de ambiente no painel do AI Studio para visualizar os dados reais.
            </p>
          </div>
        )}

        {/* Report Selector */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-7">
          <button
            onClick={() => setActiveReport('deadlines')}
            className={`min-h-[44px] p-3 sm:p-4 rounded-[18px] border text-left transition-all ${
              activeReport === 'deadlines'
                ? 'bg-blue-50 border-blue-200 ring-2 ring-blue-500/20'
                : 'bg-white border-[#e3e8f2] hover:border-blue-200 hover:bg-[#f6faff]'
            }`}
          >
            <div className={`grid h-10 w-10 place-items-center rounded-[10px] mb-2 sm:mb-3 ${
              activeReport === 'deadlines' ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              <Clock size={20} />
            </div>
            <h3 className={`text-sm font-bold leading-snug sm:text-base ${activeReport === 'deadlines' ? 'text-blue-900' : 'text-slate-700'}`}>
              Prazos Processuais
            </h3>
            <p className="hidden sm:block text-sm text-slate-500 mt-1">
              Processos próximos do vencimento
            </p>
          </button>

          <button
            onClick={() => setActiveReport('childbirth')}
            className={`min-h-[44px] p-3 sm:p-4 rounded-[18px] border text-left transition-all ${
              activeReport === 'childbirth'
                ? 'bg-[#edf5ff] border-blue-200 ring-2 ring-blue-500/20'
                : 'bg-white border-[#e3e8f2] hover:border-rose-200 hover:bg-[#f6faff]'
            }`}
          >
            <div className={`grid h-10 w-10 place-items-center rounded-[10px] mb-2 sm:mb-3 ${
              activeReport === 'childbirth' ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              <Baby size={20} />
            </div>
            <h3 className={`text-sm font-bold leading-snug sm:text-base ${activeReport === 'childbirth' ? 'text-[#16263f]' : 'text-slate-700'}`}>
              Previsão de Partos
            </h3>
            <p className="hidden sm:block text-sm text-slate-500 mt-1">
              Salário-Maternidade (Financiamento)
            </p>
          </button>

          <button
            onClick={() => setActiveReport('birthdays')}
            className={`min-h-[44px] p-3 sm:p-4 rounded-[18px] border text-left transition-all ${
              activeReport === 'birthdays'
                ? 'bg-[#edf5ff] border-blue-200 ring-2 ring-blue-500/20'
                : 'bg-white border-[#e3e8f2] hover:border-emerald-200 hover:bg-[#f6faff]'
            }`}
          >
            <div className={`grid h-10 w-10 place-items-center rounded-[10px] mb-2 sm:mb-3 ${
              activeReport === 'birthdays' ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              <Gift size={20} />
            </div>
            <h3 className={`text-sm font-bold leading-snug sm:text-base ${activeReport === 'birthdays' ? 'text-[#16263f]' : 'text-slate-700'}`}>
              Aniversariantes
            </h3>
            <p className="hidden sm:block text-sm text-slate-500 mt-1">
              Próximos aniversários de clientes
            </p>
          </button>

          <button
            onClick={() => setActiveReport('commissions')}
            className={`min-h-[44px] p-3 sm:p-4 rounded-[18px] border text-left transition-all ${
              activeReport === 'commissions'
                ? 'bg-[#edf5ff] border-blue-200 ring-2 ring-blue-500/20'
                : 'bg-white border-[#e3e8f2] hover:border-amber-200 hover:bg-[#f6faff]'
            }`}
          >
            <div className={`grid h-10 w-10 place-items-center rounded-[10px] mb-2 sm:mb-3 ${
              activeReport === 'commissions' ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              <Coins size={20} />
            </div>
            <h3 className={`text-sm font-bold leading-snug sm:text-base ${activeReport === 'commissions' ? 'text-[#16263f]' : 'text-slate-700'}`}>
              Comissões
            </h3>
            <p className="hidden sm:block text-sm text-slate-500 mt-1">
              Relatório de comissões por indicador
            </p>
          </button>

          <button
            onClick={() => setActiveReport('gps')}
            className={`min-h-[44px] p-3 sm:p-4 rounded-[18px] border text-left transition-all ${
              activeReport === 'gps'
                ? 'bg-blue-50 border-blue-200 ring-2 ring-blue-500/20'
                : 'bg-white border-[#e3e8f2] hover:border-blue-200 hover:bg-[#f6faff]'
            }`}
          >
            <div className={`grid h-10 w-10 place-items-center rounded-[10px] mb-2 sm:mb-3 ${
              activeReport === 'gps' ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              <Calendar size={20} />
            </div>
            <h3 className={`text-sm font-bold leading-snug sm:text-base ${activeReport === 'gps' ? 'text-blue-900' : 'text-slate-700'}`}>
              Controle de GPS
            </h3>
            <p className="hidden sm:block text-sm text-slate-500 mt-1">
              Vencimentos e pagamentos de GPS
            </p>
          </button>

          <button
            onClick={() => setActiveReport('recebimentos')}
            className={`min-h-[44px] p-3 sm:p-4 rounded-[18px] border text-left transition-all ${
              activeReport === 'recebimentos'
                ? 'bg-[#edf5ff] border-blue-200 ring-2 ring-blue-500/20'
                : 'bg-white border-[#e3e8f2] hover:border-emerald-200 hover:bg-[#f6faff]'
            }`}
          >
            <div className={`grid h-10 w-10 place-items-center rounded-[10px] mb-2 sm:mb-3 ${
              activeReport === 'recebimentos' ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              <Receipt size={20} />
            </div>
            <h3 className={`text-sm font-bold leading-snug sm:text-base ${activeReport === 'recebimentos' ? 'text-[#16263f]' : 'text-slate-700'}`}>
              Recebimentos
            </h3>
            <p className="hidden sm:block text-sm text-slate-500 mt-1">
              Extrato de entradas por período
            </p>
          </button>
          <button
            onClick={() => setActiveReport('a-receber')}
            className={`col-span-2 min-h-[44px] sm:col-span-1 p-3 sm:p-4 rounded-[18px] border text-left transition-all ${
              activeReport === 'a-receber'
                ? 'bg-[#edf5ff] border-blue-200 ring-2 ring-blue-500/20'
                : 'bg-white border-[#e3e8f2] hover:border-amber-200 hover:bg-[#f6faff]'
            }`}
          >
            <div className={`grid h-10 w-10 place-items-center rounded-[10px] mb-2 sm:mb-3 ${
              activeReport === 'a-receber' ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-slate-100 text-slate-500'
            }`}>
              <Coins size={20} />
            </div>
            <h3 className={`text-sm font-bold leading-snug sm:text-base ${activeReport === 'a-receber' ? 'text-[#16263f]' : 'text-slate-700'}`}>
              A Receber
            </h3>
            <p className="hidden sm:block text-sm text-slate-500 mt-1">
              Controle de valores a receber
            </p>
          </button>
        </div>

        <div className={`${SYNAPSE_CARD} overflow-hidden`}>
          <div className="flex flex-col justify-between gap-3 border-b border-[#eef2f9] px-3.5 py-3.5 sm:gap-4 sm:py-4 sm:flex-row sm:items-center sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                {activeReport === 'deadlines' ? <Clock size={20} /> : 
                 activeReport === 'childbirth' ? <Baby size={20} /> :
                 activeReport === 'birthdays' ? <Gift size={20} /> :
                 activeReport === 'gps' ? <Calendar size={20} /> :
                 activeReport === 'recebimentos' ? <Receipt size={20} /> :
                 <Coins size={20} />}
              </div>
              <div>
                <h2 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">
                  {activeReport === 'deadlines' ? 'Relatório de Prazos' : 
                   activeReport === 'childbirth' ? 'Previsão de Partos' :
                   activeReport === 'birthdays' ? 'Relatório de Aniversariantes' :
                   activeReport === 'gps' ? 'Relatório de Controle de GPS' :
                   activeReport === 'recebimentos' ? 'Relatório de Recebimentos' :
                   activeReport === 'a-receber' ? 'Relatório de Contas a Receber' : 'Relatório de Comissões'}
                </h2>
                <p className="text-xs text-slate-500 sm:text-sm">
                  {activeReport === 'deadlines' 
                    ? 'Acompanhamento de vencimentos processuais' 
                    : activeReport === 'childbirth'
                    ? 'Acompanhamento para modalidade Financiamento'
                    : activeReport === 'birthdays'
                    ? 'Acompanhamento de aniversários de clientes'
                    : activeReport === 'gps'
                    ? 'Acompanhamento de vencimentos e pagamentos de GPS'
                    : activeReport === 'recebimentos'
                    ? 'Extrato detalhado de recebimentos e entradas por período'
                    : activeReport === 'a-receber'
                    ? 'Acompanhamento de valores pendentes de recebimento'
                    : 'Acompanhamento de comissões devidas a indicadores'}
                </p>
              </div>
            </div>
            
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              {activePrivacyKeys.length > 0 && (
                <button
                  type="button"
                  onClick={toggleActiveValues}
                  className={`${BTN_OUTLINE} min-h-[44px] sm:min-h-0`}
                  title={activeValuesVisible ? 'Ocultar valores deste relatório' : 'Visualizar valores deste relatório'}
                >
                  {activeValuesVisible ? <EyeOff size={15} /> : <Eye size={15} />}
                  {activeValuesVisible ? 'Ocultar' : 'Visualizar'}
                </button>
              )}
              <button type="button" onClick={() => window.print()} className={`${BTN_OUTLINE} min-h-[44px] sm:min-h-0`} title="Imprimir relatório">
                <Printer size={15} /> Imprimir
              </button>
              <button type="button" onClick={exportActiveReportCsv} className={`${BTN_OUTLINE} min-h-[44px] sm:min-h-0`} title="Exportar relatório em CSV">
                <Download size={15} /> Exportar
              </button>
              <span className="mx-1 hidden h-5 w-px bg-[#e3e8f2] sm:block" />
              {activeReport === 'childbirth' && (
                <div className="ij-tabbar flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-[#e3e8f2] bg-white p-1 shadow-sm">
                  <button
                    onClick={() => setChildbirthFilter('all')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors ${
                      childbirthFilter === 'all' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setChildbirthFilter('financed')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors ${
                      childbirthFilter === 'financed' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Financiado
                  </button>
                  <button
                    onClick={() => setChildbirthFilter('probono')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors ${
                      childbirthFilter === 'probono' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Pro Bono
                  </button>
                </div>
              )}

              {activeReport === 'recebimentos' && (
                <div className="flex flex-wrap items-center gap-2 rounded-[18px] border border-[#e3e8f2] bg-white p-2 shadow-sm w-full sm:w-auto">
                  <div className="flex items-center gap-1 text-xs font-medium text-slate-600 px-1">
                    <span>De:</span>
                    <input
                      type="date"
                      value={recebimentosStartDate}
                      onChange={(e) => setRecebimentosStartDate(e.target.value)}
                      className="min-h-[44px] max-w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-base sm:text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 text-xs font-medium text-slate-600 px-1">
                    <span>Até:</span>
                    <input
                      type="date"
                      value={recebimentosEndDate}
                      onChange={(e) => setRecebimentosEndDate(e.target.value)}
                      className="min-h-[44px] max-w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-base sm:text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 text-xs font-medium text-slate-600 px-1">
                    <span>Conta:</span>
                    <select
                      value={recebimentosAccountFilter}
                      onChange={(e) => setRecebimentosAccountFilter(e.target.value)}
                      className="min-h-[44px] max-w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-base sm:text-xs"
                    >
                      <option value="all">Todas</option>
                      {accountsList.map(acc => (
                        <option key={acc.id} value={acc.id}>{acc.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1 text-xs font-medium text-slate-600 px-1">
                    <span>TAG:</span>
                    <input
                      type="text"
                      placeholder="Filtrar por tag..."
                      value={recebimentosTagFilter}
                      onChange={(e) => setRecebimentosTagFilter(e.target.value)}
                      className="min-h-[44px] w-32 rounded-lg border border-slate-200 bg-white px-2 py-1 text-base sm:w-32 sm:text-xs"
                    />
                  </div>
                </div>
              )}

              {activeReport === 'gps' && (
                <div className="ij-tabbar flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-[#e3e8f2] bg-white p-1 shadow-sm">
                  <button
                    onClick={() => setGpsFilter('all')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      gpsFilter === 'all' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    onClick={() => setGpsFilter('paid')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      gpsFilter === 'paid' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Pagas
                  </button>
                  <button
                    onClick={() => setGpsFilter('unpaid')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      gpsFilter === 'unpaid' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Não Pagas
                  </button>
                  <div className="w-px h-5 bg-slate-200 mx-0.5 hidden sm:block"></div>
                  <button
                    onClick={() => setGpsFilter('financed')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      gpsFilter === 'financed' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Financiados
                  </button>
                  <button
                    onClick={() => setGpsFilter('normal')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      gpsFilter === 'normal' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Normal
                  </button>
                  <button
                    onClick={() => setGpsFilter('divergence')}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                      gpsFilter === 'divergence' 
                        ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                        : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                    }`}
                  >
                    Divergências
                  </button>
                </div>
              )}

              <div className="ij-tabbar flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-[#e3e8f2] bg-white p-1 shadow-sm">
                <button
                  onClick={() => setSortOrder('asc')}
                  className={`flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors ${
                    sortOrder === 'asc' 
                      ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                      : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                  }`}
                >
                  <ArrowUpCircle size={15} />
                  Crescente
                </button>
                <button
                  onClick={() => setSortOrder('desc')}
                  className={`flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors ${
                    sortOrder === 'desc' 
                      ? 'bg-[#edf5ff] text-blue-700 shadow-sm'
                      : 'text-slate-500 hover:bg-[#f6faff] hover:text-slate-700'
                  }`}
                >
                  <ArrowDownCircle size={15} />
                  Decrescente
                </button>
              </div>
            </div>
          </div>

          {activeReport === 'a-receber' && (
            <div className="p-3.5 sm:p-6 pb-2 space-y-3 sm:space-y-4">
              {(() => {
                const { totalPendente, vencendoEsteMes, totalEmAtraso, totalResiduais } = aReceberKpis;

                return (
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
                    {/* Card 1: Total Pendente */}
                    <div className="bg-white min-w-0 p-3 sm:p-5 rounded-[18px] border border-[#e3e8f2] shadow-sm flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-semibold leading-tight text-slate-500 uppercase tracking-wide sm:text-xs sm:tracking-wider block">Total Pendente</span>
                          <button 
                            onClick={(e) => { e.preventDefault(); toggleVisibility('reports_total_pendente'); }} 
                            className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                            title={isVisible('reports_total_pendente') ? "Ocultar valor" : "Mostrar valor"}
                          >
                            {isVisible('reports_total_pendente') ? <Eye size={14} /> : <EyeOff size={14} />}
                          </button>
                        </div>
                        <h3 className="text-[17px] font-extrabold min-[400px]:text-xl sm:text-2xl text-slate-900 truncate leading-none" title={formatCurrency(totalPendente, isVisible('reports_total_pendente'))}>
                          {formatCurrency(totalPendente, isVisible('reports_total_pendente'))}
                        </h3>
                        <span className="text-[11px] text-slate-400 mt-1 block">{aReceberData.length} parcelas em aberto</span>
                      </div>
                      <div className="hidden p-2.5 sm:p-3 rounded-xl min-[420px]:block bg-slate-100 text-slate-700 ml-3 shrink-0">
                        <Coins className="w-5 h-5" />
                      </div>
                    </div>

                    {/* Card 2: Vencendo Este Mês */}
                    <div className="bg-white min-w-0 p-3 sm:p-5 rounded-[18px] border border-blue-100 shadow-sm flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-semibold leading-tight text-blue-600 uppercase tracking-wide sm:text-xs sm:tracking-wider block">Vencendo este mês</span>
                          <button 
                            onClick={(e) => { e.preventDefault(); toggleVisibility('reports_vencendo'); }} 
                            className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                            title={isVisible('reports_vencendo') ? "Ocultar valor" : "Mostrar valor"}
                          >
                            {isVisible('reports_vencendo') ? <Eye size={14} /> : <EyeOff size={14} />}
                          </button>
                        </div>
                        <h3 className="text-[17px] font-extrabold min-[400px]:text-xl sm:text-2xl text-blue-600 truncate leading-none" title={formatCurrency(vencendoEsteMes, isVisible('reports_vencendo'))}>
                          {formatCurrency(vencendoEsteMes, isVisible('reports_vencendo'))}
                        </h3>
                        <span className="text-[11px] text-blue-400 mt-1 block">Previsão corrente</span>
                      </div>
                      <div className="hidden p-2.5 sm:p-3 rounded-xl min-[420px]:block bg-blue-50 text-blue-600 ml-3 shrink-0">
                        <Calendar className="w-5 h-5" />
                      </div>
                    </div>

                    {/* Card 3: Total em Atraso */}
                    <div className="bg-white min-w-0 p-3 sm:p-5 rounded-[18px] border border-rose-100 shadow-sm flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-semibold leading-tight text-rose-500 uppercase tracking-wide sm:text-xs sm:tracking-wider block">Total em Atraso</span>
                          <button 
                            onClick={(e) => { e.preventDefault(); toggleVisibility('reports_atraso'); }} 
                            className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                            title={isVisible('reports_atraso') ? "Ocultar valor" : "Mostrar valor"}
                          >
                            {isVisible('reports_atraso') ? <Eye size={14} /> : <EyeOff size={14} />}
                          </button>
                        </div>
                        <h3 className="text-[17px] font-extrabold min-[400px]:text-xl sm:text-2xl text-rose-600 truncate leading-none" title={formatCurrency(totalEmAtraso, isVisible('reports_atraso'))}>
                          {formatCurrency(totalEmAtraso, isVisible('reports_atraso'))}
                        </h3>
                        <span className="text-[11px] text-rose-400 mt-1 block">Requer cobrança</span>
                      </div>
                      <div className="hidden p-2.5 sm:p-3 rounded-xl min-[420px]:block bg-rose-50 text-rose-600 ml-3 shrink-0">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                    </div>

                    {/* Card 4: Residuais e Parciais */}
                    <div className="bg-white min-w-0 p-3 sm:p-5 rounded-[18px] border border-amber-100 shadow-sm flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-semibold leading-tight text-amber-600 uppercase tracking-wide sm:text-xs sm:tracking-wider block">Saldos Residuais</span>
                          <button 
                            onClick={(e) => { e.preventDefault(); toggleVisibility('reports_residuais'); }} 
                            className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                            title={isVisible('reports_residuais') ? "Ocultar valor" : "Mostrar valor"}
                          >
                            {isVisible('reports_residuais') ? <Eye size={14} /> : <EyeOff size={14} />}
                          </button>
                        </div>
                        <h3 className="text-[17px] font-extrabold min-[400px]:text-xl sm:text-2xl text-amber-600 truncate leading-none" title={formatCurrency(totalResiduais, isVisible('reports_residuais'))}>
                          {formatCurrency(totalResiduais, isVisible('reports_residuais'))}
                        </h3>
                        <span className="text-[11px] text-amber-500 mt-1 block">Pagamentos parciais</span>
                      </div>
                      <div className="hidden p-2.5 sm:p-3 rounded-xl min-[420px]:block bg-amber-50 text-amber-600 ml-3 shrink-0">
                        <Receipt className="w-5 h-5" />
                      </div>
                    </div>
                  </div>
                );
              })()}

              <SubtotalStrip visible={isVisible('reports_total_pendente')} items={[
                { label: 'Honorários', value: serverTotals['a-receber']?.subtotal_honorarios ?? serverTotals['a-receber']?.honorarios ?? 0 },
                { label: 'Reembolso GPS', value: serverTotals['a-receber']?.subtotal_gps ?? serverTotals['a-receber']?.gps ?? 0 },
                { label: 'Despesas financiadas', value: serverTotals['a-receber']?.subtotal_despesas ?? serverTotals['a-receber']?.despesas ?? 0 },
              ]} />

              {/* Barra de filtros */}
              <div className="space-y-3 rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-sm sm:p-4">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                  {/* Search Input */}
                  <div className="relative w-full flex-1 sm:max-w-md">
                    <input
                      type="text"
                      placeholder="Pesquisar por cliente ou nº do processo..."
                      value={aReceberSearch}
                      onChange={(e) => setAReceberSearch(e.target.value)}
                      className="w-full bg-white border border-slate-200 min-h-[44px] px-4 py-2.5 pl-9 rounded-xl text-base font-medium sm:text-xs text-slate-800 placeholder-slate-400 focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 outline-none shadow-2xs"
                    />
                    <svg className="w-4 h-4 text-slate-400 absolute left-3 top-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>

                  {/* Toggle All Periods */}
                  <div className="flex min-h-[44px] items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-2xs">
                    <label className="relative flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 select-none">
                      <input
                        type="checkbox"
                        checked={aReceberShowAllPeriods}
                        onChange={(e) => setAReceberShowAllPeriods(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 cursor-pointer"
                      />
                      <span>Exibir Todos os Períodos (Passados e Futuros)</span>
                    </label>
                  </div>
                </div>

                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 pt-2 border-t border-slate-200/60">
                  {/* Period Filters (Conditional) */}
                  {!aReceberShowAllPeriods ? (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <div className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 px-3 py-2 rounded-xl shadow-2xs">
                        <span className="text-slate-400 uppercase tracking-wider text-[10px] shrink-0">Início:</span>
                        <input
                          type="date"
                          value={aReceberStartDate}
                          onChange={(e) => setAReceberStartDate(e.target.value)}
                          className="min-w-0 flex-1 bg-transparent border-0 p-0 text-base font-semibold text-slate-800 sm:text-xs focus:ring-0 outline-none w-full sm:w-28 sm:flex-none cursor-pointer"
                        />
                      </div>
                      <div className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 px-3 py-2 rounded-xl shadow-2xs">
                        <span className="text-slate-400 uppercase tracking-wider text-[10px] shrink-0">Fim:</span>
                        <input
                          type="date"
                          value={aReceberEndDate}
                          onChange={(e) => setAReceberEndDate(e.target.value)}
                          className="min-w-0 flex-1 bg-transparent border-0 p-0 text-base font-semibold text-slate-800 sm:text-xs focus:ring-0 outline-none w-full sm:w-28 sm:flex-none cursor-pointer"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-emerald-600 font-semibold flex items-center gap-1.5 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-100">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                      Exibindo todos os registros em aberto e residuais sem restrição de datas.
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 justify-end">
                    {/* Status Filter Buttons */}
                    <div className="ij-tabbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                      <button
                        onClick={() => setAReceberStatusFilter('all')}
                        className={(aReceberStatusFilter === 'all' ? BTN_CHIP_ACTIVE : BTN_CHIP) + ' min-h-[44px] shrink-0 sm:min-h-0'}
                      >
                        Todas
                      </button>
                      <button
                        onClick={() => setAReceberStatusFilter('pending')}
                        className={(aReceberStatusFilter === 'pending' ? BTN_CHIP_ACTIVE : BTN_CHIP) + ' min-h-[44px] shrink-0 sm:min-h-0'}
                      >
                        A Vencer
                      </button>
                      <button
                        onClick={() => setAReceberStatusFilter('overdue')}
                        className={(aReceberStatusFilter === 'overdue' ? BTN_CHIP_ACTIVE : BTN_CHIP) + ' min-h-[44px] shrink-0 sm:min-h-0'}
                      >
                        Atrasadas
                      </button>
                    </div>

                    {/* Tag Filter Input */}
                    <div className="flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 px-3 py-2 rounded-xl shadow-2xs w-full sm:w-48">
                      <span className="text-slate-400 uppercase tracking-wider text-[10px] shrink-0">TAG:</span>
                      <input
                        type="text"
                        placeholder="Filtrar por tag..."
                        value={aReceberTagFilter}
                        onChange={(e) => setAReceberTagFilter(e.target.value)}
                        className="min-w-0 flex-1 bg-transparent border-0 p-0 text-base text-slate-700 sm:text-xs focus:ring-0 outline-none w-full font-medium"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeReport === 'recebimentos' && (
            <div className="p-3.5 sm:p-6 pb-2">
              <div className="grid grid-cols-2 gap-2.5 sm:gap-4 max-w-3xl">
                <div className="bg-white min-w-0 p-3 sm:p-5 rounded-[18px] shadow-sm border border-[#e3e8f2] flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1 sm:text-xs sm:tracking-wider">Total Recebido no Período</div>
                    <div className="text-[17px] font-bold leading-tight min-[400px]:text-xl sm:text-2xl text-emerald-600">
                      {formatCurrency(serverTotals['recebimentos']?.total_amount ?? recebimentosData.reduce((acc, item) => acc + item.amount, 0), isVisible('reports_recebimentos'))}
                    </div>
                  </div>
                  <div className="hidden w-11 h-11 sm:w-12 sm:h-12 bg-emerald-50 min-[420px]:flex text-emerald-600 rounded-xl items-center justify-center shrink-0">
                    <Receipt size={22} />
                  </div>
                </div>
                <div className="bg-white min-w-0 p-3 sm:p-5 rounded-[18px] shadow-sm border border-[#e3e8f2] flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1 sm:text-xs sm:tracking-wider">Total de Lançamentos</div>
                    <div className="text-[17px] font-bold leading-tight min-[400px]:text-xl sm:text-2xl text-slate-900">
                      {recebimentosData.length}
                    </div>
                  </div>
                  <div className="hidden w-11 h-11 sm:w-12 sm:h-12 bg-blue-50 min-[420px]:flex text-blue-600 rounded-xl items-center justify-center shrink-0">
                    <BarChart3 size={22} />
                  </div>
                </div>
              </div>
              <div className="mt-4">
                <SubtotalStrip visible={isVisible('reports_recebimentos')} items={[
                  { label: 'Honorários', value: serverTotals['recebimentos']?.subtotal_honorarios ?? serverTotals['recebimentos']?.honorarios ?? 0 },
                  { label: 'Reembolso GPS', value: serverTotals['recebimentos']?.subtotal_gps ?? serverTotals['recebimentos']?.gps ?? 0 },
                  { label: 'Despesas financiadas', value: serverTotals['recebimentos']?.subtotal_despesas ?? serverTotals['recebimentos']?.despesas ?? 0 },
                ]} />
              </div>
            </div>
          )}

          {activeReport === 'gps' && (
            (() => {
              return (
                <div className="p-3.5 sm:p-6 pb-2">
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3">
                    {[
                      { title: 'Total Pendente', value: gpsKpis.totalPendente, color: '#2563eb', active: true },
                      { title: 'Total Pago', value: gpsKpis.totalPago, color: '#10b981', active: false },
                      { title: 'Total Geral', value: gpsKpis.totalGeral, color: '#06b6d4', active: false }
                    ].map((item, index) => (
                      <div key={index} className={`bg-white min-w-0 p-3 rounded-[18px] shadow-sm border last:col-span-2 sm:p-4 lg:last:col-span-1 ${item.active ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200'} flex items-center justify-between`}>
                        <div className="flex min-w-0 flex-col">
                          <div className="text-xs font-medium text-slate-500 mb-1">{item.title}</div>
                          <div className="truncate text-base font-bold text-slate-900 sm:text-xl">{formatCurrency(item.value, isVisible('reports_gps'))}</div>
                        </div>
                        <div className="h-11 min-h-11 w-11 min-w-0 shrink-0 sm:h-12 sm:min-h-12 sm:w-12">
                          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 44, height: 44 }}>
                            <PieChart>
                              <Pie
                                data={[{ value: item.value }, { value: Math.max(0, gpsKpis.totalGps - item.value) }]}
                                innerRadius={15}
                                outerRadius={19}
                                paddingAngle={0}
                                dataKey="value"
                                stroke="none"
                              >
                                <Cell fill={item.color} />
                                <Cell fill="#e2e8f0" />
                              </Pie>
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 space-y-2">
                    <SubtotalStrip visible={isVisible('reports_gps')} items={[
                      { label: 'Despesas pendentes', value: serverTotals['gps']?.despesas_pendente ?? 0 },
                      { label: 'Despesas reembolsadas', value: serverTotals['gps']?.despesas_reembolsado ?? 0 },
                      { label: 'Despesas total', value: serverTotals['gps']?.despesas_total ?? 0 },
                    ]} />
                    <SubtotalStrip visible={isVisible('reports_gps')} items={[
                      { label: 'GPS', value: serverTotals['gps']?.despesa_gps_pendente ?? 0 },
                      { label: 'Autenticação', value: serverTotals['gps']?.despesa_autenticacao_pendente ?? 0 },
                      { label: 'Xerox', value: serverTotals['gps']?.despesa_xerox_pendente ?? 0 },
                      { label: 'Deslocamento', value: serverTotals['gps']?.despesa_deslocamento_pendente ?? 0 },
                      { label: 'Combustível', value: serverTotals['gps']?.despesa_combustivel_pendente ?? 0 },
                      { label: 'Extrajudicial', value: serverTotals['gps']?.despesa_extrajudicial_pendente ?? 0 },
                      { label: 'Outra', value: serverTotals['gps']?.despesa_outra_pendente ?? 0 },
                    ]} />
                  </div>
                </div>
              );
            })()
          )}

          {activeReport === 'commissions' && serverTotals['commissions'] && (
            <div className="px-3.5 sm:px-6 pb-2">
              <SubtotalStrip visible={isVisible('reports_commissions')} items={[
                { label: 'Comissão total', value: serverTotals['commissions']?.total_comissao ?? 0 },
                { label: 'Pago', value: serverTotals['commissions']?.total_pago ?? 0 },
                { label: 'Pendente', value: serverTotals['commissions']?.total_pendente ?? 0 },
              ]} />
            </div>
          )}

          <div className="ij-table-wrap syn-scroll overflow-x-auto">
            <table className="hidden w-full border-collapse text-left lg:table">
              <thead>
                <tr className="bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb] border-b border-[#dfe8f3]">
                  {activeReport === 'gps' ? (
                    <>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider w-1/4">Cliente</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider w-1/6">Data Parto</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider w-1/6">Req. INSS</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider w-1/12">Status</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider w-1/12">Previsão</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider w-1/12">Pagto</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right w-1/6">Valor Previsto</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right w-1/6">Valor Pago</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right w-1/6">Diferença</th>
                    </>
                  ) : activeReport === 'recebimentos' ? (
                    <>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Data do Recebimento</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Cliente / Parte</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Tipo</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Descrição / Título</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Conta Creditada</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Categoria</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Valor Recebido</th>
                    </>
                  ) : activeReport === 'deadlines' ? (
                    <>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Processo</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Cliente</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Descrição</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Data do Prazo</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Dias Restantes</th>
                    </>
                  ) : activeReport === 'a-receber' ? (
                    <>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Data Venc.</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Cliente / Contrato</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Processo</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Tipo</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">TAGs</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Valor</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Ações</th>
                    </>
                  ) : activeReport === 'childbirth' ? (
                    <>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Cliente</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Modalidade</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">CPF</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">WhatsApp</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Previsão Parto</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Data Parto</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Dias Faltantes</th>
                    </>
                  ) : activeReport === 'birthdays' ? (
                    <>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Cliente</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">CPF</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">WhatsApp</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Data de Nasc.</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Idade</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Dias Faltantes</th>
                    </>
                  ) : (
                    <>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Indicador</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Cliente / Produto</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Valor Contrato</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Base Comissão</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">%</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Comissão</th>
                      <th className="p-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Status</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody key={`${activeReport}-${demoMode ? 'test' : 'production'}-${activeOrganizationId || 'sem-org'}`} className="divide-y divide-[#e8eef5]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center">
                      <div className="inline-block w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                      <p className="text-sm text-slate-500 mt-2">Carregando relatório...</p>
                    </td>
                  </tr>
                ) : reportRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-10 text-center">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-[#c9d8ec] bg-[#f6faff] text-blue-600"><BarChart3 size={20} /></div>
                      <p className="mt-3 text-sm font-bold text-[#16263f]">Nenhum registro neste relatório</p>
                      <p className="mt-1 text-xs text-[#6f83a0]">Ajuste os filtros ou o período para ver outros registros.</p>
                    </td>
                  </tr>
                ) : (
                  reportRows.map((item: any, index: number) => {
                    const columns = getReportColumns(item)
                    return (
                      <motion.tr
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.15 }}
                        key={reportRowKey(activeReport, item, index)}
                        className={cn(
                          "hover:bg-[#f6faff] transition-colors",
                          (activeReport === 'childbirth' && item.status?.toLowerCase().trim() === 'cancelado') ||
                          (activeReport === 'gps' && item.status?.toLowerCase().trim() === 'cancelado') ||
                          (activeReport === 'commissions' && item.status?.toLowerCase().trim() === 'cancelado')
                            ? "opacity-60 line-through text-slate-400" : ""
                        )}
                      >
                        {columns.map((column) => (
                          <td key={column.key} className={cn("p-4", column.cellClassName)}>{column.value}</td>
                        ))}
                      </motion.tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
          {/* Mobile Card View */}
          <div className="divide-y divide-[#e8eef5] lg:hidden">
            {loading ? (
              <div className="p-6 text-center sm:p-8">
                <div className="inline-block w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-sm text-slate-500 mt-2">Carregando relatório...</p>
              </div>
            ) : reportRows.length === 0 ? (
              <div className="p-6 text-center sm:p-10">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-dashed border-[#c9d8ec] bg-[#f6faff] text-blue-600"><BarChart3 size={20} /></div>
                <p className="mt-3 text-sm font-bold text-[#16263f]">Nenhum registro neste relatório</p>
                <p className="mt-1 text-xs text-[#6f83a0]">Ajuste os filtros ou o período para ver outros registros.</p>
              </div>
            ) : (
              reportRows.map((item: any, index: number) => (
                <div key={reportRowKey(activeReport, item, index)} className="grid grid-cols-2 gap-x-3 gap-y-3 p-3.5 transition-colors hover:bg-[#f6faff] sm:p-4">
                  {getReportColumns(item).map((column) => (
                    <ReportCardField key={column.key} label={column.label} value={column.value} />
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
        {/* Modal para Registro de Pagamento */}
        <Modal
          isOpen={isPaymentModalOpen}
          onClose={() => setIsPaymentModalOpen(false)}
          title="Confirmar Registro de Pagamento"
        >
          {selectedGps && (
            <div className="space-y-4">
              <div className="p-3.5 bg-slate-50 rounded-xl space-y-2 sm:p-4">
                <p className="text-sm text-slate-600"><strong>Cliente:</strong> {selectedGps.clientName}</p>
                <p className="text-sm text-slate-600"><strong>Previsão:</strong> {formatDate(selectedGps.gps_forecast_date)}</p>
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Valor da GPS (R$)</label>
                <CurrencyInput
                  value={paymentValue}
                  onChange={setPaymentValue}
                  className="min-h-[44px] w-full px-3 py-2 border border-slate-300 rounded-lg text-base focus:ring-2 focus:ring-blue-500 sm:text-sm"
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Data do Pagamento</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="min-h-[44px] w-full px-3 py-2 border border-slate-300 rounded-lg text-base focus:ring-2 focus:ring-blue-500 sm:text-sm"
                />
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  onClick={() => setIsPaymentModalOpen(false)}
                  className={`${BTN_SECONDARY_SM} min-h-[44px] w-full sm:min-h-0 sm:w-auto`}
                >
                  Cancelar
                </button>
                <BtnAcao
                  slug="contracts.update"
                  type="button"
                  onClick={handleRegisterPayment}
                  className={`${BTN_PRIMARY} min-h-[44px] w-full sm:min-h-0 sm:w-auto`}
                >
                  Confirmar Pagamento
                </BtnAcao>
              </div>
            </div>
          )}
        </Modal>

      </div>
    </DashboardLayout>
  )
}

export default function RelatoriosPage() {
  return (
    <Suspense fallback={
      <DashboardLayout>
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
        </div>
      </DashboardLayout>
    }>
      <RelatoriosPageContent />
    </Suspense>
  )
}