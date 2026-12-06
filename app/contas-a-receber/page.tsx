'use client'

import React, { useState, useEffect } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { Modal } from '@/components/Modal'
import { KPICard } from '@/components/ui/KPICard'
import { DollarSign, Search, Calendar, CalendarClock, CheckCircle2, Clock, AlertCircle, Plus, Receipt, Download, FileText, History, Eye, EyeOff, ArrowUp, ArrowDown, ChevronsUpDown, Layers, RotateCcw, GitMerge, Printer, X, Check } from 'lucide-react'
import { motion } from 'motion/react'
import { useAuth } from '@/lib/auth'
import { supabase, processContractCancellation } from '@/lib/supabase'
import { formatCurrency, formatDate, getRowColor, cn, getTodayBR, isContractQuitado, normalizeSearchText, formatInstallmentStatus } from '@/lib/utils'
import { filterEffectiveReceipts } from '@/lib/payments'
import { toast } from 'react-hot-toast'
import { CurrencyInput } from '@/components/CurrencyInput'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { ContractStatementModal } from '@/components/contas-a-receber/ContractStatementModal'
import { ContractNumberBadge } from '@/components/ui/ContractNumberBadge'
import { BtnAcao } from '@/components/BtnAcao'
import { ReverseInstallmentModal } from '@/components/contas-a-receber/ReverseInstallmentModal'
import { ReceiveInstallmentModal, type LastPaymentSelection } from '@/components/contas-a-receber/ReceiveInstallmentModal'
import { ReceiptModal } from '@/components/receipts/ReceiptModal'
import type { ReceiptData } from '@/lib/receipt'
import { groupReceivables, type StatusGroupKey } from './_lib/receivableGrouping'

const PAYMENT_METHODS = [
  'Dinheiro',
  'PIX',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Transferência',
  'Boleto',
  'Cheque',
  'Outro',
] as const

const SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

const FormSection = ({
  title,
  icon,
  children,
}: {
  title: string
  icon: React.ReactNode
  children: React.ReactNode
}) => (
  <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
    <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
      <span className={SECTION_ICON}>{icon}</span>
      <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
    </div>
    <div className="space-y-4">{children}</div>
  </section>
)

// Cores de situação preservadas do sistema, agora em pills com dot.
const STATUS_TONES: Record<string, { pill: string; dot: string }> = {
  normal: { pill: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  aberto: { pill: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  aberta: { pill: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  parcial: { pill: 'border-cyan-200 bg-cyan-50 text-cyan-700', dot: 'bg-cyan-500' },
  quitado: { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  quitada: { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  pago: { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  paga: { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  cancelado: { pill: 'border-rose-200 bg-rose-100 text-rose-700', dot: 'bg-rose-400' },
  cancelada: { pill: 'border-rose-200 bg-rose-100 text-rose-700', dot: 'bg-rose-400' },
  prorrogado: { pill: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  prorrogada: { pill: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  atrasado: { pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  atrasada: { pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  estornado: { pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  estornada: { pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  'pro bono': { pill: 'border-violet-200 bg-violet-50 text-violet-700', dot: 'bg-violet-500' },
  financiado: { pill: 'border-cyan-200 bg-cyan-50 text-cyan-700', dot: 'bg-cyan-500' },
  reabsorvida: { pill: 'border-slate-200 bg-slate-50 text-slate-500', dot: 'bg-slate-400' },
}

const DEFAULT_STATUS_TONE = {
  pill: 'border-slate-200 bg-slate-50 text-slate-600',
  dot: 'bg-slate-400',
}

function getStatusTone(status?: string | null) {
  const key = String(status ?? '').trim().toLowerCase()
  return STATUS_TONES[key] ?? DEFAULT_STATUS_TONE
}

function StatusPill({
  status,
  label,
  muted = false,
}: {
  status?: string | null
  label?: string
  muted?: boolean
}) {
  const tone = getStatusTone(status)
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold',
        tone.pill,
        muted && 'line-through opacity-60'
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', tone.dot)} />
      {label ?? status ?? '-'}
    </span>
  )
}

function SortIcon({ columnKey, sortConfig }: { columnKey: string, sortConfig: { key: string | null, direction: 'asc' | 'desc' } | null }) {
  if (sortConfig?.key !== columnKey) return <ChevronsUpDown size={13} className="ml-1 inline text-slate-300" />;
  return sortConfig.direction === 'asc'
    ? <ArrowUp size={13} className="ml-1 inline text-blue-600" />
    : <ArrowDown size={13} className="ml-1 inline text-blue-600" />;
}

// Preferencia do modulo (nao por cliente): a chave de detalhe permanece ligada
// entre visitas e sessoes do usuario.
const DETAIL_PREF_KEY = 'ij:contas-a-receber:detail'
function readDetailPref(): boolean {
  try {
    return window.localStorage.getItem(DETAIL_PREF_KEY) === '1'
  } catch {
    return false
  }
}
function writeDetailPref(value: boolean) {
  try {
    window.localStorage.setItem(DETAIL_PREF_KEY, value ? '1' : '0')
  } catch {
    /* armazenamento indisponivel: segue sem persistir */
  }
}

// Chave de detalhe da parcela: ligada mostra o painel lateral (ou bloco abaixo
// da lista no mobile), desligada o esconde. Área de toque mínima de 44px.
function DetailSwitch({
  checked,
  onToggle,
  label,
  className,
}: {
  checked: boolean
  onToggle: () => void
  label: string
  className?: string
}) {
  return (
    <BtnAcao
      slug="receivables.read"
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`Detalhe da parcela ${label}`}
      onClick={onToggle}
      className={cn(
        'inline-flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium uppercase tracking-wider transition-colors',
        checked ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800',
        className
      )}
    >
      <span>Detalhe</span>
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-blue-600' : 'bg-slate-300'
        )}
      >
        <span
          className={cn(
            'absolute h-5 w-5 rounded-full bg-white shadow-sm transition-all',
            checked ? 'left-[22px]' : 'left-0.5'
          )}
        />
      </span>
    </BtnAcao>
  )
}

export default function ContasAReceberPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const [contracts, setContracts] = useState<any[]>([])
  const [selectedContract, setSelectedContract] = useState<any>(null)
  // Reutiliza o mesmo tipo de `installments` (any): parcela selecionada no painel inline.
  const [selectedReceivable, setSelectedReceivable] = useState<any>(null)
  const [installments, setInstallments] = useState<any[]>([])
  const [bankAccounts, setBankAccounts] = useState<any[]>([])
  const [financialCategories, setFinancialCategories] = useState<any[]>([])
  const [receivedThisMonth, setReceivedThisMonth] = useState(0)
  const [forecast30d, setForecast30d] = useState(0)
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedInstallments, setSelectedInstallments] = useState<number[]>([])
  const [receiveModalOpen, setReceiveModalOpen] = useState(false)
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [receiptInitialKind, setReceiptInitialKind] = useState<'parcela' | 'titulo'>('parcela')
  const [receiptParcelaData, setReceiptParcelaData] = useState<ReceiptData | null>(null)
  const [receiptTituloData, setReceiptTituloData] = useState<ReceiptData | null>(null)
  const [prorogueModalOpen, setProrogueModalOpen] = useState(false)
  const [reverseModalOpen, setReverseModalOpen] = useState(false)
  const [collapseMode, setCollapseMode] = useState(false)
  const [collapseCount, setCollapseCount] = useState(0)
  const [statementModalOpen, setStatementModalOpen] = useState(false)
  const [adjustModalOpen, setAdjustModalOpen] = useState(false)
  const [reverseOpenToken, setReverseOpenToken] = useState(0)
  const [activeInstallment, setActiveInstallment] = useState<any>(null)
  const [lastPayment, setLastPayment] = useState<LastPaymentSelection>({ account: '', category: '', method: '' })
  const [receiveOpenToken, setReceiveOpenToken] = useState(0)
  const [batchPaymentModalOpen, setBatchPaymentModalOpen] = useState(false)
  const [batchAccount, setBatchAccount] = useState('')
  const [batchCategory, setBatchCategory] = useState('')
  const [batchMethod, setBatchMethod] = useState('')
  const [batchQueue, setBatchQueue] = useState<number[]>([])
  const [batchStep, setBatchStep] = useState(0)
  const [batchAmount, setBatchAmount] = useState(0)
  const [batchDescription, setBatchDescription] = useState('')
  const [batchProcessing, setBatchProcessing] = useState(false)
  const [batchSuccessCount, setBatchSuccessCount] = useState(0)
  const [batchErrorCount, setBatchErrorCount] = useState(0)
  const batchProcessingRef = React.useRef(false)
  const [prorogueDate, setProrogueDate] = useState('')
  const [adjustDate, setAdjustDate] = useState('')
  const [adjustReason, setAdjustReason] = useState('')
  const [adjustNotes, setAdjustNotes] = useState('')
  const [filterType, setFilterType] = useState('Todos') // 'Todos', 'Abertos', 'Quitados', 'Atrasados', 'Vence Hoje'
  const [groupByStatus, setGroupByStatus] = useState(true)
  const { user } = useAuth()
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null);

  const handleSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const todayBR = getTodayBR()

  // A Receber sempre derivado de valor do contrato - recebido. Evita usar o
  // campo gravado, que pode ficar desatualizado em cadeias legadas.
  const getContractReceivable = (c: any) =>
    Math.max(0, Number(c?.contract_value || 0) - Number(c?.amount_received || 0))

  const sortedContracts = React.useMemo(() => {
    let sortableContracts = [...contracts];
    // Sem coluna escolhida, o padrão visual é o vencimento mais próximo.
    if (sortConfig === null) {
      return sortableContracts.sort((a, b) =>
        String(a.next_due_date || '9999-12-31').localeCompare(String(b.next_due_date || '9999-12-31'))
      )
    }
    if (sortConfig !== null) {
      sortableContracts.sort((a, b) => {
        let aValue = a[sortConfig.key];
        let bValue = b[sortConfig.key];

        // Handle specific fields
        if (sortConfig.key === 'client_name') {
          aValue = a.client_name || '';
          bValue = b.client_name || '';
        } else if (sortConfig.key === 'contract_value') {
          aValue = Number(a.contract_value || 0);
          bValue = Number(b.contract_value || 0);
        } else if (sortConfig.key === 'amount_received') {
          aValue = Number(a.amount_received || 0);
          bValue = Number(b.amount_received || 0);
        } else if (sortConfig.key === 'amount_to_receive') {
          aValue = getContractReceivable(a);
          bValue = getContractReceivable(b);
        } else if (sortConfig.key === 'next_due_date') {
          aValue = a.next_due_date || '';
          bValue = b.next_due_date || '';
        } else if (sortConfig.key === 'contract_status') {
          aValue = a.contract_status || '';
          bValue = b.contract_status || '';
        }

        if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return sortableContracts;
  }, [contracts, sortConfig]);

  const exportToCSV = () => {
    const dataToExport = !selectedContract ? contracts : installments;
    if (dataToExport.length === 0) {
      toast.error('Não há dados para exportar');
      return;
    }

    const headers = !selectedContract 
      ? ['Cliente', 'Processo', 'Valor Contrato', 'Recebido', 'A Receber', 'Próx. Vencimento', 'Situação']
      : ['Parcela', 'Vencimento', 'Valor', 'Pago', 'Saldo', 'Status'];

    const rows = !selectedContract
      ? dataToExport.map(c => [
          `"${c.client_name || ''}"`,
          `"${c.processNumber || ''}"`,
          c.contract_value || 0,
          c.amount_received || 0,
          getContractReceivable(c),
          c.next_due_date ? formatDate(c.next_due_date) : '',
          c.contract_status || ''
        ])
      : dataToExport.map(i => [
          i.installmentNumber,
          formatDate(i.dueDate),
          i.amount || 0,
          i.amountPaid || 0,
          (i.amount || 0) - (i.amountPaid || 0),
          i.status || ''
        ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(r => r.join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `exportacao_contas_receber_${new Date().getTime()}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const cancelContract = async () => {
    if (!selectedContract) return;

    const reason = prompt('Motivo do cancelamento:');
    if (!reason) return;

    setLoading(true);
    try {
      if (!user?.id) {
        toast.error('Usuário não autenticado');
        setLoading(false);
        return;
      }

      await processContractCancellation(
        Number(selectedContract?.id),
        reason,
        user.id
      );

      toast.success('Contrato cancelado com sucesso!');
      setSelectedContract(null);
      fetchContracts();
    } catch (error: any) {
      toast.error(error.message || 'Erro ao cancelar contrato');
      console.error('Full error:', error);
    } finally {
      setLoading(false);
    }
  };

  const batchSaldo = (installment: any) =>
    Number(installment?.amount || 0) - Number(installment?.amountPaid || 0)

  const openBatchWizard = () => {
    const eligible = selectedInstallments
      .map(id => installments.find(i => i.id === id))
      .filter((i): i is any => Boolean(i) && isBatchEligible(i.status))

    if (eligible.length === 0) {
      toast.error('Selecione ao menos uma parcela com saldo em aberto.')
      return
    }

    setBatchQueue(eligible.map(i => i.id))
    setBatchStep(0)
    setBatchSuccessCount(0)
    setBatchErrorCount(0)
    setBatchProcessing(false)
    setBatchAmount(batchSaldo(eligible[0]))
    setBatchDescription('')
    setBatchAccount(lastPayment.account || '')
    setBatchCategory(lastPayment.category || '')
    setBatchMethod(lastPayment.method || '')
    setBatchPaymentModalOpen(true)
  }

  const closeBatchWizard = (force = false) => {
    if (batchProcessing && !force) return

    if (!force && batchSuccessCount > 0) {
      const confirmClose = window.confirm(
        `${batchSuccessCount} parcela(s) já foram recebidas. Fechar o restante?`
      )
      if (!confirmClose) return
    }

    setBatchPaymentModalOpen(false)
    setBatchQueue([])
    setBatchStep(0)
    setBatchSuccessCount(0)
    setBatchErrorCount(0)
    setSelectedInstallments([])

    if (selectedContract?.id) fetchInstallmentsForContract(selectedContract.id)
    fetchContracts()
    fetchDashboardMetrics()
  }

  const handleBatchConfirm = async () => {
    if (!user || batchProcessingRef.current) return

    const current = installments.find(i => i.id === batchQueue[batchStep])
    if (!current) return

    if (!batchAccount || !batchCategory || !batchMethod) {
      toast.error('Selecione a conta, a categoria e a forma de pagamento.')
      return
    }

    const valor = Number(batchAmount || 0)

    if (valor <= 0) {
      toast.error('Informe um valor maior que zero.')
      return
    }

    batchProcessingRef.current = true
    setBatchProcessing(true)
    try {
      const { error } = await supabase.rpc('rpc_receber_parcela_com_metodo', {
        p_installment_id: current.id,
        p_amount_paid: valor,
        p_date: getTodayBR(),
        p_description:
          batchDescription ||
          `Recebimento em lote - parcela ${getInstallmentLabel(current)}`,
        p_account_id: batchAccount,
        p_category_id: batchCategory,
        p_payment_method: batchMethod,
        p_user_id: user.id,
        p_interest: 0,
        p_fine: 0,
      })

      if (error) throw error

      const nextSuccess = batchSuccessCount + 1
      setBatchSuccessCount(nextSuccess)
      // Guarda a última escolha para pré-preencher as próximas parcelas.
      setLastPayment({ account: batchAccount, category: batchCategory, method: batchMethod })

      if (batchStep + 1 >= batchQueue.length) {
        toast.success(`${nextSuccess} parcela(s) recebida(s) com sucesso!`)
        closeBatchWizard(true)
      } else {
        const next = installments.find(i => i.id === batchQueue[batchStep + 1])
        setBatchStep(step => step + 1)
        setBatchAmount(batchSaldo(next))
        setBatchDescription('')
      }
    } catch (err: any) {
      console.error(`Erro ao receber parcela ${current.id}:`, err)
      setBatchErrorCount(count => count + 1)
      toast.error(err?.message || 'Erro ao receber esta parcela.')
    } finally {
      batchProcessingRef.current = false
      setBatchProcessing(false)
    }
  };

  const openReceiveModal = (inst: any) => {
    setActiveInstallment(inst)
    setReceiveOpenToken(token => token + 1)
    setReceiveModalOpen(true)
  }

  const openProrogueModal = (inst: any) => {
    setActiveInstallment(inst)
    setProrogueDate(inst.dueDate ? String(inst.dueDate).split('T')[0] : '')
    setProrogueModalOpen(true)
  }

  const openAdjustModal = (inst: any) => {
    setActiveInstallment(inst)
    setAdjustDate(inst.dueDate ? String(inst.dueDate).split('T')[0] : '')
    setAdjustReason(inst.due_date_reason || '')
    setAdjustNotes('')
    setAdjustModalOpen(true)
  }

  const openReverseModal = (inst: any) => {
    // Parcela com filha não pode ser estornada isolada: o saldo ficaria órfão.
    if (getChildren(inst).length > 0 && !canCollapse(inst)) {
      toast.error('Estorne as subparcelas com valor pago antes de desfazer o desdobramento')
      return
    }
    setActiveInstallment(inst)
    setCollapseMode(false)
    setReverseOpenToken(token => token + 1)
    setReverseModalOpen(true)
  }

  const openCollapseModal = (inst: any) => {
    setActiveInstallment(inst)
    setCollapseCount(getActiveDescendants(inst).length)
    setCollapseMode(true)
    setReverseOpenToken(token => token + 1)
    setReverseModalOpen(true)
  }

  const toggleSelection = (id: number) => {
    setSelectedInstallments(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    )
  }

  // Somente parcelas com saldo em aberto entram no recebimento em lote.
  // Estornado continua elegível: o estorno desfaz o recebimento e devolve o
  // título à condição de devedor (decisão de 26/11/2026).
  const isBatchEligible = (status?: string) =>
    !['quitado', 'cancelada', 'cancelado']
      .includes((status || '').toLowerCase())

  // Regras compartilhadas entre a tabela (desktop) e os cards (mobile).
  const getContractRowStatus = (c: any) => {
    let rowStatus = c.contract_status || 'Normal'
    if (rowStatus === 'Aberto') rowStatus = 'Normal'

    if (rowStatus !== 'Cancelado' && rowStatus !== 'Estornado' && rowStatus !== 'Prorrogado' && rowStatus !== 'Parcial') {
      if (c.contracts?.isProBono) rowStatus = 'Pro Bono'
      else if (rowStatus === 'Quitado') rowStatus = 'Quitado'
      else if (c.contracts?.isFinanced) rowStatus = 'Financiado'
      else rowStatus = 'Normal'
    }
    return rowStatus
  }

  const filteredContracts = React.useMemo(() => {
    const normalizedSearch = normalizeSearchText(searchTerm)
    return sortedContracts.filter(c => {
      const matchesSearch = !normalizedSearch ||
        normalizeSearchText(c.processNumber).includes(normalizedSearch) ||
        normalizeSearchText(c.client_name).includes(normalizedSearch)
      if (!matchesSearch) return false
      if (filterType === 'Abertos') return c.contract_status !== 'Quitado' && c.contract_status !== 'Cancelado'
      if (filterType === 'Quitados') return c.contract_status === 'Quitado'
      if (filterType === 'Atrasados') return Number(c.overdue_amount || 0) > 0 && c.contract_status !== 'Quitado' && c.contract_status !== 'Cancelado'
      if (filterType === 'Vence Hoje') return c.next_due_date && c.next_due_date === todayBR && c.contract_status !== 'Quitado' && c.contract_status !== 'Cancelado'
      return true
    })
  }, [sortedContracts, searchTerm, filterType, todayBR])

  // Comparador das colunas usado apenas para ordenar dentro dos grupos.
  const receivableComparator = React.useMemo(() => {
    if (!sortConfig) return null
    const direction = sortConfig.direction === 'asc' ? 1 : -1
    const readValue = (row: any) => {
      switch (sortConfig.key) {
        case 'client_name': return row.client_name || ''
        case 'contract_value': return Number(row.contract_value || 0)
        case 'amount_received': return Number(row.amount_received || 0)
        case 'amount_to_receive': return getContractReceivable(row)
        case 'next_due_date': return row.next_due_date || ''
        case 'contract_status': return row.contract_status || ''
        default: return row[sortConfig.key]
      }
    }
    return (a: any, b: any) => {
      const valueA = readValue(a)
      const valueB = readValue(b)
      if (valueA < valueB) return -1 * direction
      if (valueA > valueB) return 1 * direction
      return 0
    }
  }, [sortConfig])

  const receivableGroups = React.useMemo(
    () => groupReceivables(filteredContracts, { sort: sortConfig, compare: receivableComparator }),
    [filteredContracts, sortConfig, receivableComparator]
  )

  const receivableListGroups = React.useMemo(() => {
    if (!groupByStatus) {
      return [{ key: 'all' as const, meta: null, items: filteredContracts, count: filteredContracts.length, total: 0 }]
    }
    return receivableGroups.filter(group => group.count > 0)
  }, [groupByStatus, receivableGroups, filteredContracts])

  const isReceivableGroupSumVisible = (key: StatusGroupKey) => {
    if (key === 'open') return isVisible('receivable_table_to_receive')
    if (key === 'settled') return isVisible('receivable_table_received')
    return isVisible('receivable_table_value')
  }

  const getInstallmentFlags = (i: any) => {
    const status = String(i.status || '').toLowerCase()
    // Estornado voltou a ser devedor: pode contar como atrasado.
    // Prorrogada continua fora de "vencido" (decisão de 26/11/2026).
    const naoAtrasam = ['quitado', 'cancelada', 'cancelado', 'prorrogada', 'prorrogado']
    const isLate = i.dueDate < todayBR && !naoAtrasam.includes(status)
    const daysLate = isLate ? Math.floor((new Date(todayBR).getTime() - new Date(i.dueDate).getTime()) / (1000 * 60 * 60 * 24)) : 0
    return { isLate, daysLate }
  }

  // Quantidade original de parcelas do contrato. A subparcela residual nasce
  // com numeração acima desse total (ex.: 5 originais + residual nº 6).
  const contractInstallmentsCount = Number(
    selectedContract?.contracts?.installmentsCount ??
    selectedContract?.installmentsCount ??
    0
  )

  // --- Árvore de parcelas: 1 -> 1.1 -> 1.1.1 --------------------------------
  // Linhas novas trazem parent_installment_id + installment_path. O legado
  // continua classificado pelo número antigo (sem backfill).
  const getInstallmentLabel = (i: any) => {
    const path = String(i?.installment_path || '').trim()
    return path || String(i?.installmentNumber ?? i?.id ?? '')
  }

  const comparePaths = (a: string, b: string) => {
    const sa = a.split('.').map(Number)
    const sb = b.split('.').map(Number)
    for (let k = 0; k < Math.min(sa.length, sb.length); k++) {
      if (sa[k] !== sb[k]) return sa[k] - sb[k]
    }
    return sa.length - sb.length
  }

  const getTreeRootNumber = (i: any) => {
    const path = String(i?.installment_path || '').trim()
    if (path) return Number(path.split('.')[0]) || 0
    return Number(i?.installmentNumber || 0)
  }

  const getChildren = (i: any) =>
    installments.filter(
      (x: any) =>
        x.parent_installment_id != null &&
        Number(x.parent_installment_id) === Number(i?.id)
    )

  // Descendentes ativos: ignoramos Reabsorvida/Cancelada, que não fazem mais
  // parte da dívida nem da árvore exibida.
  const getActiveDescendants = (i: any) => {
    const found: any[] = []
    const walk = (parentId: any) => {
      for (const x of installments) {
        if (x.parent_installment_id == null) continue
        if (Number(x.parent_installment_id) !== Number(parentId)) continue
        const s = String(x.status || '').toLowerCase()
        if (s === 'reabsorvida' || s === 'cancelada' || s === 'cancelado') continue
        found.push(x)
        walk(x.id)
      }
    }
    walk(i?.id)
    return found
  }

  // Regra unificada: a mãe pode desfazer o desdobramento quando nenhum
  // descendente ativo tiver valor pago. Folha Aberta ou Estornado, ambas com
  // Pago = 0, são elegíveis — basta não haver dinheiro na subárvore.
  const canCollapse = (i: any) => {
    if (Number(i?.amountPaid || 0) <= 0) return false
    const descendants = getActiveDescendants(i)
    if (descendants.length === 0) return false
    return !descendants.some((x: any) => Number(x.amountPaid || 0) > 0)
  }

  const getParentLabel = (i: any) => {
    const parentId = i?.parent_installment_id
    if (parentId != null) {
      const parent = installments.find(
        (x: any) => Number(x.id) === Number(parentId)
      )
      if (parent) return getInstallmentLabel(parent)
    }
    const path = String(i?.installment_path || '').trim()
    return path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : null
  }

  // --- Recibos (parcela e quitação) ---------------------------------------
  const fetchReceiptClientDocument = async (contractId: any): Promise<string | undefined> => {
    if (!contractId) return undefined
    try {
      const { data: contractRow } = await supabase
        .from('contracts')
        .select('client_id')
        .eq('id', contractId)
        .maybeSingle()
      const clientId = contractRow?.client_id
      if (!clientId) return undefined
      const { data: clientRow } = await supabase
        .from('clients')
        .select('document')
        .eq('id', clientId)
        .maybeSingle()
      return clientRow?.document || undefined
    } catch {
      return undefined
    }
  }

  const receiptInstallmentLabel = (inst: any) => {
    const label = getInstallmentLabel(inst)
    const isRoot = !String(label).includes('.')
    return isRoot && contractInstallmentsCount > 0
      ? `${label}/${contractInstallmentsCount}`
      : label
  }

  const buildTituloReceiptData = (
    list: any[] = installments,
    document?: string
  ): ReceiptData | null => {
    if (!selectedContract) return null
    const contractStatus = String(selectedContract.status || '').toLowerCase()
    if (contractStatus === 'cancelado' || contractStatus === 'cancelada') return null
    const relevant = list.filter((x: any) => {
      const s = String(x.status || '').toLowerCase()
      return s !== 'cancelada' && s !== 'cancelado' && s !== 'reabsorvida'
    })
    const receivedTotal = relevant.reduce(
      (acc: number, x: any) => acc + Number(x.amountPaid || 0),
      0
    )
    const contractValue = Number(selectedContract.contractValue || 0)
    const fullyPaid =
      contractValue > 0
        ? receivedTotal >= contractValue - 0.01
        : relevant.length > 0 && relevant.every((x: any) => x.status === 'Quitado')
    if (!fullyPaid) return null
    const paidCount = relevant.filter((x: any) => x.status === 'Quitado').length
    return {
      kind: 'titulo',
      number: `2026-${1500 + Number(selectedContract.id || 0)}`,
      clientName: selectedContract.clients?.name || 'Cliente não informado',
      clientDocument: document,
      contractLabel: `Contrato #${selectedContract.id}`,
      processNumber: selectedContract.processNumber || undefined,
      installmentLabel:
        relevant.length > 0
          ? `${paidCount}/${relevant.length} parcelas quitadas`
          : 'Quitação total',
      amount: contractValue > 0 ? contractValue : receivedTotal,
      paymentDate: getTodayBR(),
    }
  }

  const openReceipt = async (
    inst: any,
    kind: 'parcela' | 'titulo' = 'parcela',
    override?: { amount?: number; paymentMethod?: string; paymentDate?: string }
  ) => {
    const document = await fetchReceiptClientDocument(selectedContract?.id)
    setReceiptParcelaData({
      kind: 'parcela',
      number: `2026-${1000 + Number(inst?.id || 0)}`,
      clientName: selectedContract?.clients?.name || 'Cliente não informado',
      clientDocument: document,
      contractLabel: `Contrato #${selectedContract?.id ?? ''}`,
      processNumber: selectedContract?.processNumber || undefined,
      installmentLabel: receiptInstallmentLabel(inst),
      amount: override?.amount ?? Number(inst?.amountPaid || 0),
      paymentMethod:
        override?.paymentMethod || inst?.paymentMethod || inst?.payment_method || undefined,
      paymentDate: override?.paymentDate || getTodayBR(),
    })
    const overrideAmount = override?.amount
    const virtualList = overrideAmount
      ? installments.map((x: any) =>
          Number(x.id) === Number(inst?.id)
            ? { ...x, amountPaid: Number(x.amountPaid || 0) + overrideAmount }
            : x
        )
      : installments
    const tituloData = buildTituloReceiptData(virtualList, document)
    setReceiptTituloData(tituloData)
    setReceiptInitialKind(kind === 'titulo' && tituloData ? 'titulo' : 'parcela')
    setReceiptModalOpen(true)
  }

  // Classifica a linha para a tela:
  // - desdobrada: tem filha (saldo já transferido) ou, no legado, foi fechada
  //   com pagamento parcial;
  // - residual: é filha e é folha;
  // - ativa: raiz sem filha e ainda em aberto.
  const getInstallmentRole = (i: any) => {
    const numero = Number(i.installmentNumber || 0)
    const valor = Number(i.amount || 0)
    const pago = Number(i.amountPaid || 0)
    const status = String(i.status || '').toLowerCase()
    const path = String(i.installment_path || '').trim()

    const children = getChildren(i)
    const hasChildren = children.length > 0
    const isChild = i.parent_installment_id != null || path.includes('.')
    const depth = path ? Math.max(0, path.split('.').length - 1) : 0

    let isResidual = isChild && !hasChildren

    // Fallback legado: sem vínculo/path, usa a numeração acima do total
    // original. Quando o contrato não informa o total, compara o vencimento.
    if (!path && i.parent_installment_id == null) {
      isResidual = contractInstallmentsCount > 0 && numero > contractInstallmentsCount

      if (contractInstallmentsCount === 0) {
        const mesmas = installments.filter(
          (x: any) =>
            String(x.dueDate || '').slice(0, 10) ===
            String(i.dueDate || '').slice(0, 10)
        )
        const origem = mesmas.reduce((menor: any, x: any) => {
          const n = Number(x.installmentNumber || 0)
          return !menor || n < Number(menor.installmentNumber || 0) ? x : menor
        }, null)
        if (origem && mesmas.length > 1) {
          const numeroOrigem = Number(origem.installmentNumber || 0)
          const valorOrigem = Number(origem.amount || 0)
          isResidual = numero > numeroOrigem && valor < valorOrigem - 0.01
        }
      }
    }

    const isDesdobrada =
      hasChildren ||
      (!isResidual && status === 'quitado' && pago > 0 && pago < valor - 0.01)

    const isAtiva =
      !isResidual &&
      !isDesdobrada &&
      !['quitado', 'cancelada', 'cancelado'].includes(status)

    const orderedChildren = [...children].sort((a: any, b: any) => {
      const pa = String(a.installment_path || '').trim()
      const pb = String(b.installment_path || '').trim()
      if (pa || pb) {
        if (!pa) return -1
        if (!pb) return 1
        return comparePaths(pa, pb)
      }
      return Number(a.installmentNumber || 0) - Number(b.installmentNumber || 0)
    })
    const firstChild = orderedChildren[0]

    return {
      isResidual,
      isDesdobrada,
      isAtiva,
      isChild,
      hasChildren,
      depth,
      parentLabel: getParentLabel(i),
      childLabel: firstChild ? getInstallmentLabel(firstChild) : null,
      canCollapse: canCollapse(i),
    }
  }

  const cancelBlocked = Boolean(selectedContract) && (
    selectedContract.status === 'Cancelado' ||
    isContractQuitado(selectedContract.status, selectedContract.contractValue, selectedContract.amountReceived) ||
    installments.some((i: any) => Number(i.amountPaid || 0) > 0)
  )

  const receivableKpis = React.useMemo(() => {
    const active = contracts.filter(c => c.contract_status !== 'Cancelado' && c.contract_status !== 'Quitado')
    const receivedSelected = installments.reduce((acc, i) => acc + Number(i.amountPaid || 0), 0)
    return {
      totalToReceive: active.reduce((acc, c) => acc + getContractReceivable(c), 0),
      totalOverdue: active
        .reduce((acc, c) => acc + Number(c.overdue_amount || 0), 0),
      totalReceived: !selectedContract
        ? contracts.reduce((acc, c) => acc + Number(c.amount_received || 0), 0)
        : receivedSelected,
      // O campo amountReceivable gravado no contrato vem da soma de parcelas
      // em aberto e duplica a dívida em cadeias legadas sem vínculo (parcela
      // estornada reaberta + residual quitada). Usar valor do contrato menos
      // o efetivamente recebido evita essa duplicidade.
      totalOpen: !selectedContract
        ? active.reduce((acc, c) => acc + getContractReceivable(c), 0)
        : Math.max(0, Number(selectedContract.contractValue || 0) - receivedSelected),
    }
  }, [contracts, installments, selectedContract, todayBR])

  const openContract = (c: any) => {
    setSelectedReceivable(null)
    setSelectedContract({
      id: c.contract_id,
      processNumber: c.processNumber,
      clients: { name: c.client_name },
      status: c.contract_status,
      contractValue: c.contract_value,
      amountReceived: c.amount_received,
      amountReceivable: getContractReceivable(c),
      // Necessário para identificar a subparcela residual (numeração acima do
      // total original de parcelas).
      installmentsCount: c.contracts?.installmentsCount ?? c.installmentsCount ?? null
    })
  }

  const toggleReceivableDetail = (inst: any) => {
    setSelectedReceivable((prev: any) => {
      const next = prev && prev.id === inst.id ? null : inst
      writeDetailPref(Boolean(next))
      return next
    })
  }

  const fetchLookups = React.useCallback(async () => {
    const [accountsRes, categoriesRes] = await Promise.all([
      supabase.from('bank_accounts').select('id, name'),
      supabase.from('financial_categories').select('id, name').eq('type', 'income')
    ])
    if (accountsRes.data) setBankAccounts(accountsRes.data)
    if (categoriesRes.data) setFinancialCategories(categoriesRes.data)
  }, [])

  const fetchDashboardMetrics = React.useCallback(async () => {
    const today = new Date();
    const firstDayOfMonth = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split('T')[0];
    const todayStr = today.toISOString().split('T')[0];
    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(today.getDate() + 30);
    const thirtyDaysStr = thirtyDaysFromNow.toISOString().split('T')[0];

    // Recebido este mês
    const { data: paymentsData } = await supabase
      .from('payments')
      .select('id, amount, payment_date, description, type, installment_id, reverses_payment_id')
      .gte('payment_date', firstDayOfMonth)
      .lte('payment_date', todayStr);
    
    // Recebimento estornado não compõe o caixa: descarta a reversão e o
    // pagamento original que ela desfez. O filtro por descrição permanece
    // como proteção para estornos antigos gravados como 'payment'.
    const filteredPayments = filterEffectiveReceipts(paymentsData || [])
      .filter((p: any) => !p.description || !p.description.toLowerCase().includes('estorno'));

    const totalReceived = filteredPayments.reduce((acc: number, p: any) => acc + Number(p.amount || 0), 0);
    setReceivedThisMonth(totalReceived);

    // Previsão 30 dias
    // Estornado entra: o estorno devolve o título ao devedor. Cancelada e
    // Quitado ficam de fora; o fluxo de cancelamento já marca as parcelas do
    // contrato como Cancelada.
    const { data: installmentsData } = await supabase
      .from('installments')
      .select('amount, amountPaid')
      .gte('dueDate', todayStr)
      .lte('dueDate', thirtyDaysStr)
      .in('status', ['Aberto', 'Parcial', 'Atrasada', 'Prorrogada', 'Estornado']);

    const totalForecast = installmentsData?.reduce((acc: number, i: any) => acc + (Number(i.amount || 0) - Number(i.amountPaid || 0)), 0) || 0;
    setForecast30d(totalForecast);
  }, []);

  const fetchContracts = React.useCallback(async () => {
    setLoading(true)
    const { data: summaryData, error: summaryError } = await supabase
      .from('contract_receivables_summary')
      .select(`*`)
      .order('processNumber', { ascending: true })

    if (summaryError) {
      toast.error('Erro ao buscar contratos')
      console.error(summaryError)
      setLoading(false)
      return
    }

    let contractsData: any[] | null = null
    let contractsError: any = null

    ;({ data: contractsData, error: contractsError } = await supabase
      .from('contracts')
      .select('id, isProBono, isFinanced, installmentsCount'))

    // Fallback reduzido: mantém os campos usados no cálculo e deixa o badge
    // de número de contrato cair no id quando não houver número disponível.
    if (contractsError) {
      const retry = await supabase
        .from('contracts')
        .select('id, isProBono, isFinanced, installmentsCount')
      contractsData = retry.data
      contractsError = retry.error
      if (contractsError) {
        console.warn('Não foi possível carregar detalhes extras dos contratos:', contractsError?.message || contractsError)
      }
    }

    const mergedData = (summaryData || []).map((s: any) => ({
      ...s,
      contracts: contractsData?.find((c: any) => c.id === s.contract_id)
    }))
    setContracts(mergedData)
    setLoading(false)
  }, [])

  const fetchInstallmentsForContract = React.useCallback(async (contractId: number) => {
    setLoading(true)
    const { data, error } = await supabase
      .from('installments')
      .select(`*`)
      .eq('contract_id', contractId)
      .order('installmentNumber', { ascending: true })

    if (error) {
      toast.error('Erro ao buscar parcelas')
      console.error(error)
    } else {
      // Ordem da árvore: raiz por número, filhas logo após a mãe
      // (1, 1.1, 1.1.1, 2, 2.1, 3). Linhas sem path caem na ordem antiga por
      // vencimento, dentro da mesma raiz — compatível com o legado.
      const ordered = [...(data || [])].sort((a: any, b: any) => {
        const rootA = getTreeRootNumber(a)
        const rootB = getTreeRootNumber(b)
        if (rootA !== rootB) return rootA - rootB

        const pathA = String(a.installment_path || '').trim()
        const pathB = String(b.installment_path || '').trim()
        if (pathA || pathB) {
          if (!pathA) return -1
          if (!pathB) return 1
          const byPath = comparePaths(pathA, pathB)
          if (byPath !== 0) return byPath
        }

        const dueA = String(a.dueDate || '').slice(0, 10)
        const dueB = String(b.dueDate || '').slice(0, 10)
        if (dueA !== dueB) return dueA.localeCompare(dueB)
        return Number(a.installmentNumber || 0) - Number(b.installmentNumber || 0)
      })
      // Reabsorvida não participa mais da dívida nem da árvore exibida.
      const visible = ordered.filter(
        (a: any) => String(a.status || '').toLowerCase() !== 'reabsorvida'
      )
      setInstallments(visible)
      // Se a chave de detalhe estava ligada na ultima visita, reabre o painel.
      if (readDetailPref()) {
        setSelectedReceivable((prev: any) =>
          prev && visible.some((v: any) => v.id === prev.id) ? prev : visible[0] || null
        )
      }
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    fetchContracts()
    fetchLookups()
    fetchDashboardMetrics()
  }, [fetchContracts, fetchLookups, fetchDashboardMetrics])

  useEffect(() => {
    if (selectedContract) {
      if (selectedContract?.id) fetchInstallmentsForContract(selectedContract.id)
    }
  }, [selectedContract, fetchInstallmentsForContract])

  const batchCurrentInstallment =
    batchQueue.length > 0
      ? installments.find(i => i.id === batchQueue[batchStep])
      : null

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader
              icon={Receipt}
              title="Contas a Receber"
              description="Gestão de recebimentos, parcelas e estornos."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <button
              onClick={exportToCSV}
              className="inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <Download size={16} className="text-violet-500" />
              Exportar
            </button>
            <BtnAcao
              slug="receivables.create"
              type="button"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Novo Título
            </BtnAcao>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KPICard 
            title="Total a Receber" 
            value={formatCurrency(receivableKpis.totalToReceive, isVisible('receivable_total'))} 
            icon={DollarSign} 
            color="blue" 
            isVisible={isVisible('receivable_total')}
            onToggleVisibility={() => toggleVisibility('receivable_total')}
          />
          <KPICard 
            title="Total em Atraso" 
            value={formatCurrency(receivableKpis.totalOverdue, isVisible('receivable_overdue'))} 
            icon={AlertCircle} 
            color="rose" 
            isVisible={isVisible('receivable_overdue')}
            onToggleVisibility={() => toggleVisibility('receivable_overdue')}
          />
          <KPICard 
            title="Recebido este Mês" 
            value={formatCurrency(receivedThisMonth, isVisible('receivable_monthly'))} 
            icon={CheckCircle2} 
            color="emerald" 
            isVisible={isVisible('receivable_monthly')}
            onToggleVisibility={() => toggleVisibility('receivable_monthly')}
          />
          <KPICard 
            title="Previsão (30d)" 
            value={formatCurrency(forecast30d, isVisible('receivable_forecast'))} 
            icon={Calendar} 
            color="amber" 
            isVisible={isVisible('receivable_forecast')}
            onToggleVisibility={() => toggleVisibility('receivable_forecast')}
          />
          <KPICard 
            title="Total Recebido" 
            value={formatCurrency(receivableKpis.totalReceived, isVisible('receivable_summary_received'))} 
            icon={CheckCircle2} 
            color="emerald" 
            isVisible={isVisible('receivable_summary_received')}
            onToggleVisibility={() => toggleVisibility('receivable_summary_received')}
          />
          <KPICard 
            title="A Receber" 
            value={formatCurrency(receivableKpis.totalOpen, isVisible('receivable_summary_to_receive'))} 
            icon={Clock} 
            color="blue" 
            isVisible={isVisible('receivable_summary_to_receive')}
            onToggleVisibility={() => toggleVisibility('receivable_summary_to_receive')}
          />
          <KPICard 
            title="Total de Parcelas" 
            value={!selectedContract ? contracts.length : installments.length} 
            icon={FileText} 
            color="slate" 
            isVisible={isVisible('receivable_summary_total_installments')}
            onToggleVisibility={() => toggleVisibility('receivable_summary_total_installments')}
          />
        </div>
        {/* Toolbar SYNAPSE: busca, agrupamento, filtros e exportação */}
        <div className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                type="text"
                placeholder="Buscar por cliente ou processo..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setGroupByStatus(value => !value)}
                aria-pressed={groupByStatus}
                className={cn(
                  "inline-flex items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition-colors",
                  groupByStatus
                    ? "border-blue-200 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                <Layers size={16} />
                Agrupar por situação
                <span className={cn(
                  "relative h-4 w-7 rounded-full transition-colors",
                  groupByStatus ? "bg-blue-600" : "bg-slate-300"
                )}>
                  <span className={cn(
                    "absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all",
                    groupByStatus ? "left-3.5" : "left-0.5"
                  )} />
                </span>
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Filtros</span>
            {[
              { key: 'Todos', active: 'border-blue-500/30 bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm' },
              { key: 'Abertos', active: 'border-blue-200 bg-blue-100 text-blue-700' },
              { key: 'Quitados', active: 'border-emerald-200 bg-emerald-100 text-emerald-700' },
              { key: 'Atrasados', active: 'border-rose-200 bg-rose-100 text-rose-700' },
              { key: 'Vence Hoje', active: 'border-amber-200 bg-amber-100 text-amber-700' },
            ].map(item => (
              <button
                key={item.key}
                onClick={() => setFilterType(item.key)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-bold transition-all",
                  filterType === item.key
                    ? item.active
                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
                )}
              >
                {item.key}
              </button>
            ))}
            <span className="ml-auto text-xs font-semibold text-slate-500">
              {filteredContracts.length} de {contracts.length}
            </span>
          </div>
        </div>
        
        {!selectedContract ? (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[800px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold text-xs">
                <tr>
                  <th className="p-4 cursor-pointer" onClick={() => handleSort('client_name')}>Cliente / Processo <SortIcon sortConfig={sortConfig} columnKey="client_name" /></th>
                  <th className="p-4 text-right">
                    <div className="flex items-center justify-end gap-1 cursor-pointer" onClick={() => handleSort('contract_value')}>
                      Valor Contrato <SortIcon sortConfig={sortConfig} columnKey="contract_value" />
                      <button 
                        onClick={(e) => { e.stopPropagation(); toggleVisibility('receivable_table_value'); }} 
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors ml-1"
                        title={isVisible('receivable_table_value') ? "Ocultar valor" : "Mostrar valor"}
                      >
                        {isVisible('receivable_table_value') ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                    </div>
                  </th>
                  <th className="p-4 text-right">
                    <div className="flex items-center justify-end gap-1 cursor-pointer" onClick={() => handleSort('amount_received')}>
                      Recebido <SortIcon sortConfig={sortConfig} columnKey="amount_received" />
                      <button 
                        onClick={(e) => { e.stopPropagation(); toggleVisibility('receivable_table_received'); }} 
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors ml-1"
                        title={isVisible('receivable_table_received') ? "Ocultar valor" : "Mostrar valor"}
                      >
                        {isVisible('receivable_table_received') ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                    </div>
                  </th>
                  <th className="p-4 text-right">
                    <div className="flex items-center justify-end gap-1 cursor-pointer" onClick={() => handleSort('amount_to_receive')}>
                      A Receber <SortIcon sortConfig={sortConfig} columnKey="amount_to_receive" />
                      <button 
                        onClick={(e) => { e.stopPropagation(); toggleVisibility('receivable_table_to_receive'); }} 
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors ml-1"
                        title={isVisible('receivable_table_to_receive') ? "Ocultar valor" : "Mostrar valor"}
                      >
                        {isVisible('receivable_table_to_receive') ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                    </div>
                  </th>
                  <th className="p-4 cursor-pointer" onClick={() => handleSort('next_due_date')}>Próx. Vencimento <SortIcon sortConfig={sortConfig} columnKey="next_due_date" /></th>
                  <th className="p-4 cursor-pointer" onClick={() => handleSort('contract_status')}>Situação <SortIcon sortConfig={sortConfig} columnKey="contract_status" /></th>
                  <th className="p-4">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={7} className="p-4 text-center">Carregando...</td></tr>
                ) : receivableListGroups.map(group => (
                  <React.Fragment key={group.key}>
                    {group.meta && (
                      <tr className={cn("border-y border-slate-100", group.meta.headerClass)}>
                        <td colSpan={7} className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={cn("h-2 w-2 rounded-full", group.meta.dotClass)} />
                            <span className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-600">
                              {group.meta.label}
                            </span>
                            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", group.meta.pillClass)}>
                              {group.count}
                            </span>
                            {group.count > 0 && (
                              <span className="ml-auto text-[11px] font-semibold text-slate-500">
                                {group.meta.sumLabel}: {formatCurrency(group.total, isReceivableGroupSumVisible(group.key))}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                    {group.items.map((c, index) => {
                  const rowStatus = getContractRowStatus(c)

                  return (
                  <motion.tr 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    key={c.contract_id} 
                    className={cn("transition-colors", group.meta?.rowClass ?? getRowColor(rowStatus))}
                  >
                    <td className="p-4">
                      <div className="font-medium text-slate-900 flex items-center gap-2">
                        {c.client_name}
                        {c.contracts?.isProBono && (
                          <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium", getStatusTone('Pro Bono').pill)}>
                            <span className={cn("h-1.5 w-1.5 rounded-full", getStatusTone('Pro Bono').dot)} />
                            Pro Bono
                          </span>
                        )}
                        {c.contracts?.isFinanced && (
                          <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium", getStatusTone('Financiado').pill)}>
                            <span className={cn("h-1.5 w-1.5 rounded-full", getStatusTone('Financiado').dot)} />
                            Financiado
                          </span>
                        )}
                      </div>
                      <ContractNumberBadge
                        contractNumber={c.contracts?.contractNumber}
                        processNumber={c.processNumber}
                        contractId={c.contract_id}
                        className="mt-1"
                      />
                    </td>
                    <td className="p-4 text-right text-slate-900">{formatCurrency(c.contract_value, isVisible('receivable_table_value'))}</td>
                    <td className="p-4 text-right">
                      <div className="flex flex-col items-end">
                        <span className="font-bold text-emerald-600">{formatCurrency(c.amount_received, isVisible('receivable_table_received'))}</span>
                        <div className="w-24 h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                          <div className="h-full bg-emerald-500" style={{ width: `${Math.min((c.amount_received / (c.contract_value || 1)) * 100, 100)}%` }}></div>
                        </div>
                      </div>
                    </td>
                    <td className="p-4 text-right text-slate-600">{formatCurrency(getContractReceivable(c), isVisible('receivable_table_to_receive'))}</td>
                    <td className="p-4 text-slate-600">{c.next_due_date ? formatDate(c.next_due_date) : '-'}</td>
                    <td className="p-4">
                      <StatusPill
                        status={rowStatus}
                        muted={c.contract_status?.toLowerCase() === 'cancelado'}
                      />
                    </td>
                    <td className="p-4">
                      <button 
                        className={cn(
                          "font-medium text-xs uppercase tracking-wider",
                          (rowStatus === 'Cancelado' || rowStatus === 'Pro Bono')
                            ? "text-slate-400 cursor-not-allowed" 
                            : "text-blue-600 hover:text-blue-800"
                        )} 
                        onClick={() => openContract(c)}
                        disabled={rowStatus === 'Cancelado' || rowStatus === 'Pro Bono'}
                      >
                        Ver Parcelas
                      </button>
                    </td>
                  </motion.tr>
                )})}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            </div>

            {/* Cards mobile: mesma disposição de Clientes/Contratos, sem rolagem horizontal */}
            <div className="md:hidden divide-y divide-slate-100">
              {loading ? (
                <div className="p-4 text-center text-sm text-slate-500">Carregando...</div>
              ) : filteredContracts.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">Nenhum contrato encontrado.</div>
              ) : receivableListGroups.map(group => (
                <React.Fragment key={group.key}>
                  {group.meta && (
                    <div className={cn("flex flex-wrap items-center gap-2 px-4 py-2.5", group.meta.headerClass)}>
                      <span className={cn("h-2 w-2 rounded-full", group.meta.dotClass)} />
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-slate-600">
                        {group.meta.label}
                      </span>
                      <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", group.meta.pillClass)}>
                        {group.count}
                      </span>
                      {group.count > 0 && (
                        <span className="ml-auto text-[11px] font-semibold text-slate-500">
                          {group.meta.sumLabel}: {formatCurrency(group.total, isReceivableGroupSumVisible(group.key))}
                        </span>
                      )}
                    </div>
                  )}
                  {group.items.map((c, index) => {
                const rowStatus = getContractRowStatus(c)
                const actionDisabled = rowStatus === 'Cancelado' || rowStatus === 'Pro Bono'

                return (
                  <motion.div
                    key={c.contract_id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    className={cn("p-4 space-y-3", group.meta?.rowClass ?? getRowColor(rowStatus))}
                  >
                    <div className="flex justify-between items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900 break-words flex flex-wrap items-center gap-1.5">
                          {c.client_name}
                          {c.contracts?.isProBono && (
                            <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium", getStatusTone('Pro Bono').pill)}>
                              <span className={cn("h-1.5 w-1.5 rounded-full", getStatusTone('Pro Bono').dot)} />
                              Pro Bono
                            </span>
                          )}
                          {c.contracts?.isFinanced && (
                            <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium", getStatusTone('Financiado').pill)}>
                              <span className={cn("h-1.5 w-1.5 rounded-full", getStatusTone('Financiado').dot)} />
                              Financiado
                            </span>
                          )}
                        </div>
                        <ContractNumberBadge
                          contractNumber={c.contracts?.contractNumber}
                          processNumber={c.processNumber}
                          contractId={c.contract_id}
                          className="mt-0.5"
                        />
                      </div>
                      <StatusPill
                        status={rowStatus}
                        muted={c.contract_status?.toLowerCase() === 'cancelado'}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1">
                          Valor Contrato
                          <button onClick={() => toggleVisibility('receivable_table_value')} className="text-slate-400 hover:text-blue-600" title={isVisible('receivable_table_value') ? "Ocultar valor" : "Mostrar valor"}>
                            {isVisible('receivable_table_value') ? <Eye size={11} /> : <EyeOff size={11} />}
                          </button>
                        </div>
                        <div className="text-slate-900 break-words">{formatCurrency(c.contract_value, isVisible('receivable_table_value'))}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1">
                          Recebido
                          <button onClick={() => toggleVisibility('receivable_table_received')} className="text-slate-400 hover:text-blue-600" title={isVisible('receivable_table_received') ? "Ocultar valor" : "Mostrar valor"}>
                            {isVisible('receivable_table_received') ? <Eye size={11} /> : <EyeOff size={11} />}
                          </button>
                        </div>
                        <div className="font-bold text-emerald-600 break-words">{formatCurrency(c.amount_received, isVisible('receivable_table_received'))}</div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                          <div className="h-full bg-emerald-500" style={{ width: `${Math.min((c.amount_received / (c.contract_value || 1)) * 100, 100)}%` }}></div>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1">
                          A Receber
                          <button onClick={() => toggleVisibility('receivable_table_to_receive')} className="text-slate-400 hover:text-blue-600" title={isVisible('receivable_table_to_receive') ? "Ocultar valor" : "Mostrar valor"}>
                            {isVisible('receivable_table_to_receive') ? <Eye size={11} /> : <EyeOff size={11} />}
                          </button>
                        </div>
                        <div className="text-slate-600 break-words">{formatCurrency(getContractReceivable(c), isVisible('receivable_table_to_receive'))}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Próx. Vencimento</div>
                        <div className="text-slate-600 break-words">{c.next_due_date ? formatDate(c.next_due_date) : '-'}</div>
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        className={cn(
                          "min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold uppercase tracking-wider",
                          actionDisabled ? "bg-slate-100 text-slate-400" : "bg-blue-50 text-blue-700"
                        )}
                        onClick={() => openContract(c)}
                        disabled={actionDisabled}
                      >
                        Ver Parcelas
                      </button>
                    </div>
                  </motion.div>
                )
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <button className="text-slate-500 hover:text-slate-700 flex items-center gap-1" onClick={() => { setSelectedContract(null); setSelectedReceivable(null) }}>&larr; Voltar para Contratos</button>
            <div className="bg-white p-4 md:p-6 rounded-xl shadow-sm border border-slate-200 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div>
                <ContractNumberBadge
                  contractNumber={selectedContract?.contracts?.contractNumber}
                  processNumber={selectedContract?.processNumber}
                  contractId={selectedContract?.id}
                />
                <h2 className="mt-1.5 text-lg font-bold break-all">
                  {selectedContract?.clients?.name || 'Cliente não informado'}
                </h2>
              </div>
              <div className="flex flex-wrap gap-2 w-full md:w-auto">
                {selectedInstallments.length > 0 && (
                  <BtnAcao
                    slug="receivables.update"
                    type="button"
                    className="flex-1 md:flex-none px-4 py-2 bg-emerald-600 text-white rounded-xl text-sm font-medium hover:bg-emerald-700 transition disabled:opacity-40 disabled:cursor-not-allowed"
                    onClick={openBatchWizard}
                  >
                    Receber Selecionados ({selectedInstallments.length})
                  </BtnAcao>
                )}
                <BtnAcao
                  slug="contracts.update"
                  type="button"
                  className={cn(
                    "flex-1 md:flex-none px-4 py-2 text-white rounded-xl text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed",
                    cancelBlocked ? "bg-slate-400" : "bg-rose-600 hover:bg-rose-700"
                  )}
                  onClick={cancelContract}
                  disabled={cancelBlocked}
                  title={
                    selectedContract.status === 'Cancelado'
                      ? 'Contrato já cancelado'
                      : cancelBlocked
                        ? 'Cancelamento bloqueado: contrato quitado ou com pagamento registrado'
                        : 'Cancelar contrato'
                  }
                >
                  {selectedContract.status === 'Cancelado' ? 'Contrato Cancelado' : 'Cancelar Contrato'}
                </BtnAcao>
                <button 
                  className="flex-1 md:flex-none px-4 py-2 bg-slate-600 text-white rounded-xl text-sm font-medium hover:bg-slate-700 transition"
                  onClick={() => setStatementModalOpen(true)}
                >
                  Ver Extrato de Recebimentos
                </button>
              </div>
            </div>
            <div className={cn('grid items-start gap-6', selectedReceivable && 'xl:grid-cols-[minmax(0,1fr)_380px]')}>
              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left min-w-[800px]">
              <thead className="bg-slate-50 text-slate-500 uppercase font-semibold text-xs">
                  <tr>
                    <th className="p-4 w-10">
                      <input 
                        type="checkbox" 
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500" 
                        checked={installments.some(i => isBatchEligible(i.status)) && selectedInstallments.length === installments.filter(i => isBatchEligible(i.status)).length}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedInstallments(installments.filter(i => isBatchEligible(i.status)).map(i => i.id))
                          } else {
                            setSelectedInstallments([])
                          }
                        }}
                      />
                    </th>
                    <th className="p-4">Parcela</th>
                    <th className="p-4">Vencimento</th>
                    <th className="p-4">
                      <div className="flex items-center gap-1">
                        Valor
                        <button 
                          onClick={(e) => { e.stopPropagation(); toggleVisibility('receivable_installment_value'); }} 
                          className="p-1 text-slate-400 hover:text-blue-600 transition-colors ml-1"
                          title={isVisible('receivable_installment_value') ? "Ocultar valor" : "Mostrar valor"}
                        >
                          {isVisible('receivable_installment_value') ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                      </div>
                    </th>
                    <th className="p-4">
                      <div className="flex items-center gap-1">
                        Pago
                        <button 
                          onClick={(e) => { e.stopPropagation(); toggleVisibility('receivable_installment_paid'); }} 
                          className="p-1 text-slate-400 hover:text-blue-600 transition-colors ml-1"
                          title={isVisible('receivable_installment_paid') ? "Ocultar valor" : "Mostrar valor"}
                        >
                          {isVisible('receivable_installment_paid') ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                      </div>
                    </th>
                    <th className="p-4">
                      <div className="flex items-center gap-1">
                        A Receber
                        <button 
                          onClick={(e) => { e.stopPropagation(); toggleVisibility('receivable_installment_balance'); }} 
                          className="p-1 text-slate-400 hover:text-blue-600 transition-colors ml-1"
                          title={isVisible('receivable_installment_balance') ? "Ocultar valor" : "Mostrar valor"}
                        >
                          {isVisible('receivable_installment_balance') ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                      </div>
                    </th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={8} className="p-4 text-center">Carregando...</td></tr>
                  ) : installments.map((i, index) => {
                    const { isLate, daysLate } = getInstallmentFlags(i)
                    const { isResidual, isDesdobrada, isAtiva, hasChildren, depth, parentLabel, childLabel, canCollapse } = getInstallmentRole(i)
                    const label = getInstallmentLabel(i)
                    const estornoBloqueado = hasChildren && !canCollapse
                    const estornoComColapso = hasChildren && canCollapse

                    return (
                    <motion.tr 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05 }}
                      key={i.id} 
                      className={cn("hover:bg-slate-50 transition-colors", (selectedContract.status?.toLowerCase() === 'cancelado' || i.status?.toLowerCase() === 'cancelada') && "bg-rose-50 line-through text-slate-400")}
                    >
                      <td className="p-4">
                        <input 
                          type="checkbox" 
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50" 
                          checked={selectedInstallments.includes(i.id)} 
                          disabled={!isBatchEligible(i.status)}
                          onChange={() => toggleSelection(i.id)} 
                        />
                      </td>
                      <td className="p-4 font-medium text-slate-900">
                        <div className="flex flex-col">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={cn(
                                "inline-flex items-center rounded-lg border px-2 py-1 font-semibold",
                                depth === 0
                                  ? "bg-slate-100 border-slate-200 text-slate-700"
                                  : hasChildren
                                    ? "bg-white border-violet-200 text-violet-700"
                                    : "bg-sky-50 border-sky-200 text-sky-700"
                              )}
                              style={{ marginLeft: depth * 16 }}
                              title={depth > 0 ? `Caminho: ${label}` : undefined}
                            >
                              {depth > 0 && <span className="mr-1 text-slate-300">└</span>}
                              {label}
                            </span>
                            {isDesdobrada && (
                              <span
                                className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-violet-100 text-violet-700 border border-violet-200"
                                title="Parcela com subparcela: o saldo foi transferido para a próxima"
                              >
                                Desdobrada
                              </span>
                            )}
                            {isResidual && (
                              <span
                                className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-sky-100 text-sky-700 border border-sky-200"
                                title="Subparcela residual gerada pelo desdobramento de uma parcela parcial"
                              >
                                Residual
                              </span>
                            )}
                            {isAtiva && (
                              <span
                                className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 border border-emerald-200"
                                title="Parcela ativa, sem desdobramento"
                              >
                                Ativa
                              </span>
                            )}
                            {isLate && (
                              <span className={cn("px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider", daysLate > 30 ? "bg-rose-600 text-white" : "bg-rose-100 text-rose-700")}>
                                {daysLate} dias atraso
                              </span>
                            )}
                          </div>
                          <span className="mt-1 text-[10px] text-slate-400">
                            {parentLabel
                              ? `saldo da parcela ${parentLabel}`
                              : contractInstallmentsCount > 0
                                ? `parcela original ${i.installmentNumber} de ${contractInstallmentsCount}`
                                : 'parcela original'}
                          </span>
                        </div>
                      </td>
                      <td className="p-4 text-slate-600">
                        <div className="flex flex-col">
                          <span>{formatDate(i.dueDate)}</span>
                          {i.original_due_date && String(i.original_due_date).split('T')[0] !== String(i.dueDate).split('T')[0] && (
                            <span className="text-[10px] text-amber-700" title={i.due_date_reason ? `Motivo: ${i.due_date_reason}` : 'Data prevista ajustada'}>
                              Original: {formatDate(i.original_due_date)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-slate-900 font-medium">{formatCurrency(i.amount, isVisible('receivable_installment_value'))}</td>
                      <td className="p-4 text-slate-600">{formatCurrency(i.amountPaid || 0, isVisible('receivable_installment_paid'))}</td>
                      <td className="p-4 text-emerald-600 font-bold">
                        {isDesdobrada ? (
                          <span className="text-slate-400 font-normal" title={childLabel ? `Saldo na ${childLabel}` : 'Saldo transferido para a parcela residual'}>
                            —
                            <span className="block text-[9px] font-medium text-slate-400">
                              {childLabel ? `saldo na ${childLabel}` : 'saldo na residual'}
                            </span>
                          </span>
                        ) : (
                          formatCurrency(i.status === 'Quitado' ? 0 : (i.amount - (i.amountPaid || 0)), isVisible('receivable_installment_balance'))
                        )}
                      </td>
                      <td className="p-4">
                        <StatusPill
                          status={i.status}
                          label={formatInstallmentStatus(i.status)}
                          muted={i.status?.toLowerCase() === 'cancelada'}
                        />
                      </td>
                      <td className="p-4 flex flex-wrap gap-3">
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex items-center gap-1.5 text-emerald-600 hover:text-emerald-800 font-medium text-xs uppercase tracking-wider disabled:text-slate-300 disabled:cursor-not-allowed", (i.status === 'Quitado' || i.status?.toLowerCase() === 'cancelada') && "pointer-events-none")}
                          disabled={i.status === 'Quitado' || i.status?.toLowerCase() === 'cancelada'}
                          onClick={() => openReceiveModal(i)}
                        >
                          <CheckCircle2 size={13} /> Receber
                        </BtnAcao>
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex items-center gap-1.5 text-blue-600 hover:text-blue-800 font-medium text-xs uppercase tracking-wider disabled:text-slate-300 disabled:cursor-not-allowed", (i.status === 'Quitado' || i.status?.toLowerCase() === 'cancelada') && "pointer-events-none")}
                          disabled={i.status === 'Quitado' || i.status?.toLowerCase() === 'cancelada'}
                          onClick={() => openAdjustModal(i)}
                        >
                          <Calendar size={13} /> Ajustar previsão
                        </BtnAcao>
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex items-center gap-1.5 text-amber-600 hover:text-amber-800 font-medium text-xs uppercase tracking-wider disabled:text-slate-300 disabled:cursor-not-allowed", (i.status === 'Quitado' || i.status?.toLowerCase() === 'cancelada') && "pointer-events-none")}
                          disabled={i.status === 'Quitado' || i.status?.toLowerCase() === 'cancelada'}
                          onClick={() => openProrogueModal(i)}
                        >
                          <Clock size={13} /> Prorrogar
                        </BtnAcao>
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex items-center gap-1.5 text-rose-600 hover:text-rose-800 font-medium text-xs uppercase tracking-wider disabled:text-slate-300 disabled:cursor-not-allowed", (((i.status !== 'Quitado' && i.status !== 'Parcial') || Number(i.amountPaid || 0) <= 0) || estornoBloqueado) && "pointer-events-none")}
                          disabled={(i.status !== 'Quitado' && i.status !== 'Parcial') || Number(i.amountPaid || 0) <= 0 || estornoBloqueado}
                          title={estornoBloqueado
                            ? 'Estorne as subparcelas com valor pago antes de desfazer o desdobramento'
                            : estornoComColapso
                              ? 'Desfaz o desdobramento e reabsorve as subparcelas'
                              : undefined}
                          onClick={() => estornoComColapso ? openCollapseModal(i) : openReverseModal(i)}
                        >
                          {estornoComColapso ? <GitMerge size={13} /> : <RotateCcw size={13} />}
                          {estornoComColapso ? 'Desfazer desdobramento' : 'Estornar'}
                        </BtnAcao>
                        <BtnAcao
                          slug="receivables.read"
                          type="button"
                          className={cn("inline-flex items-center gap-1.5 text-blue-600 hover:text-blue-800 font-medium text-xs uppercase tracking-wider disabled:text-slate-300 disabled:cursor-not-allowed", (i.status?.toLowerCase() === 'cancelada' || selectedContract.status?.toLowerCase() === 'cancelado' || Number(i.amountPaid || 0) <= 0) && "pointer-events-none")}
                          disabled={i.status?.toLowerCase() === 'cancelada' || selectedContract.status?.toLowerCase() === 'cancelado' || Number(i.amountPaid || 0) <= 0}
                          title={Number(i.amountPaid || 0) <= 0 ? 'Receba um valor antes de emitir o recibo' : 'Emitir recibo'}
                          onClick={() => void openReceipt(i, 'parcela')}
                        >
                          <Receipt size={13} /> Recibo
                        </BtnAcao>
                        <DetailSwitch
                          checked={selectedReceivable?.id === i.id}
                          onToggle={() => toggleReceivableDetail(i)}
                          label={label}
                        />
                      </td>
                    </motion.tr>
                    );
                  })}
                </tbody>
              </table>
              </div>

              {/* Cards mobile das parcelas: sem rolagem horizontal */}
              <div className="md:hidden divide-y divide-slate-100">
                {loading ? (
                  <div className="p-4 text-center text-sm text-slate-500">Carregando...</div>
                ) : installments.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">Nenhuma parcela encontrada.</div>
                ) : installments.map((i, index) => {
                  const { isLate, daysLate } = getInstallmentFlags(i)
                  const { isResidual, isDesdobrada, isAtiva, hasChildren, depth, parentLabel, childLabel, canCollapse } = getInstallmentRole(i)
                  const label = getInstallmentLabel(i)
                  const isCancelled = i.status?.toLowerCase() === 'cancelada'
                  // Quitado bloqueia ações, mas NÃO deve riscar a linha: parcela
                  // quitada é concluída, não cancelada.
                  const isClosed = i.status === 'Quitado' || isCancelled
                  const canReverse = (i.status === 'Quitado' || i.status === 'Parcial') && Number(i.amountPaid || 0) > 0 && (!hasChildren || canCollapse)
                  const contractCancelled = selectedContract.status?.toLowerCase() === 'cancelado'

                  return (
                    <motion.div
                      key={i.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05 }}
                      className={cn("p-4 space-y-3", (contractCancelled || isCancelled) && "bg-rose-50 line-through text-slate-400")}
                    >
                      {depth > 0 && (
                        <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                          <span>Parcela</span>
                          {label.split('.').map((_, idx, arr) => (
                            <React.Fragment key={idx}>
                              {idx > 0 && <span>›</span>}
                              <span className={idx === arr.length - 1 ? 'font-semibold text-violet-700' : ''}>
                                {arr.slice(0, idx + 1).join('.')}
                              </span>
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                      <div className="flex justify-between items-start gap-3">
                        <label className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50 h-5 w-5 shrink-0"
                            checked={selectedInstallments.includes(i.id)}
                            disabled={!isBatchEligible(i.status)}
                            onChange={() => toggleSelection(i.id)}
                          />
                          <span className="min-w-0">
                            <span className="font-semibold text-slate-900 flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  "inline-flex items-center rounded-lg border px-2 py-1",
                                  depth === 0
                                    ? "bg-slate-100 border-slate-200 text-slate-700"
                                    : hasChildren
                                      ? "bg-white border-violet-200 text-violet-700"
                                      : "bg-sky-50 border-sky-200 text-sky-700"
                                )}
                                style={{ marginLeft: depth * 12 }}
                                title={depth > 0 ? `Caminho: ${label}` : undefined}
                              >
                                {depth > 0 && <span className="mr-1 text-slate-300">└</span>}
                                {label}
                              </span>
                              {isDesdobrada && (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-violet-100 text-violet-700 border border-violet-200"
                                  title="Parcela com subparcela: o saldo foi transferido para a próxima"
                                >
                                  Desdobrada
                                </span>
                              )}
                              {isResidual && (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-sky-100 text-sky-700 border border-sky-200"
                                  title="Subparcela residual gerada pelo desdobramento de uma parcela parcial"
                                >
                                  Residual
                                </span>
                              )}
                              {isAtiva && (
                                <span
                                  className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-700 border border-emerald-200"
                                  title="Parcela ativa, sem desdobramento"
                                >
                                  Ativa
                                </span>
                              )}
                            </span>
                            <span className="block mt-1 text-[10px] text-slate-400">
                              {parentLabel
                                ? `saldo da parcela ${parentLabel}`
                                : contractInstallmentsCount > 0
                                  ? `parcela original ${i.installmentNumber} de ${contractInstallmentsCount}`
                                  : 'parcela original'}
                            </span>
                          </span>
                        </label>
                        <StatusPill
                          status={i.status}
                          label={formatInstallmentStatus(i.status)}
                          muted={i.status?.toLowerCase() === 'cancelada'}
                        />
                      </div>

                      <div className="text-sm text-slate-600">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">Vencimento: </span>
                        <span className="break-words">{formatDate(i.dueDate)}</span>
                        {isLate && (
                          <span className={cn("ml-2 px-2 py-0.5 rounded text-[10px] font-bold uppercase", daysLate > 30 ? "bg-rose-600 text-white" : "bg-rose-100 text-rose-700")}>
                            {daysLate} dias atraso
                          </span>
                        )}
                        {i.original_due_date && String(i.original_due_date).split('T')[0] !== String(i.dueDate).split('T')[0] && (
                          <div className="text-[10px] text-amber-700 mt-1" title={i.due_date_reason ? `Motivo: ${i.due_date_reason}` : 'Data prevista ajustada'}>
                            Original: {formatDate(i.original_due_date)}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-sm">
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1">
                            Valor
                            <button onClick={() => toggleVisibility('receivable_installment_value')} className="text-slate-400 hover:text-blue-600" title={isVisible('receivable_installment_value') ? "Ocultar valor" : "Mostrar valor"}>
                              {isVisible('receivable_installment_value') ? <Eye size={11} /> : <EyeOff size={11} />}
                            </button>
                          </div>
                          <div className="text-slate-900 break-words">{formatCurrency(i.amount, isVisible('receivable_installment_value'))}</div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1">
                            Pago
                            <button onClick={() => toggleVisibility('receivable_installment_paid')} className="text-slate-400 hover:text-blue-600" title={isVisible('receivable_installment_paid') ? "Ocultar valor" : "Mostrar valor"}>
                              {isVisible('receivable_installment_paid') ? <Eye size={11} /> : <EyeOff size={11} />}
                            </button>
                          </div>
                          <div className="text-slate-600 break-words">{formatCurrency(i.amountPaid || 0, isVisible('receivable_installment_paid'))}</div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1">
                            A Receber
                            <button onClick={() => toggleVisibility('receivable_installment_balance')} className="text-slate-400 hover:text-blue-600" title={isVisible('receivable_installment_balance') ? "Ocultar valor" : "Mostrar valor"}>
                              {isVisible('receivable_installment_balance') ? <Eye size={11} /> : <EyeOff size={11} />}
                            </button>
                          </div>
                          <div className="font-bold text-emerald-600 break-words">
                            {isDesdobrada ? (
                              <span className="text-slate-400 font-normal" title={childLabel ? `Saldo na ${childLabel}` : 'Saldo transferido para a parcela residual'}>
                                —
                                <span className="block text-[9px] font-medium text-slate-400">
                                  {childLabel ? `saldo na ${childLabel}` : 'saldo na residual'}
                                </span>
                              </span>
                            ) : (
                              formatCurrency(i.status === 'Quitado' ? 0 : (i.amount - (i.amountPaid || 0)), isVisible('receivable_installment_balance'))
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed", isClosed && "pointer-events-none opacity-40")}
                          disabled={isClosed}
                          onClick={() => openReceiveModal(i)}
                        ><CheckCircle2 size={14} />Receber</BtnAcao>
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed", isClosed && "pointer-events-none opacity-40")}
                          disabled={isClosed}
                          onClick={() => openAdjustModal(i)}
                        ><Calendar size={14} />Ajustar previsão</BtnAcao>
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700 disabled:opacity-40 disabled:cursor-not-allowed", isClosed && "pointer-events-none opacity-40")}
                          disabled={isClosed}
                          onClick={() => openProrogueModal(i)}
                        ><Clock size={14} />Prorrogar</BtnAcao>
                        <BtnAcao
                          slug="receivables.update"
                          type="button"
                          className={cn("inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed", !canReverse && "pointer-events-none opacity-40")}
                          disabled={!canReverse}
                          title={hasChildren && !canCollapse
                            ? 'Estorne as subparcelas com valor pago antes de desfazer o desdobramento'
                            : hasChildren && canCollapse
                              ? 'Desfaz o desdobramento e reabsorve as subparcelas'
                              : undefined}
                          onClick={() => hasChildren && canCollapse ? openCollapseModal(i) : openReverseModal(i)}
                        >{hasChildren && canCollapse ? <GitMerge size={14} /> : <RotateCcw size={14} />}{hasChildren && canCollapse ? 'Desfazer desdobramento' : 'Estornar'}</BtnAcao>
                        <DetailSwitch
                          checked={selectedReceivable?.id === i.id}
                          onToggle={() => toggleReceivableDetail(i)}
                          label={label}
                          className="col-span-2 justify-between rounded-lg bg-slate-100 px-3"
                        />
                        <BtnAcao
                          slug="receivables.read"
                          type="button"
                          className={cn("col-span-2 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed", (isCancelled || contractCancelled || Number(i.amountPaid || 0) <= 0) && "pointer-events-none opacity-40")}
                          disabled={isCancelled || contractCancelled || Number(i.amountPaid || 0) <= 0}
                          title={Number(i.amountPaid || 0) <= 0 ? 'Receba um valor antes de emitir o recibo' : 'Emitir recibo'}
                          onClick={() => void openReceipt(i, 'parcela')}
                        ><Receipt size={14} />Emitir recibo</BtnAcao>
                      </div>
                    </motion.div>
                  )
                })}
              </div>
            </div>
            {selectedReceivable && (() => {
              const rec = installments.find((x: any) => x.id === selectedReceivable.id) || selectedReceivable
              const label = getInstallmentLabel(rec)
              const { hasChildren, canCollapse } = getInstallmentRole(rec)
              const isCancelled = rec.status?.toLowerCase() === 'cancelada'
              const isClosed = rec.status === 'Quitado' || isCancelled
              const canReverse = (rec.status === 'Quitado' || rec.status === 'Parcial') && Number(rec.amountPaid || 0) > 0 && (!hasChildren || canCollapse)
              const clientName = selectedContract?.clients?.name || 'Cliente não informado'
              const initials = clientName.split(' ').filter(Boolean).map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()
              const balance = rec.status === 'Quitado' ? 0 : Math.max(0, Number(rec.amount || 0) - Number(rec.amountPaid || 0))
              const tituloReceiptData = buildTituloReceiptData(installments)
              const detailFields = [
                { label: 'Cliente', value: clientName },
                { label: 'Descrição', value: rec.description || `Parcela ${label}` },
                { label: 'Vencimento', value: rec.dueDate ? formatDate(rec.dueDate) : '-' },
                { label: 'Valor', value: formatCurrency(Number(rec.amount || 0), isVisible('receivable_installment_value')) },
                { label: 'Recebido', value: formatCurrency(Number(rec.amountPaid || 0), isVisible('receivable_installment_paid')) },
                { label: 'A Receber', value: formatCurrency(balance, isVisible('receivable_installment_balance')) },
                { label: 'Forma', value: rec.paymentMethod || rec.payment_method || '-' },
                { label: 'Status', value: formatInstallmentStatus(rec.status) },
              ]

              return (
                <aside className="rounded-2xl border border-slate-200 bg-white shadow-sm xl:sticky xl:top-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                    <div className="flex min-w-0 items-center gap-4">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-sm font-extrabold text-white">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Detalhe</div>
                        <h2 className="truncate text-base font-extrabold tracking-tight text-slate-900">Parcela {label}</h2>
                        <p className="truncate text-[11px] text-slate-500">{clientName}</p>
                      </div>
                    </div>
                    <StatusPill status={rec.status} label={formatInstallmentStatus(rec.status)} muted={isCancelled} />
                  </div>

                  <dl className="grid grid-cols-1 gap-x-8 gap-y-4 px-5 py-5 sm:grid-cols-2">
                    {detailFields.map((field) => (
                      <div key={field.label} className="min-w-0">
                        <dt className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">{field.label}</dt>
                        <dd className="mt-1 break-words text-[13px] text-slate-800">{field.value}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="border-t border-slate-100 px-5 py-4">
                    <div className="mb-3 text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Histórico / timeline</div>
                    <div className="space-y-3">
                      <div className="flex gap-3">
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-600 ring-4 ring-blue-50" />
                        <div>
                          <p className="text-xs font-bold text-slate-800">Parcela atualizada</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">Última atualização registrada para esta parcela.</p>
                        </div>
                      </div>
                      <div className="flex gap-3">
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-300 ring-4 ring-slate-100" />
                        <div>
                          <p className="text-xs font-bold text-slate-800">Parcela criada</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">Cadastro inicial da parcela concluído.</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-4">
                    <button
                      type="button"
                      onClick={() => openReceiveModal(rec)}
                      disabled={isClosed}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[12px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <CheckCircle2 size={13} /> Receber
                    </button>
                    <button
                      type="button"
                      onClick={() => hasChildren && canCollapse ? openCollapseModal(rec) : openReverseModal(rec)}
                      disabled={!canReverse}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[12px] font-bold text-rose-600 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <RotateCcw size={13} /> Estornar
                    </button>
                    <button
                      type="button"
                      onClick={() => openProrogueModal(rec)}
                      disabled={isClosed}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[12px] font-bold text-amber-700 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Clock size={13} /> Prorrogar
                    </button>
                    <button
                      type="button"
                      onClick={() => void openReceipt(rec, 'parcela')}
                      disabled={isCancelled || Number(rec.amountPaid || 0) <= 0}
                      title={Number(rec.amountPaid || 0) <= 0 ? 'Receba um valor antes de emitir o recibo' : 'Emitir recibo da parcela'}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[12px] font-bold text-blue-700 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Receipt size={13} /> Recibo da parcela
                    </button>
                    <button
                      type="button"
                      onClick={() => void openReceipt(rec, 'titulo')}
                      disabled={!tituloReceiptData}
                      title={tituloReceiptData ? 'Emitir recibo de quitação do título' : 'Disponível quando o título estiver quitado'}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[12px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <CheckCircle2 size={13} /> Recibo de quitação
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      <Printer size={13} /> Imprimir
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedReceivable(null)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      <X size={13} /> Fechar
                    </button>
                  </div>
                </aside>
              )
            })()}
            </div>
          </div>
        )}
        
        {activeInstallment && (
          <ReceiveInstallmentModal
            key={`${activeInstallment.id}-${receiveOpenToken}`}
            isOpen={receiveModalOpen}
            onClose={() => setReceiveModalOpen(false)}
            installment={activeInstallment}
            installmentLabel={getInstallmentLabel(activeInstallment)}
            clientName={selectedContract?.clients?.name}
            bankAccounts={bankAccounts}
            financialCategories={financialCategories}
            userId={user?.id || null}
            isVisible={isVisible}
            onSuccess={(selection) => {
              setLastPayment(selection)
              if (selectedContract?.id) {
                fetchInstallmentsForContract(selectedContract.id)
                fetchContracts()
                fetchDashboardMetrics()
              }
              // Sugere na hora a emissão do recibo do valor recém-recebido
              // (e o de quitação, se o título tiver sido quitado).
              if (activeInstallment && selection.amount) {
                void openReceipt(activeInstallment, 'parcela', {
                  amount: selection.amount,
                  paymentMethod: selection.method,
                  paymentDate: selection.date,
                })
              }
            }}
          />
        )}

        <ReceiptModal
          isOpen={receiptModalOpen}
          onClose={() => setReceiptModalOpen(false)}
          parcelaData={receiptParcelaData}
          tituloData={receiptTituloData}
          initialKind={receiptInitialKind}
        />

        <Modal
          isOpen={batchPaymentModalOpen}
          onClose={() => closeBatchWizard()}
          title={
            batchQueue.length > 0
              ? `Recebimento em Lote · ${batchStep + 1} de ${batchQueue.length}`
              : 'Recebimento em Lote'
          }
          className="max-w-2xl"
        >
          {batchCurrentInstallment ? (
            <div className="space-y-6">
              <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  Parcela {getInstallmentLabel(batchCurrentInstallment)}
                  {batchCurrentInstallment.dueDate
                    ? ` · vence ${formatDate(batchCurrentInstallment.dueDate)}`
                    : ''}
                </p>
                <p className="mt-1 truncate text-base font-extrabold tracking-tight text-slate-900">{selectedContract?.clients?.name}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-slate-500">
                    Valor Original:{' '}
                    <strong className="text-slate-700">{formatCurrency(
                      batchCurrentInstallment.amount,
                      isVisible('receivable_installment_value')
                    )}</strong>
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-600">
                    Saldo:{' '}
                    {formatCurrency(
                      batchSaldo(batchCurrentInstallment),
                      isVisible('receivable_installment_balance')
                    )}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3">
                <p className="text-xs leading-relaxed text-emerald-900">
                  Cada parcela é recebida individualmente. Informe a conta e a forma de
                  pagamento desta parcela; as próximas serão pré-preenchidas com a mesma
                  escolha, mas podem ser alteradas.
                </p>
              </div>

              <FormSection title="Dados do recebimento" icon={<Receipt size={16} />}>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    Valor a Receber
                  </label>
                  <CurrencyInput
                    value={batchAmount}
                    onChange={setBatchAmount}
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Conta</label>
                  <select
                    value={batchAccount}
                    onChange={(e) => setBatchAccount(e.target.value)}
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                  >
                    <option value="">Selecione uma conta</option>
                    {bankAccounts.map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    Forma de Pagamento
                  </label>
                  <select
                    value={batchMethod}
                    onChange={(e) => setBatchMethod(e.target.value)}
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                  >
                    <option value="">Selecione a forma</option>
                    {PAYMENT_METHODS.map(m => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Categoria</label>
                  <select
                    value={batchCategory}
                    onChange={(e) => setBatchCategory(e.target.value)}
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                  >
                    <option value="">Selecione uma categoria</option>
                    {financialCategories.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    Descrição (opcional)
                  </label>
                  <input
                    type="text"
                    value={batchDescription}
                    onChange={(e) => setBatchDescription(e.target.value)}
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                  />
                </div>
              </FormSection>

              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500">
                  {batchStep + 1} de {batchQueue.length} parcela(s)
                </span>
                <span className="font-bold text-slate-900">
                  Esta parcela:{' '}
                  {formatCurrency(
                    Number(batchAmount || 0),
                    isVisible('receivable_installment_value')
                  )}
                </span>
              </div>

              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
                <button
                  className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
                  onClick={() => closeBatchWizard()}
                  disabled={batchProcessing}
                >
                  <X size={16} />
                  Cancelar
                </button>
                <button
                  className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
                  disabled={
                    batchProcessing || !batchAccount || !batchCategory || !batchMethod
                  }
                  onClick={handleBatchConfirm}
                >
                  <Check size={16} />
                  {batchProcessing ? 'Processando...' : 'Salvar'}
                </button>
              </div>

              {batchErrorCount > 0 && (
                <p className="text-xs text-rose-600">
                  {batchErrorCount} tentativa(s) falharam nesta sessão. A parcela atual
                  permanece aberta para correção.
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500">Nenhuma parcela selecionada.</p>
          )}
        </Modal>

        <Modal isOpen={prorogueModalOpen} onClose={() => setProrogueModalOpen(false)} title="Prorrogar Parcela" className="max-w-2xl">
          {activeInstallment && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Parcela</p>
                <p className="mt-1 text-sm font-bold text-slate-900">{getInstallmentLabel(activeInstallment)}</p>
                <p className="mt-0.5 truncate text-sm text-slate-500">{selectedContract?.clients?.name}</p>
                {activeInstallment.original_due_date && String(activeInstallment.original_due_date).split('T')[0] !== String(activeInstallment.dueDate || '').split('T')[0] && (
                  <p className="mt-2 text-xs text-slate-500">Data original: {formatDate(activeInstallment.original_due_date)}</p>
                )}
              </div>
              <FormSection title="Nova data" icon={<CalendarClock size={16} />}>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Nova Data de Vencimento</label>
                  <input type="date" value={prorogueDate} onChange={(e) => setProrogueDate(e.target.value)} className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10" />
                </div>
              </FormSection>
              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
                <button
                  type="button"
                  onClick={() => setProrogueModalOpen(false)}
                  className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
                >
                  <X size={16} />
                  Cancelar
                </button>
                <BtnAcao slug="receivables.update" type="button" className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none" disabled={!prorogueDate} onClick={async () => {
                const basePayload: any = {
                  dueDate: prorogueDate,
                  status: 'Prorrogada',
                }
                if (!activeInstallment.original_due_date) {
                  basePayload.original_due_date = activeInstallment.dueDate
                }
                const fullPayload: any = {
                  ...basePayload,
                  due_date_adjusted_at: new Date().toISOString(),
                  due_date_adjusted_by: user?.id ?? null,
                  due_date_reason: 'Prorrogação de vencimento'
                }
                let { error } = await supabase
                  .from('installments')
                  .update(fullPayload)
                  .eq('id', activeInstallment.id)
                if (error) {
                  // Fallback se colunas de auditoria do ajuste ainda não existirem no banco
                  ({ error } = await supabase
                    .from('installments')
                    .update(basePayload)
                    .eq('id', activeInstallment.id))
                }
                if (error) {
                  toast.error(error?.message || 'Erro ao prorrogar parcela')
                  console.error('Erro ao prorrogar parcela:', error)
                } else {
                  toast.success('Parcela prorrogada com sucesso!')
                  setProrogueModalOpen(false)
                  if (selectedContract?.id) fetchInstallmentsForContract(selectedContract.id)
                  fetchContracts()
                  fetchDashboardMetrics()
                }
              }}><Check size={16} /> Salvar</BtnAcao>
              </div>
            </div>
          )}
        </Modal>

        <Modal isOpen={adjustModalOpen} onClose={() => setAdjustModalOpen(false)} title="Ajustar previsão de recebimento" className="max-w-2xl">
          {activeInstallment && (
            <div className="space-y-4">
              <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Parcela {getInstallmentLabel(activeInstallment)}</p>
                <p className="mt-1 truncate text-sm font-bold text-slate-900">{selectedContract?.clients?.name}</p>
                <div className="mt-3 space-y-1 text-sm">
                  <p><span className="text-slate-500">Data prevista atual:</span> <strong className="text-slate-700">{formatDate(activeInstallment.dueDate)}</strong></p>
                  {activeInstallment.original_due_date && (
                    <p><span className="text-slate-500">Data original:</span> <strong className="text-slate-700">{formatDate(activeInstallment.original_due_date)}</strong></p>
                  )}
                </div>
              </div>

              <FormSection title="Ajuste de previsão" icon={<CalendarClock size={16} />}>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Nova data prevista de recebimento *</label>
                <input type="date" value={adjustDate} onChange={(e) => setAdjustDate(e.target.value)} className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10" />
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Motivo do ajuste *</label>
                <select value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10">
                  <option value="">Selecione...</option>
                  <option value="Decisão judicial sem data precisa">Decisão judicial sem data precisa</option>
                  <option value="Aguardando deferimento/agenda do INSS">Aguardando deferimento/agenda do INSS</option>
                  <option value="Data precisa informada em decisão/despacho">Data precisa informada em decisão/despacho</option>
                  <option value="Acordo homologado">Acordo homologado</option>
                  <option value="Previsão administrativa/financeira">Previsão administrativa/financeira</option>
                  <option value="Outro">Outro</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Observação (opcional)</label>
                <textarea value={adjustNotes} onChange={(e) => setAdjustNotes(e.target.value)} rows={3} className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10" placeholder="Detalhes do ajuste, nº do despacho, informação do INSS etc." />
              </div>
              </FormSection>

              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-2 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:gap-3 sm:px-6 sm:py-4">
                {activeInstallment.original_due_date && String(activeInstallment.original_due_date).split('T')[0] !== String(activeInstallment.dueDate || '').split('T')[0] && (
                  <BtnAcao
                    slug="receivables.update"
                    type="button"
                    className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4 sm:text-sm"
                    onClick={async () => {
                      const basePayload: any = {
                        dueDate: String(activeInstallment.original_due_date).split('T')[0],
                      }
                      const fullPayload: any = {
                        ...basePayload,
                        due_date_adjusted_at: new Date().toISOString(),
                        due_date_adjusted_by: user?.id ?? null,
                        due_date_reason: 'Restaurada data original'
                      }
                      let { error } = await supabase
                        .from('installments')
                        .update(fullPayload)
                        .eq('id', activeInstallment.id)
                      if (error) {
                        ({ error } = await supabase
                          .from('installments')
                          .update(basePayload)
                          .eq('id', activeInstallment.id))
                      }
                      if (error) {
                        toast.error(error?.message || 'Erro ao restaurar data original')
                        console.error('Erro ao restaurar data original:', error)
                      } else {
                        toast.success('Data original restaurada')
                        setAdjustModalOpen(false)
                        if (selectedContract?.id) fetchInstallmentsForContract(selectedContract.id)
                        fetchContracts()
                        fetchDashboardMetrics()
                      }
                    }}
                  >
                    Restaurar original
                  </BtnAcao>
                )}
                <button
                  type="button"
                  onClick={() => setAdjustModalOpen(false)}
                  className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
                >
                  <X size={16} />
                  Cancelar
                </button>
                <BtnAcao
                  slug="receivables.update"
                  type="button"
                  className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
                  disabled={!adjustDate || !adjustReason}
                  onClick={async () => {
                    const reason = adjustNotes.trim() ? `${adjustReason} - ${adjustNotes.trim()}` : adjustReason
                    const basePayload: any = {
                      dueDate: adjustDate,
                    }
                    if (!activeInstallment.original_due_date) {
                      basePayload.original_due_date = activeInstallment.dueDate
                    }
                    const fullPayload: any = {
                      ...basePayload,
                      due_date_adjusted_at: new Date().toISOString(),
                      due_date_adjusted_by: user?.id ?? null,
                      due_date_reason: reason
                    }
                    let { error } = await supabase
                      .from('installments')
                      .update(fullPayload)
                      .eq('id', activeInstallment.id)
                    if (error) {
                      // Fallback se colunas de auditoria do ajuste ainda não existirem no banco
                      ({ error } = await supabase
                        .from('installments')
                        .update(basePayload)
                        .eq('id', activeInstallment.id))
                    }
                    if (error) {
                      toast.error(error?.message || 'Erro ao ajustar previsão')
                      console.error('Erro ao ajustar previsão:', error)
                    } else {
                      toast.success('Previsão de recebimento atualizada')
                      setAdjustModalOpen(false)
                      if (selectedContract?.id) fetchInstallmentsForContract(selectedContract.id)
                      fetchContracts()
                      fetchDashboardMetrics()
                    }
                  }}
                >
                  <Check size={16} />
                  Salvar
                </BtnAcao>
              </div>
            </div>
          )}
        </Modal>

        {activeInstallment && (
          <ReverseInstallmentModal
            key={`${activeInstallment.id}-${collapseMode ? 'colapso' : 'estorno'}-${reverseOpenToken}`}
            isOpen={reverseModalOpen}
            onClose={() => { setReverseModalOpen(false); setCollapseMode(false); setCollapseCount(0) }}
            installmentId={activeInstallment.id}
            installmentLabel={getInstallmentLabel(activeInstallment)}
            clientName={selectedContract?.clients?.name}
            bankAccounts={bankAccounts}
            collapseMode={collapseMode}
            collapseCount={collapseCount}
            userId={user?.id || null}
            onSuccess={() => {
              if (selectedContract?.id) fetchInstallmentsForContract(selectedContract.id)
              fetchContracts()
              fetchDashboardMetrics()
            }}
          />
        )}

        <ContractStatementModal 
          isOpen={statementModalOpen} 
          onClose={() => setStatementModalOpen(false)} 
          contractId={selectedContract?.id}
          contractTitle={`${selectedContract?.processNumber || 'Sem Processo'} - ${selectedContract?.clients?.name || 'Sem Cliente'}`}
          contractNumber={selectedContract?.contracts?.contractNumber}
          processNumber={selectedContract?.processNumber}
        />
      </div>
    </DashboardLayout>
  )
}



