'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { BtnAcao } from '@/components/BtnAcao'
import { 
  DollarSign, 
  ArrowUpCircle, 
  ArrowDownCircle, 
  Download,
  MoreVertical,
  ChevronsUpDown,
  Layers,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  Plus,
  Trash2,
  Edit2,
  AlertTriangle,
  FileText,
  User,
  Search,
  History,
  Wallet,
  X,
  Ban,
  Eye,
  EyeOff,
  Scale,
  Gift,
  Printer,
  Receipt,
  Stethoscope,
  Check
} from 'lucide-react'
import { DiseaseSelector } from '@/components/diseases/DiseaseSelector'
import toast from 'react-hot-toast'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { BirthdayCardGenerator } from '@/components/BirthdayCardGenerator'
import { KPICard } from '@/components/ui/KPICard'
import { supabase, isSupabaseConfigured, processContractCancellation } from '@/lib/supabase'
import { cn, formatProcessNumber, formatDate, formatCurrency, formatCurrencyEditable, removeAccents, getStatusColor, getTodayBR, isContractQuitado, formatInstallmentStatus } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { AutoResizeText } from '@/components/ui/AutoResizeText'
import { ContractNumberBadge } from '@/components/ui/ContractNumberBadge'
import { groupContracts, type StatusGroupKey } from './_lib/contractGrouping'
import { ReceiptModal } from '@/components/receipts/ReceiptModal'
import type { ReceiptData } from '@/lib/receipt'

interface Contract {
  id: number
  client_id: number | null
  product_id?: number | null
  status: string
  launchDate: string
  contractDate: string
  processNumber: string
  contractNumber?: string
  contractValue: number
  base_comissao: number
  paymentMethod: string
  installmentsCount: number
  contractSigned: boolean
  proxySigned: boolean
  inssProtocol: string
  inssNB?: string
  gpsGenerated: boolean
  gps_generated_status: boolean
  gpsPaid: boolean
  inssDeferred: boolean
  childbirthDate: string
  rn_birth_date?: string | null
  rn_name?: string | null
  rn_sex?: string | null
  indicator_id: number | null
  commissionPercent: number
  commissionValue: number
  amountReceivable: number
  amountReceived: number
  observations: string
  isProBono?: boolean
  isFinanced?: boolean
  gps_forecast_date?: string | null
  gps_payment_date?: string | null
  gps_value?: number | null
  gps_paid_value?: number | null
  lawyer_id?: number | null
  created_at: string
  clients?: { name: string }
  indicators?: { name: string }
  products?: { name: string, law_areas?: { name: string } }
  installments?: Installment[]
  product?: string
  lawArea?: string
}

interface Installment {
  id?: number
  contract_id?: number
  installmentNumber: number
  dueDate: string
  original_due_date?: string
  amount: number
  amountPaid: number
  status: string
  interest: number
  fine: number
}

interface Disease {
  id: string
  cid_code: string
  description: string
}

interface Product {
  id: number
  name: string
  law_area_id: number | null
  law_areas?: { name: string }
}

const OPEN_INSTALLMENT_STATUSES = ['Aberto', 'Atrasada', 'Prorrogada']
const DISPLAY_INSTALLMENT_STATUSES = ['Aberto', 'Atrasada', 'Prorrogada', 'Estornado']

// Cores de situação preservadas do sistema, agora em pills com dot.
const CONTRACT_STATUS_TONES: Record<string, { pill: string; dot: string }> = {
  Normal: { pill: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  Prorrogado: { pill: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  Quitado: { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  Cancelado: { pill: 'border-rose-200 bg-rose-100 text-rose-700 line-through', dot: 'bg-rose-400' },
  'Pro Bono': { pill: 'border-violet-200 bg-violet-50 text-violet-700', dot: 'bg-violet-500' },
  Financiado: { pill: 'border-cyan-200 bg-cyan-50 text-cyan-700', dot: 'bg-cyan-500' },
  Parcial: { pill: 'border-cyan-200 bg-cyan-50 text-cyan-700', dot: 'bg-cyan-500' },
  Estornado: { pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
}

const DEFAULT_STATUS_TONE = {
  pill: 'border-slate-200 bg-slate-50 text-slate-600',
  dot: 'bg-slate-400',
}

function getContractStatusTone(status: string) {
  return CONTRACT_STATUS_TONES[status] ?? DEFAULT_STATUS_TONE
}

function getNextInstallmentByDueDate(
  installments: Installment[] | undefined,
  statuses: readonly string[]
): Installment | undefined {
  let next: Installment | undefined
  let minTime = Infinity
  for (const installment of installments || []) {
    if (!statuses.includes(installment.status)) continue
    const time = new Date(installment.dueDate).getTime()
    if (time < minTime) {
      minTime = time
      next = installment
    }
  }
  return next
}

function CurrencyInput({ value, onChange, disabled, className, placeholder }: any) {
  const [displayValue, setDisplayValue] = useState('')

  useEffect(() => {
    if (value !== undefined && value !== null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDisplayValue(formatCurrencyEditable(value))
    } else {
      setDisplayValue('')
    }
  }, [value])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let val = e.target.value.replace(/\D/g, '')
    if (!val) {
      setDisplayValue('')
      onChange(0)
      return
    }
    const num = Number(val) / 100
    setDisplayValue(formatCurrencyEditable(num))
    onChange(num)
  }

  return (
    <input
      type="text"
      className={className}
      value={displayValue}
      onChange={handleChange}
      disabled={disabled}
      placeholder={placeholder}
    />
  )
}

import { useAuth } from '@/lib/auth'

function ClientCombobox({ clients, value, onChange }: { clients: {id: number, name: string, document?: string}[], value: number | null, onChange: (id: number | null) => void }) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const wrapperRef = React.useRef<HTMLDivElement>(null)

  // Sync searchTerm with value only when value changes externally
  useEffect(() => {
    const client = clients.find(c => c.id === value)
    if (client) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSearchTerm(client.name)
    } else if (value === null) {
      setSearchTerm('')
    }
  }, [value, clients])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false)
        // Revert to selected value name if no new selection was made
        const client = clients.find(c => c.id === value)
        setSearchTerm(client ? client.name : '')
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [clients, value])

  const filteredClients = clients.filter(client => {
    const term = removeAccents(searchTerm).toLowerCase()
    if (!term) return true

    const nameMatch = removeAccents(client.name?.toLowerCase() || '').includes(term)
    const docMatch = removeAccents(client.document?.toLowerCase() || '').includes(term)
    
    // Only match by digits if search term has digits to avoid matching everyone when typing letters
    const searchDigits = term.replace(/\D/g, '')
    const docDigitsMatch = searchDigits.length > 0 && 
      (client.document?.replace(/\D/g, '') || '').includes(searchDigits)

    return nameMatch || docMatch || docDigitsMatch
  })

  return (
    <div className="relative" ref={wrapperRef}>
      <div className="relative">
        <input
          type="text"
          className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 pl-10"
          placeholder="Buscar cliente por nome ou CPF/CNPJ..."
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value)
            setIsOpen(true)
            // We don't call onChange(null) here to avoid clearing the parent state 
            // and triggering the useEffect that would reset our searchTerm
          }}
          onFocus={() => setIsOpen(true)}
        />
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
        {searchTerm && (
            <button 
                type="button"
                onClick={() => {
                    onChange(null)
                    setSearchTerm('')
                    setIsOpen(true)
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
                <X size={16} />
            </button>
        )}
      </div>

      {isOpen && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-60 overflow-auto">
          {filteredClients.length > 0 ? (
            filteredClients.map(client => (
              <button
                key={client.id}
                type="button"
                className="w-full text-left px-4 py-3 hover:bg-slate-50 flex flex-col border-b border-slate-50 last:border-0"
                onClick={() => {
                  onChange(client.id)
                  setSearchTerm(client.name)
                  setIsOpen(false)
                }}
              >
                <span className="font-medium text-slate-900">{client.name}</span>
                {client.document && (
                  <span className="text-xs text-slate-500">CPF/CNPJ: {client.document}</span>
                )}
              </button>
            ))
          ) : (
            <div className="px-4 py-3 text-sm text-slate-500 text-center">
              Nenhum cliente encontrado.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function FinanceiroPage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { isVisible, toggleVisibility } = usePrivacy()
  const { user } = useAuth()
  const [contracts, setContracts] = useState<Contract[]>([])
  const [clients, setClients] = useState<{id: number, name: string, document?: string}[]>([])
  const [indicators, setIndicators] = useState<{id: number, name: string}[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [lawyers, setLawyers] = useState<any[]>([])
  const [filter, setFilter] = useState('Todos')
  const [searchTerm, setSearchTerm] = useState('')
  const [groupByStatus, setGroupByStatus] = useState(true)
  const [sortConfig, setSortConfig] = useState<{ key: string | null; direction: 'asc' | 'desc' }>({ key: null, direction: 'asc' });

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const getSortIcon = (key: string) => {
    if (sortConfig.key !== key) {
      return <ChevronsUpDown size={13} className="ml-1 inline text-slate-300" />;
    }
    return sortConfig.direction === 'asc'
      ? <ArrowUpCircle size={14} className="ml-1 inline text-blue-600" />
      : <ArrowDownCircle size={14} className="ml-1 inline text-blue-600" />;
  };

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [selectedContractDiseases, setSelectedContractDiseases] = useState<Disease[]>([])
  const [selectedMaternityClient, setSelectedMaternityClient] = useState<{name: string, id: string} | null>(null)
  const [estornoModalOpen, setEstornoModalOpen] = useState(false)
  const [estornoIndex, setEstornoIndex] = useState<number | null>(null)
  const [estornoReason, setEstornoReason] = useState('')
  const [estornoObs, setEstornoObs] = useState('')
  const [editingContract, setEditingContract] = useState<Contract | null>(null)
  const [selectedContractPanel, setSelectedContractPanel] = useState<Contract | null>(null)
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [receiptTituloData, setReceiptTituloData] = useState<ReceiptData | null>(null)

  const contractIsQuitadoForReceipt = (contract: Contract) =>
    contract.status !== 'Cancelado' &&
    (contract.status === 'Quitado' ||
      (Number(contract.contractValue || 0) > 0 &&
        Number(contract.amountReceived || 0) >= Number(contract.contractValue || 0)))

  const openContractReceipt = async (contract: Contract) => {
    let document: string | undefined
    if (contract.client_id) {
      try {
        const { data } = await supabase
          .from('clients')
          .select('document')
          .eq('id', contract.client_id)
          .maybeSingle()
        document = data?.document || undefined
      } catch {
        document = undefined
      }
    }
    const installments = contract.installments || []
    const paidCount = installments.filter((i) => i.status === 'Quitado').length
    setReceiptTituloData({
      kind: 'titulo',
      number: `2026-${1500 + Number(contract.id || 0)}`,
      clientName: contract.clients?.name || 'Cliente não vinculado',
      clientDocument: document,
      contractLabel: `Contrato #${contract.contractNumber || contract.id}`,
      processNumber: contract.processNumber || undefined,
      installmentLabel:
        installments.length > 0
          ? `${paidCount}/${installments.length} parcelas quitadas`
          : contract.installmentsCount
            ? `${contract.installmentsCount}/${contract.installmentsCount} parcelas quitadas`
            : 'Quitação total',
      amount:
        Number(contract.amountReceived || 0) > 0
          ? Number(contract.amountReceived || 0)
          : Number(contract.contractValue || 0),
      paymentMethod: contract.paymentMethod || undefined,
      paymentDate: getTodayBR(),
    })
    setReceiptModalOpen(true)
  }
  
  // Cancel Contract State
  const [cancelModalOpen, setCancelModalOpen] = useState(false)
  const [contractToCancel, setContractToCancel] = useState<Contract | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelConfirmation, setCancelConfirmation] = useState('')
  const [cancelError, setCancelError] = useState('')

  // Cash Flow Integration State
  const [bankAccounts, setBankAccounts] = useState<any[]>([])

  const [mounted, setMounted] = useState(false)

  // Form State
  const [formData, setFormData] = useState<Partial<Contract> & { product_id?: number | null, hasGpsControl?: boolean }>({
    client_id: null,
    product_id: null,
    status: 'Aberto',
    product: '',
    launchDate: getTodayBR(),
    contractDate: getTodayBR(),
    lawArea: '',
    processNumber: '',
    contractValue: 0,
    base_comissao: 0,
    paymentMethod: 'À Vista',
    installmentsCount: 1,
    isProBono: false,
    isFinanced: false,
    hasGpsControl: false,
    gps_forecast_date: null,
    gps_payment_date: null,
    gps_value: null,
    contractSigned: false,
    proxySigned: false,
    inssProtocol: '',
    inssNB: '',
    gpsGenerated: false,
    gpsPaid: false,
    inssDeferred: false,
    childbirthDate: '',
    rn_birth_date: '',
    rn_name: '',
    rn_sex: '',
    indicator_id: null,
    commissionPercent: 0,
    commissionValue: 0,
    amountReceivable: 0,
    amountReceived: 0,
    lawyer_id: null as number | null,
    observations: ''
  })
  const [installments, setInstallments] = useState<Installment[]>([])
  const installmentsRef = useRef<Installment[]>(installments)

  const isMaternidade = formData.product?.toLowerCase().includes('maternidade');

  useEffect(() => {
    installmentsRef.current = installments
  }, [installments])

  useEffect(() => {
    const fetchData = async () => {
    if (!isSupabaseConfigured) {
      setMounted(true)
      return
    }

    const currentEnv = document.documentElement.dataset.env || 'production';
    console.log('Fetching data for environment:', currentEnv);

    const [contractsRes, clientsRes, indicatorsRes, productsRes, accountsRes, lawyersRes] = await Promise.all([
        supabase.from('contracts').select('*, clients(name), indicators(name), installments(*)').order('created_at', { ascending: false }),
        supabase.from('clients').select('id, name, document').order('name'),
        supabase.from('indicators').select('id, name').order('name'),
        supabase.from('products').select('*, law_areas(name)').order('name'),
        supabase.from('bank_accounts').select('id, name').order('name'),
        supabase.from('lawyers').select('id, user_id, users:user_id(name)')
      ])
      
      console.log('[Contratos] Dados recebidos do Supabase:', {
        contractsCount: contractsRes.data?.length,
        firstContract: contractsRes.data?.[0]
      });
      
      if (contractsRes.error) console.error('Error fetching contracts:', contractsRes.error)
      else setContracts(contractsRes.data || [])

      if (clientsRes.data) setClients(clientsRes.data)
      if (indicatorsRes.data) setIndicators(indicatorsRes.data)
      if (productsRes.data) setProducts(productsRes.data)
      if (accountsRes.data) setBankAccounts(accountsRes.data)
      if (lawyersRes.data) setLawyers(lawyersRes.data)

      setMounted(true)
    }

    fetchData()
  }, [])

  const reloadContracts = async () => {
    const { data, error } = await supabase
      .from('contracts')
      .select('*, clients(name), indicators(name), installments(*)')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error reloading contracts:', error)
      return
    }

    setContracts(data || [])
  }

  const calculatedCommission = (Number(formData.base_comissao || 0) * Number(formData.commissionPercent || 0)) / 100

  const generateInstallments = () => {
    // Prevent accidental overwrite
    if (installments.length > 0) {
      if (!window.confirm("Já existe um cronograma gerado. Deseja sobrescrevê-lo?")) {
        return;
      }
    }

    const isProBono = formData.isProBono
    const totalValue = isProBono ? 0 : Number(formData.contractValue || 0)
    
    if ((formData.paymentMethod === 'Parcelado' && formData.installmentsCount) || formData.paymentMethod === 'À Prazo') {
      const count = formData.paymentMethod === 'À Prazo' ? 1 : Number(formData.installmentsCount)
      const baseVal = Math.floor((totalValue / count) * 100) / 100
      const newInstallments: Installment[] = []
      
      let currentDate = new Date(formData.contractDate || new Date())
      
      for (let i = 1; i <= count; i++) {
        currentDate.setMonth(currentDate.getMonth() + 1)
        const isLast = i === count
        const amount = isLast ? Number((totalValue - (baseVal * (count - 1))).toFixed(2)) : baseVal

        newInstallments.push({
          installmentNumber: i,
          dueDate: currentDate.toISOString().split('T')[0],
          original_due_date: currentDate.toISOString().split('T')[0],
          amount: amount,
          amountPaid: isProBono ? amount : 0,
          status: isProBono ? 'Quitado' : 'Aberto',
          interest: 0,
          fine: 0
        })
      }
      setInstallments(newInstallments)
    } else if (formData.paymentMethod === 'À Vista') {
      setInstallments([{
        installmentNumber: 1,
        dueDate: formData.contractDate || getTodayBR(),
        original_due_date: formData.contractDate || getTodayBR(),
        amount: totalValue,
        amountPaid: isProBono ? totalValue : 0,
        status: isProBono ? 'Quitado' : 'Aberto',
        interest: 0,
        fine: 0
      }])
    }
  }

  const handleProductChange = (productId: number | null) => {
    if (!productId) {
      setFormData({
        ...formData,
        product_id: null,
        product: '',
        lawArea: ''
      })
      return
    }
    const product = products.find(p => p.id === productId)
    if (product) {
      setFormData({
        ...formData,
        product_id: product.id,
        product: product.name,
        lawArea: product.law_areas?.name || ''
      })
    } else {
      setFormData({
        ...formData,
        product_id: null,
        product: '',
        lawArea: ''
      })
    }
  }

  const handleOpenModal = async (contract?: Contract) => {
    if (contract) {
      if (contract.status === 'Quitado' || contract.status === 'Cancelado') {
        toast.error(`Contratos com status '${contract.status}' não podem ser editados.`);
        return;
      }
      setEditingContract(contract)
      setSelectedMaternityClient(null)
      
      // Resolve product and law area from the products list
      const product = products.find(p => p.id === contract.product_id)
      
      setFormData({
        ...contract,
        product: product?.name || '',
        lawArea: product?.law_areas?.name || '',
        hasGpsControl: !!(contract.gps_forecast_date || contract.gpsGenerated || contract.gpsPaid || contract.gps_value),
        inssNB: contract.inssNB || ''
      })
      // Fetch installments for this contract
      if (isSupabaseConfigured) {
        const [instRes, disRes] = await Promise.all([
          supabase.from('installments').select('*').eq('contract_id', contract.id).order('installmentNumber'),
          supabase.from('contract_diseases').select('disease_id, diseases(*)').eq('contract_id', contract.id)
        ])
        if (instRes.data) setInstallments(instRes.data)
        setSelectedContractDiseases(disRes.data?.map((d: any) => d.diseases) || [])
      }
    } else {
      setEditingContract(null)
      setSelectedMaternityClient(null)
      setSelectedContractDiseases([])
      setFormData({
        client_id: null,
        product_id: null,
        product: '',
        launchDate: getTodayBR(),
        contractDate: getTodayBR(),
        lawArea: '',
        processNumber: '',
        contractValue: 0,
        paymentMethod: 'À Vista',
        installmentsCount: 1,
        contractSigned: false,
        proxySigned: false,
        inssProtocol: '',
        inssNB: '',
        hasGpsControl: false,
        gpsGenerated: false,
        gps_generated_status: false,
        gpsPaid: false,
        gps_forecast_date: null,
        gps_payment_date: null,
        gps_value: null,
        inssDeferred: false,
        childbirthDate: '',
        indicator_id: null,
        commissionPercent: 0,
        commissionValue: 0,
        amountReceivable: 0,
        amountReceived: 0,
        lawyer_id: null,
        observations: ''
      })
      setInstallments([])
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (editingContract && (editingContract.status === 'Quitado' || editingContract.status === 'Cancelado' || (editingContract.amountReceived || 0) > 0)) {
      alert('Não é possível editar um contrato que já possui pagamentos, está Quitado ou Cancelado.')
      return
    }

    if (!formData.client_id) {
      alert('Por favor, selecione um cliente.')
      return
    }

    if (!isSupabaseConfigured) {
      alert('Supabase não configurado.')
      return
    }

    // Segunda via de cancelamento: usa o mesmo fluxo transacional da lista
    if (editingContract && formData.status === 'Cancelado' && String(editingContract.status || '').toLowerCase() !== 'cancelado') {
      try {
        await processContractCancellation(
          editingContract.id,
          'Cancelamento solicitado na edição do contrato.',
          user?.id || null
        )
        await reloadContracts()
        setIsModalOpen(false)
      } catch (error: any) {
        alert(`Erro ao cancelar contrato: ${error?.message || 'Tente novamente.'}`)
      }
      return
    }

    const isMaternidade = formData.product?.toLowerCase().includes('maternidade')

    if (isMaternidade && !formData.childbirthDate) {
      alert('Para o produto Salário-Maternidade, a Previsão Nascimento é obrigatória.')
      return
    }

    // Calculate amount received and receivable based on installments
    const currentInstallments = installmentsRef.current
    const received = currentInstallments.reduce((acc, i) => acc + Number(i.amountPaid || 0), 0)
    // Receivable is contract value minus received
    const receivable = Math.max(0, Number(formData.contractValue || 0) - received)

    // Determine contract status based on installments
    let contractStatus = formData.status || 'Aberto'
    if (contractStatus !== 'Cancelado') {
      const allCanceled = currentInstallments.length > 0 && currentInstallments.every(i => ['cancelado', 'cancelada'].includes(String(i.status || '').toLowerCase()))
      const allPaid = currentInstallments.length > 0 && currentInstallments.every(i => i.status === 'Quitado' || i.status === 'Cancelado') && currentInstallments.some(i => i.status === 'Quitado')
      const somePaid = currentInstallments.some(i => i.amountPaid > 0)
      const hasEstornado = currentInstallments.some(i => {
        const s = i.status?.toLowerCase().trim();
        return s === 'estornado' || s === 'estornada' || s === 'estorno';
      });
      const hasProrrogado = currentInstallments.some(i => {
        const s = i.status?.toLowerCase().trim();
        return s === 'prorrogada' || s === 'prorrogado';
      });
      
      if (hasEstornado) {
        contractStatus = 'Estornado'
      } else if (allCanceled) {
        contractStatus = 'Cancelado'
      } else if (hasProrrogado) {
        contractStatus = 'Prorrogado'
      } else if (allPaid) {
        contractStatus = 'Quitado'
      } else if (somePaid) {
        contractStatus = 'Parcial'
      } else {
        contractStatus = 'Aberto'
      }
    }

    const contractData = {
      client_id: formData.client_id,
      product_id: formData.product_id,
      product: formData.product || 'Não informado',
      lawArea: formData.lawArea || 'Não informada',
      status: formData.isProBono ? 'Quitado' : contractStatus,
      launchDate: formData.launchDate || null,
      contractDate: formData.contractDate || null,
      processNumber: formData.processNumber || null,
      contractValue: formData.contractValue || 0,
      base_comissao: formData.base_comissao || 0,
      paymentMethod: formData.paymentMethod || 'À Vista',
      installmentsCount: formData.paymentMethod === 'Parcelado' ? (formData.installmentsCount || 1) : 1,
      isProBono: formData.isProBono || false,
      isFinanced: formData.isFinanced || false,
      contractSigned: formData.contractSigned || false,
      proxySigned: formData.proxySigned || false,
      inssProtocol: formData.inssProtocol || null,
      inssNB: formData.inssNB || null,
      gpsGenerated: formData.hasGpsControl ? (formData.gpsGenerated || false) : false,
      gps_generated_status: formData.hasGpsControl ? (formData.gps_generated_status || false) : false,
      gpsPaid: formData.hasGpsControl ? (formData.gpsPaid || false) : false,
      gps_forecast_date: formData.hasGpsControl ? (formData.gps_forecast_date || null) : null,
      gps_payment_date: formData.hasGpsControl ? (formData.gps_payment_date || null) : null,
      gps_value: formData.hasGpsControl ? (formData.gps_value || null) : null,
      gps_paid_value: formData.hasGpsControl ? (formData.gps_paid_value || null) : null,
      inssDeferred: formData.inssDeferred || false,
      childbirthDate: isMaternidade ? (formData.childbirthDate || null) : null,
      rn_birth_date: isMaternidade ? (formData.rn_birth_date || null) : null,
      rn_name: isMaternidade ? (formData.rn_name || null) : null,
      rn_sex: isMaternidade ? (formData.rn_sex || null) : null,
      indicator_id: formData.indicator_id || null,
      lawyer_id: formData.lawyer_id || null,
      commissionPercent: formData.isProBono ? 0 : (formData.commissionPercent || 0),
      commissionValue: formData.isProBono ? 0 : calculatedCommission,
      amountReceivable: formData.isProBono ? 0 : receivable,
      amountReceived: formData.isProBono ? 0 : received,
      observations: formData.isProBono 
        ? (formData.observations ? `PROBONO - ${formData.observations}` : 'PROBONO') 
        : formData.isFinanced
          ? (formData.observations ? `FINANCIADO - ${formData.observations}` : 'FINANCIADO')
          : (formData.observations || null),
      updated_by: user?.id || null
    }

    if (!editingContract) {
      (contractData as any).created_by = user?.id || null
    }

    console.log('[Contratos] Iniciando salvamento do contrato. FormData:', JSON.stringify(formData, null, 2));
    console.log('[Contratos] Payload final (contractData):', JSON.stringify(contractData, null, 2));
    
    if (editingContract) {
      console.log('[Contratos] Atualizando contrato ID:', editingContract.id);
      const { data: cData, error: cError } = await supabase
        .from('contracts')
        .update(contractData)
        .eq('id', editingContract.id)
        .select('*, clients(name), indicators(name)')
      
      if (cError) {
        console.error('[Contratos] Erro ao atualizar contrato:', cError);
        alert(`Erro ao atualizar contrato: ${cError.message}`)
        return
      }
      console.log('[Contratos] Contrato atualizado com sucesso:', cData);

      // Update installments
      // Use upsert logic instead of delete/recreate to preserve IDs and payment history
      console.log('Installments to upsert:', installments);
      
      // 1. Delete all 'Aberto' installments (unpaid) for this contract, using IDs to ensure robustness
      console.log('Fetching unpaid installments for contract:', editingContract.id);
      
      const { data: allExisting, error: fetchErr } = await supabase.from('installments')
        .select('id, amountPaid, installmentNumber, status')
        .eq('contract_id', editingContract.id);
      
      if (fetchErr) {
        console.error('Error fetching installments for deletion:', fetchErr);
        alert(`Erro ao buscar parcelas para exclusão: ${fetchErr.message}`);
        return;
      }
      
      console.log('All existing installments:', allExisting);
      
      // Filter for those that are truly unpaid
      const toDeleteIds = allExisting?.filter((i: any) => {
           return Number(i.amountPaid || 0) < 0.01 && ['Aberto', 'aberto'].includes(i.status);
      }).map((i: any) => i.id);
      
      if (toDeleteIds && toDeleteIds.length > 0) {
        console.log('Deleting IDs:', toDeleteIds);
        const { error: deleteError } = await supabase.from('installments')
            .delete()
            .in('id', toDeleteIds);
        
        if (deleteError) {
          console.error('Error deleting installments:', deleteError);
          alert(`Erro ao limpar parcelas antigas: ${deleteError.message}`);
          return;
        }
        console.log('Deleted successfully.');
      } else {
        console.log('No unpaid installments found to delete.');
      }

      // 2. Upsert all installments from the current schedule
      const instData = installments.map(i => ({
        ...(i.id ? { id: i.id } : {}),
        contract_id: editingContract.id,
        installmentNumber: i.installmentNumber,
        dueDate: i.dueDate,
        amount: i.amount,
        amountPaid: i.amountPaid,
        status: i.status,
        interest: i.interest,
        fine: i.fine,
        updated_by: user?.id || null,
        created_by: i.id ? undefined : (user?.id || null)
      }))

      if (instData.length > 0) {
        console.log('Upserting instData:', instData);
        const { error: upsertError } = await supabase.from('installments').upsert(instData)
        if (upsertError) {
          console.error('Error upserting installments:', upsertError)
          alert(`Erro ao salvar parcelas: ${upsertError.message}`)
        }
      } else {
        console.log('No installments to upsert');
      }

      // Update diseases
      await supabase.from('contract_diseases').delete().eq('contract_id', editingContract.id)
      if (selectedContractDiseases.length > 0) {
        await supabase.from('contract_diseases').insert(selectedContractDiseases.map(d => ({ contract_id: editingContract.id, disease_id: d.id })))
      }
      
      if (cData && cData[0]) {
        setContracts(prev => prev.map(c => c.id === editingContract.id ? { ...cData[0], installments: installments } : c))
      }
      
      const today = getTodayBR();
      if (formData.rn_birth_date === today && formData.rn_name) {
         setSelectedMaternityClient({name: formData.rn_name, id: `maternity_${editingContract.id}`})
         setIsModalOpen(true)
      } else {
        setIsModalOpen(false)
      }
    } else {
      const { data: cData, error: cError } = await supabase
        .from('contracts')
        .insert([contractData])
        .select('*, clients(name), indicators(name)')
      
      if (cError) {
        console.error(cError)
        alert(`Erro ao criar contrato: ${cError.message}`)
        return
      }

      if (cData && cData[0]) {
        const newContractId = cData[0].id
        
        // Save diseases
        if (selectedContractDiseases.length > 0) {
          await supabase.from('contract_diseases').insert(selectedContractDiseases.map(d => ({ contract_id: newContractId, disease_id: d.id })))
        }

        const instData = currentInstallments.map(i => ({
          contract_id: newContractId,
          installmentNumber: i.installmentNumber,
          dueDate: i.dueDate,
          amount: i.amount,
          amountPaid: i.amountPaid,
          status: i.status,
          interest: i.interest,
          fine: i.fine,
          created_by: user?.id || null,
          updated_by: user?.id || null
        }))
        if (instData.length > 0) {
          const { error: iError } = await supabase.from('installments').insert(instData)
          if (iError) {
            console.error('Error creating installments:', iError)
            alert(`Contrato criado, mas erro ao gerar parcelas: ${iError.message}`)
          }
        }
        setContracts(prev => [{ ...cData[0], installments: currentInstallments }, ...prev])
      }
      
      const today = getTodayBR();
      if (formData.rn_birth_date === today && formData.rn_name) {
         setSelectedMaternityClient({name: formData.rn_name, id: `maternity_${cData[0].id}`})
         setIsModalOpen(true)
      } else {
        setIsModalOpen(false)
      }
    }
  }

  const handleCancelClick = async (e: React.MouseEvent, contract: Contract) => {
    e.preventDefault()
    e.stopPropagation()
    
    // Check if contract is already canceled or paid
    if (contract.status === 'Cancelado' || contract.status === 'Quitado') {
      alert(`Este contrato está com status '${contract.status}' e não pode ser cancelado.`)
      return
    }

    // Check if contract has any installments that are not in a pristine unpaid state
    const { data: insts, error } = await supabase.from('installments').select('*').eq('contract_id', contract.id)
    if (error) {
      console.error(error)
      alert('Erro ao verificar parcelas do contrato.')
      return
    }

    const allowedStatuses = ['aberto', 'atrasada', 'prorrogada', 'prorrogado']
    const hasNonCancellableInstallments = insts?.some((i: Installment) => !allowedStatuses.includes(i.status?.toLowerCase()) || i.amountPaid > 0)
    
    if (hasNonCancellableInstallments || isContractQuitado(contract.status, contract.contractValue, contract.amountReceived) || contract.status === 'Parcial') {
      alert('Não é possível cancelar títulos com pagamentos atrelados. Estorne os pagamentos primeiro.')
      return
    }

    setContractToCancel(contract)
    setCancelReason('')
    setCancelConfirmation('')
    setCancelError('')
    setCancelModalOpen(true)
  }

  const executeCancelContract = async () => {
    if (!contractToCancel) return
    
    if (!cancelReason.trim()) {
      setCancelError('A observação/motivo do cancelamento é obrigatória.')
      return
    }

    if (cancelConfirmation !== 'CANCELAR') {
      setCancelError('Digite CANCELAR para confirmar a operação.')
      return
    }

    try {
      if (isSupabaseConfigured) {
        await processContractCancellation(
          contractToCancel.id,
          cancelReason,
          user?.id || null
        )

        // Recarrega do banco: status, parcelas e valores vêm da função transacional
        await reloadContracts()

        setCancelModalOpen(false)
        setContractToCancel(null)
      }
    } catch (error: any) {
      console.error('Error canceling contract:', error)
      // Tenta extrair detalhes do erro, caso seja um objeto complexo
      const errorMessage = error?.message || (typeof error === 'string' ? error : 'Tente novamente.')
      setCancelError(`Erro ao cancelar contrato: ${errorMessage}`)
    }
  }

  const handleOpenEstorno = (index: number) => {
    setEstornoIndex(index)
    setEstornoReason('')
    setEstornoObs('')
    setEstornoModalOpen(true)
  }

  const handleConfirmEstorno = async () => {
    if (estornoIndex !== null) {
      const inst = installments[estornoIndex]
      
      if (!inst.id) {
        alert('Erro: ID da parcela não encontrado.')
        return
      }

      const accountId = bankAccounts[0]?.id
      if (!accountId) {
        alert('Selecione uma conta bancária para o lançamento do estorno.')
        return
      }

      // 1. Call RPC for transactional estorno
      if (isSupabaseConfigured) {
        try {
          const { data: rpcData, error: rpcError } = await supabase.rpc('process_installment_estorno', {
            p_installment_id: inst.id,
            p_reason: `${estornoReason} - ${estornoObs} (por ${user?.name})`,
            p_account_id: Number(accountId),
            p_user_id: user?.id || null
          })

          if (rpcError) throw rpcError

          // 2. Recarrega o estado real do banco: o gatilho v4 já gravou Estornado
          await reloadContracts()

          const { data: syncedInsts } = await supabase
            .from('installments')
            .select('*')
            .eq('contract_id', inst.contract_id)
            .order('installmentNumber')

          if (syncedInsts) setInstallments(syncedInsts)

          if (rpcData) {
            setFormData(prev => ({
              ...prev,
              amountReceived: rpcData.new_received,
              amountReceivable: rpcData.new_receivable,
              status: rpcData.new_status
            }))
          }

          setEstornoModalOpen(false)
          toast.success('Parcela estornada com sucesso!')
        } catch (err: any) {
          console.error('Error processing estorno:', err)
          alert(`Erro ao processar estorno: ${err.message || 'Erro desconhecido'}`)
        }
      }
    }
  }

  const updateInstallment = (index: number, field: string, value: any) => {
    let newInst = [...installments]
    const oldVal = newInst[index][field as keyof Installment]
    newInst[index] = { ...newInst[index], [field]: value }
    
    // Logic for prorrogação: if date changes and it's not paid, mark as Prorrogada
    if (field === 'dueDate' && oldVal !== value && (newInst[index].status === 'Aberto' || newInst[index].status === 'Atrasada')) {
      newInst[index].status = 'Prorrogada'
    }

    // Logic for partial payment / estorno
    if (field === 'status') {
      const s = String(value).toLowerCase().trim();
      if (s === 'aberto' || s === 'cancelado' || s === 'estornado' || s === 'estornada') {
        // Estorno ou cancelamento
        newInst[index].amountPaid = 0
      }
    }

    setInstallments(newInst)
  }

  const productMap = useMemo(() => {
    const map = new Map<number, Product>()
    for (const product of products) {
      if (!map.has(product.id)) map.set(product.id, product)
    }
    return map
  }, [products])

  const normalizedSearchTerm = useMemo(
    () => removeAccents(searchTerm).toLowerCase(),
    [searchTerm]
  )

  const nextInstallmentByContract = useMemo(() => {
    const map = new Map<number, Installment | undefined>()
    for (const contract of contracts) {
      map.set(contract.id, getNextInstallmentByDueDate(contract.installments, OPEN_INSTALLMENT_STATUSES))
    }
    return map
  }, [contracts])

  const displayInstallmentByContract = useMemo(() => {
    const map = new Map<number, Installment | undefined>()
    for (const contract of contracts) {
      map.set(contract.id, getNextInstallmentByDueDate(contract.installments, DISPLAY_INSTALLMENT_STATUSES))
    }
    return map
  }, [contracts])

  const filteredContracts = useMemo(() => {
    const term = normalizedSearchTerm
    const matched = contracts.filter(c => {
      const clientName = c.clients?.name || ''
      const productName = c.product_id != null ? (productMap.get(c.product_id)?.name || '') : ''

      const matchesSearch = removeAccents(clientName.toLowerCase() || '').includes(term) ||
                            removeAccents(productName.toLowerCase() || '').includes(term)

      if (filter === 'Todos') return matchesSearch
      if (filter === 'Pendentes Assinatura') return matchesSearch && !c.contractSigned
      if (filter === 'Salário-Maternidade') return matchesSearch && productName.includes('Salário-Maternidade')
      if (filter === 'Outros') return matchesSearch && !productName.includes('Salário-Maternidade')
      return matchesSearch
    })

    return matched.sort((a, b) => {
      if (sortConfig.key) {
        let valueA: any, valueB: any;
        if (sortConfig.key === 'client') {
          valueA = a.clients?.name || '';
          valueB = b.clients?.name || '';
        } else if (sortConfig.key === 'data') {
          valueA = a.launchDate;
          valueB = b.launchDate;
        } else if (sortConfig.key === 'valor') {
          valueA = a.contractValue;
          valueB = b.contractValue;
        } else if (sortConfig.key === 'vencimento') {
          const nextA = nextInstallmentByContract.get(a.id)
          const nextB = nextInstallmentByContract.get(b.id)
          valueA = nextA ? nextA.dueDate : '9999-12-31';
          valueB = nextB ? nextB.dueDate : '9999-12-31';
        } else if (sortConfig.key === 'receber') {
          valueA = a.amountReceivable;
          valueB = b.amountReceivable;
        }

        if (valueA < valueB) return sortConfig.direction === 'asc' ? -1 : 1;
        if (valueA > valueB) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      }

      const nextA = nextInstallmentByContract.get(a.id)
      const nextB = nextInstallmentByContract.get(b.id)
      const timeA = nextA ? new Date(nextA.dueDate).getTime() : Infinity
      const timeB = nextB ? new Date(nextB.dueDate).getTime() : Infinity

      return timeA - timeB
    })
  }, [contracts, productMap, normalizedSearchTerm, filter, sortConfig, nextInstallmentByContract])

  // Comparador das colunas usado apenas para ordenar dentro dos grupos.
  const contractGroupComparator = useMemo(() => {
    if (!sortConfig.key) return null
    const direction = sortConfig.direction === 'asc' ? 1 : -1
    const readValue = (contract: Contract) => {
      switch (sortConfig.key) {
        case 'client': return contract.clients?.name || ''
        case 'data': return contract.contractDate || contract.launchDate || ''
        case 'valor': return Number(contract.contractValue || 0)
        case 'vencimento': return nextInstallmentByContract.get(contract.id)?.dueDate || '9999-12-31'
        case 'receber': return Number(contract.amountReceivable || 0)
        default: return ''
      }
    }
    return (a: Contract, b: Contract) => {
      const valueA = readValue(a)
      const valueB = readValue(b)
      if (valueA < valueB) return -1 * direction
      if (valueA > valueB) return 1 * direction
      return 0
    }
  }, [sortConfig, nextInstallmentByContract])

  const contractGroups = useMemo(
    () => groupContracts(filteredContracts, { sort: sortConfig, compare: contractGroupComparator }),
    [filteredContracts, sortConfig, contractGroupComparator]
  )

  const contractListGroups = useMemo(() => {
    if (!groupByStatus) {
      return [{
        key: 'all' as const,
        meta: null,
        items: filteredContracts,
        count: filteredContracts.length,
        total: 0,
      }]
    }
    return contractGroups.filter(group => group.count > 0)
  }, [groupByStatus, contractGroups, filteredContracts])

  const isContractGroupSumVisible = (key: StatusGroupKey) => {
    if (key === 'open') return isVisible('finance_table_receivable')
    if (key === 'settled') return isVisible('finance_total_received')
    return isVisible('finance_table_value')
  }

  // Calculate totals from contracts
  const totals = useMemo(() => ({
    // "A Receber" = saldo ainda pendente. Contratos Quitado e Cancelado não
    // entram, alinhando o KPI ao de Contas a Receber.
    receivable: contracts.reduce((acc, c) => {
      const status = String(c.status || '').toLowerCase()
      if (status === 'cancelado' || status === 'quitado') return acc
      return acc + Number(c.amountReceivable || 0)
    }, 0),
    received: contracts.reduce((acc, c) => c.status === 'Cancelado' ? acc : acc + Number(c.amountReceived), 0),
    count: contracts.filter(c => c.status !== 'Cancelado').length,
  }), [contracts])
  const totalReceivable = totals.receivable
  const totalReceived = totals.received
  const totalContracts = totals.count

  const mrrValue = useMemo(() => {
    const today = new Date();
    const currentMonth = today.getMonth();
    const currentYear = today.getFullYear();
    const activeContracts = contracts.filter(c => c.status === 'Aberto' || c.status === 'Parcial');
    return activeContracts.reduce((acc, contract) => {
      const monthlyInstallments = (contract.installments || []).filter(inst => {
        const dueDate = new Date(inst.dueDate);
        return dueDate.getMonth() === currentMonth && dueDate.getFullYear() === currentYear && inst.status !== 'Quitado' && inst.status !== 'Cancelado';
      });
      return acc + monthlyInstallments.reduce((sum, inst) => sum + Number(inst.amount || 0), 0);
    }, 0);
  }, [contracts]);

  const renewalsCount = useMemo(() => {
    const activeContracts = contracts.filter(c => c.status === 'Aberto' || c.status === 'Parcial');
    const today = new Date();
    const next30Days = new Date();
    next30Days.setDate(today.getDate() + 30);

    return activeContracts.filter(contract => {
      const installments = (contract.installments || []).sort((a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime());
      const lastInstallment = installments[0];
      if (!lastInstallment) return false;
      const dueDate = new Date(lastInstallment.dueDate);
      return dueDate >= today && dueDate <= next30Days;
    }).length;
  }, [contracts]);

  // Cronograma do modal: somente parcelas do contrato em edição.
  // Parcelas recém-geradas localmente (ainda sem contract_id) são mantidas.
  const contractInstallments = useMemo(() => {
    const contractId = editingContract?.id
    return installments
      .filter((inst) => contractId == null || inst.contract_id == null || Number(inst.contract_id) === Number(contractId))
      .slice()
      .sort((a, b) => {
        const byDueDate = new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()
        if (byDueDate !== 0) return byDueDate
        return Number(a.installmentNumber || 0) - Number(b.installmentNumber || 0)
      })
  }, [installments, editingContract])

  // Calculate totals from installments for the modal header
  const financialSummary = useMemo(() => {
    const total = contractInstallments.reduce((acc, inst) => acc + Number(inst.amount || 0), 0)
    const saldoRemanescente = contractInstallments.reduce((acc, inst) => {
      const amount = Number(inst.amount || 0)
      const amountPaid = Number(inst.amountPaid || 0)
      return acc + Math.max(0, amount - amountPaid)
    }, 0)
    const liquidado = total - saldoRemanescente
    return { total, saldoRemanescente, liquidado }
  }, [contractInstallments])

  if (!mounted) return null

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-blue-800 text-sm">
          Recebimentos devem ser feitos exclusivamente no módulo &quot;Contas a Receber&quot;. Estornos podem ser feitos aqui ou em Contas a Receber.
        </div>
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader
              icon={DollarSign}
              title="Contratos"
              description="Gestão de contratos, honorários e comissões."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <Printer size={16} className="text-slate-400" />
              Imprimir
            </button>
            <BtnAcao
              slug="contracts.create"
              onClick={() => handleOpenModal()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Novo Contrato
            </BtnAcao>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KPICard 
            title="Contratos Ativos" 
            value={contracts.filter(c => c.status === 'Aberto' || c.status === 'Parcial').length} 
            icon={FileText} 
            color="blue" 
            isVisible={isVisible('contracts_active')}
            onToggleVisibility={() => toggleVisibility('contracts_active')}
          />
          <KPICard 
            title="Valor Mensal (MRR)" 
            value={formatCurrency(mrrValue, isVisible('contracts_mrr'))} 
            icon={DollarSign} 
            color="emerald" 
            isVisible={isVisible('contracts_mrr')}
            onToggleVisibility={() => toggleVisibility('contracts_mrr')}
          />
          <KPICard 
            title="Renovações (30d)" 
            value={renewalsCount} 
            icon={Calendar} 
            color="amber" 
            isVisible={isVisible('contracts_renewals')}
            onToggleVisibility={() => toggleVisibility('contracts_renewals')}
          />
          <KPICard 
            title="Pendentes Assinatura" 
            value={contracts.filter(c => !c.contractSigned).length} 
            icon={AlertCircle} 
            color="rose" 
            isVisible={isVisible('contracts_pending')}
            onToggleVisibility={() => toggleVisibility('contracts_pending')}
          />
          <KPICard 
            title="Total Recebido" 
            value={formatCurrency(totalReceived, isVisible('finance_total_received'))} 
            icon={ArrowUpCircle} 
            color="emerald" 
            isVisible={isVisible('finance_total_received')}
            onToggleVisibility={() => toggleVisibility('finance_total_received')}
          />
          <KPICard 
            title="A Receber" 
            value={formatCurrency(totalReceivable, isVisible('finance_total_receivable'))} 
            icon={Clock} 
            color="blue" 
            isVisible={isVisible('finance_total_receivable')}
            onToggleVisibility={() => toggleVisibility('finance_total_receivable')}
          />
          <KPICard 
            title="Contratos" 
            value={totalContracts} 
            icon={FileText} 
            color="slate" 
            isVisible={isVisible('finance_contracts')}
            onToggleVisibility={() => toggleVisibility('finance_contracts')}
          />
        </div>

        {!isSupabaseConfigured && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-800">
            <AlertTriangle className="text-amber-500 shrink-0" size={20} />
            <p className="text-sm">
              <strong>Supabase não configurado:</strong> Configure as variáveis de ambiente no painel do AI Studio para que os dados sejam salvos.
            </p>
          </div>
        )}

        {/* Toolbar SYNAPSE: busca, agrupamento e chips de filtro */}
        <div className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                placeholder="Buscar por cliente ou produto..." 
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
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
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Filtros</span>
            {['Todos', 'Pendentes Assinatura', 'Salário-Maternidade', 'Outros'].map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-bold transition-all",
                  filter === f 
                    ? "border-blue-500/30 bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm" 
                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
                )}
              >
                {f}
              </button>
            ))}
            <span className="ml-auto text-xs font-semibold text-slate-500">
              {filteredContracts.length} de {contracts.length}
            </span>
          </div>
        </div>

        <div className={cn('grid items-start gap-6', selectedContractPanel && 'xl:grid-cols-[minmax(0,1fr)_380px]')}>
          <div className="min-w-0">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <table className="w-full text-left border-collapse hidden md:table min-w-[800px]">
              <thead>
                <tr className="bg-slate-50/50 border-b border-slate-200 text-sm text-slate-500">
                  <th className="p-4 font-medium cursor-pointer hover:text-blue-600" onClick={() => requestSort('client')}>
                    Cliente / Produto {getSortIcon('client')}
                  </th>
                  <th className="p-4 font-medium cursor-pointer hover:text-blue-600" onClick={() => requestSort('data')}>
                    Data {getSortIcon('data')}
                  </th>
                  <th className="p-4 font-medium cursor-pointer hover:text-blue-600" onClick={() => requestSort('valor')}>
                    <div className="flex items-center gap-1">
                      Valor {getSortIcon('valor')}
                      <button 
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleVisibility('finance_table_value'); }} 
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors"
                      >
                        {isVisible('finance_table_value') ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                    </div>
                  </th>
                  <th className="p-4 font-medium cursor-pointer hover:text-blue-600" onClick={() => requestSort('vencimento')}>
                    Próximo Vencimento {getSortIcon('vencimento')}
                  </th>
                  <th className="p-4 font-medium cursor-pointer hover:text-blue-600" onClick={() => requestSort('receber')}>
                    <div className="flex items-center gap-1">
                      A Receber {getSortIcon('receber')}
                      <button 
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleVisibility('finance_table_receivable'); }} 
                        className="p-1 text-slate-400 hover:text-blue-600 transition-colors"
                      >
                        {isVisible('finance_table_receivable') ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>
                    </div>
                  </th>
                  <th className="p-4 font-medium">Controle GPS</th>
                  <th className="p-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {contractListGroups.map(group => (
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
                                {group.meta.sumLabel}: {formatCurrency(group.total, isContractGroupSumVisible(group.key))}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                    {group.items.map((contract, index) => {
                  // Calculate next due date
                  const nextInstallment = displayInstallmentByContract.get(contract.id)
                  
                  const isQuitado = contract.status === 'Quitado' || (Number(contract.contractValue || 0) > 0 && Number(contract.amountReceived || 0) >= Number(contract.contractValue || 0));
                  
                  const isEstornado = contract.status?.toLowerCase().trim() === 'estornado' || 
                                     contract.status?.toLowerCase().trim() === 'estornada' ||
                                     contract.installments?.some(i => {
                                       const s = i.status?.toLowerCase().trim();
                                       return s === 'estornado' || s === 'estornada' || s === 'estorno';
                                     });
                  
                  const isProrrogado = contract.status?.toLowerCase().trim() === 'prorrogado' || 
                                      contract.status?.toLowerCase().trim() === 'prorrogada' ||
                                      contract.installments?.some(i => {
                                        const s = i.status?.toLowerCase().trim();
                                        return s === 'prorrogada' || s === 'prorrogado';
                                      });
                  
                  let rowStatus = 'Normal';
                  if (contract.status === 'Cancelado') rowStatus = 'Cancelado';
                  else if (isEstornado) rowStatus = 'Estornado';
                  else if (isProrrogado) rowStatus = 'Prorrogado';
                  else if (contract.isProBono) rowStatus = 'Pro Bono';
                  else if (contract.isFinanced) rowStatus = 'Financiado';
                  else if (isQuitado) rowStatus = 'Quitado';
                  else if (contract.status === 'Parcial') rowStatus = 'Parcial';

                  const rowColors = {
                    'Cancelado': 'bg-[#ea9999]/10 hover:bg-[#ea9999]/20',
                    'Estornado': 'bg-[#f4cccc]/20 hover:bg-[#f4cccc]/30',
                    'Pro Bono': 'bg-[#ffff00]/10 hover:bg-[#ffff00]/20',
                    'Quitado': 'bg-[#b6d7a8]/20 hover:bg-[#b6d7a8]/30',
                    'Prorrogado': 'bg-[#f9cb9c]/20 hover:bg-[#f9cb9c]/30',
                    'Financiado': 'bg-[#46bdc6]/10 hover:bg-[#46bdc6]/20',
                    'Parcial': 'bg-cyan-50/60 hover:bg-cyan-100/60',
                    'Normal': 'bg-[#cfe2f3]/20 hover:bg-[#cfe2f3]/30'
                  }[rowStatus];

                  return (
                  <motion.tr 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    key={contract.id} 
                    onClick={() => setSelectedContractPanel(contract)}
                    className={cn(
                      "cursor-pointer transition-colors group",
                      selectedContractPanel?.id === contract.id ? "bg-[#eef5ff] hover:bg-[#eef5ff]" : (group.meta?.rowClass ?? rowColors),
                      contract.status === 'Cancelado' && "opacity-60 line-through"
                    )}
                  >
                    <td className="p-4 min-w-[250px]">
                      <div className={cn(
                        "font-medium text-slate-900 flex items-center gap-2",
                        contract.status?.toLowerCase().trim() === 'cancelado' && "line-through text-slate-400"
                      )}>
                        {contract.clients?.name || 'Cliente não vinculado'}
                        <ContractNumberBadge
                          contractNumber={contract.contractNumber}
                          processNumber={contract.processNumber}
                          contractId={contract.id}
                        />
                        {contract.isProBono && (
                          <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium", getContractStatusTone('Pro Bono').pill)}>
                            <span className={cn("h-1.5 w-1.5 rounded-full", getContractStatusTone('Pro Bono').dot)} />
                            Pro Bono
                          </span>
                        )}
                        {contract.isFinanced && (
                          <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium", getContractStatusTone('Financiado').pill)}>
                            <span className={cn("h-1.5 w-1.5 rounded-full", getContractStatusTone('Financiado').dot)} />
                            Financiado
                          </span>
                        )}
                        {!contract.isProBono && !contract.isFinanced && (
                          <span className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium",
                            getContractStatusTone(rowStatus).pill
                          )}>
                            <span className={cn("h-1.5 w-1.5 rounded-full", getContractStatusTone(rowStatus).dot)} />
                            {rowStatus}
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-slate-500">
                        {contract.product_id != null ? (productMap.get(contract.product_id)?.name || 'Produto não vinculado') : 'Produto não vinculado'}
                      </div>
                      {contract.lawyer_id && (
                        <div className="text-[10px] font-medium text-slate-400 mt-0.5 flex items-center gap-1">
                          <div 
                            className="w-2 h-2 rounded-full" 
                            style={{ backgroundColor: lawyers.find(l => l.id === contract.lawyer_id)?.color_code || '#cbd5e1' }}
                          />
                          {lawyers.find(l => l.id === contract.lawyer_id)?.users?.name || 'Advogado'}
                        </div>
                      )}
                      {contract.inssNB && (
                        <div className="text-[10px] font-bold text-blue-600 mt-1 flex items-center gap-1 uppercase tracking-wider">
                          <FileText size={10} />
                          NB: {contract.inssNB}
                        </div>
                      )}
                    </td>
                    <td className="p-4">
                      <div className="text-sm text-slate-900">{formatDate(contract.contractDate)}</div>
                    </td>
                    <td className="p-4">
                      <div className="font-medium text-slate-900">
                        {formatCurrency(contract.contractValue, isVisible('finance_table_value'))}
                      </div>
                      <div className="text-xs text-slate-500">{contract.paymentMethod}</div>
                    </td>
                    <td className="p-4">
                      <div className="text-sm text-slate-900">
                        {nextInstallment ? formatDate(nextInstallment.dueDate) : '-'}
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="font-medium text-blue-600">
                        {formatCurrency(contract.amountReceivable, isVisible('finance_table_receivable'))}
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-3">
                          {/* Previsão (Forecast) */}
                          <div className={cn(
                            "flex flex-col items-center gap-0.5 transition-colors",
                            contract.gpsGenerated ? "text-blue-600" : "text-slate-200"
                          )} title={contract.gpsGenerated ? `Previsão: ${formatDate(contract.gps_forecast_date || '')}` : "Sem previsão"}>
                            <Calendar size={16} />
                            {contract.gpsGenerated && contract.gps_forecast_date && (
                              <span className="text-[9px] font-bold leading-none">
                                {contract.gps_forecast_date.split('-')[2]}/{contract.gps_forecast_date.split('-')[1]}
                              </span>
                            )}
                          </div>
                          
                          {/* Gerada (Generated) */}
                          <div className={cn(
                            "flex flex-col items-center gap-0.5 transition-colors",
                            contract.gps_generated_status ? "text-amber-500" : "text-slate-200"
                          )} title={contract.gps_generated_status ? "GPS Gerada" : "Guia não gerada"}>
                            <FileText size={16} />
                          </div>

                          {/* Paga (Paid) */}
                          <div className={cn(
                            "flex flex-col items-center gap-0.5 transition-colors",
                            contract.gpsPaid ? "text-emerald-500" : "text-slate-200"
                          )} title={contract.gpsPaid ? `Paga em: ${formatDate(contract.gps_payment_date || '')}` : "Não paga"}>
                            <CheckCircle2 size={16} />
                            {contract.gpsPaid && contract.gps_payment_date && (
                              <span className="text-[9px] font-bold leading-none">
                                {contract.gps_payment_date.split('-')[2]}/{contract.gps_payment_date.split('-')[1]}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {contract.inssDeferred && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100 uppercase tracking-tight">Deferido</span>}
                          {contract.inssProtocol && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-100 uppercase tracking-tight">
                              Prot. {contract.inssProtocol}
                            </span>
                          )}
                          {contract.processNumber && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-100 uppercase tracking-tight">Proc. {contract.processNumber}</span>}
                          {isEstornado && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-50 px-1.5 py-0.5 rounded border border-red-100 uppercase tracking-tight">Estornado</span>}
                          {isProrrogado && <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-100 uppercase tracking-tight">Prorrogado</span>}
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {contract.products?.name?.toLowerCase().includes('maternidade') && (
                          <button 
                            onClick={() => {
                              if (contract.rn_name) {
                                setSelectedMaternityClient({
                                  name: contract.rn_name, 
                                  id: `maternity_${contract.id}`
                                })
                              } else {
                                toast.error('Nome do recém-nascido não informado neste contrato.')
                              }
                            }}
                            className="p-2 text-slate-400 hover:text-pink-600 hover:bg-pink-50 rounded-lg transition-colors"
                            title="Gerar Cartão de Nascimento"
                          >
                            <Gift size={18} />
                          </button>
                        )}
                        <BtnAcao
                          slug="contracts.update"
                          onClick={() => handleOpenModal(contract)}
                          disabled={contract.status === 'Cancelado'}
                          className={cn(
                            "p-2 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                            contract.status === 'Cancelado'
                              ? "text-slate-300 cursor-not-allowed"
                              : "text-slate-600 md:text-slate-400 hover:text-blue-600 hover:bg-blue-50 bg-slate-50 md:bg-transparent"
                          )}
                          title={contract.status === 'Cancelado' ? "Contrato cancelado não pode ser editado" : "Editar Contrato"}
                        >
                          <Edit2 size={18} />
                        </BtnAcao>
                {isQuitado && (
                          <BtnAcao
                            slug="contracts.read"
                            onClick={() => void openContractReceipt(contract)}
                            className="p-2 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors"
                            title="Emitir recibo de quitação"
                          >
                            <Receipt size={18} />
                          </BtnAcao>
                        )}
                {contract.status !== 'Cancelado' && !isContractQuitado(contract.status, contract.contractValue, contract.amountReceived) && Number(contract.amountReceived || 0) === 0 && (
                          <button 
                            onClick={(e) => handleCancelClick(e, contract)}
                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Cancelar Contrato"
                          >
                            <Ban size={18} />
                          </button>
                        )}
                      </div>
                    </td>
                  </motion.tr>
                  )
                    })}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            <div className="md:hidden divide-y divide-slate-100">
              {contractListGroups.map(group => (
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
                          {group.meta.sumLabel}: {formatCurrency(group.total, isContractGroupSumVisible(group.key))}
                        </span>
                      )}
                    </div>
                  )}
                  {group.items.map((contract, index) => {
                const nextInstallment = displayInstallmentByContract.get(contract.id)
                
                const isQuitado = contract.status === 'Quitado' || (Number(contract.contractValue || 0) > 0 && Number(contract.amountReceived || 0) >= Number(contract.contractValue || 0));
                
                const isEstornado = contract.status?.toLowerCase().trim() === 'estornado' || 
                                   contract.status?.toLowerCase().trim() === 'estornada' ||
                                   contract.installments?.some(i => {
                                     const s = i.status?.toLowerCase().trim();
                                     return s === 'estornado' || s === 'estornada' || s === 'estorno';
                                   });
                
                const isProrrogado = contract.status?.toLowerCase().trim() === 'prorrogado' || 
                                    contract.status?.toLowerCase().trim() === 'prorrogada' ||
                                    contract.installments?.some(i => {
                                      const s = i.status?.toLowerCase().trim();
                                      return s === 'prorrogada' || s === 'prorrogado';
                                    });
                
                let rowStatus = 'Normal';
                if (contract.status === 'Cancelado') rowStatus = 'Cancelado';
                else if (isEstornado) rowStatus = 'Estornado';
                else if (isProrrogado) rowStatus = 'Prorrogado';
                else if (contract.isProBono) rowStatus = 'Pro Bono';
                else if (contract.isFinanced) rowStatus = 'Financiado';
                else if (isQuitado) rowStatus = 'Quitado';
                else if (contract.status === 'Parcial') rowStatus = 'Parcial';

                const isFinalized = ['Quitado', 'Cancelado', 'Pro Bono', 'Financiado', 'Estornado', 'Prorrogado'].includes(rowStatus);


                const rowColors = {
                  'Cancelado': 'bg-[#ea9999]/10 hover:bg-[#ea9999]/20',
                  'Estornado': 'bg-[#f4cccc]/20 hover:bg-[#f4cccc]/30',
                  'Pro Bono': 'bg-[#ffff00]/10 hover:bg-[#ffff00]/20',
                  'Quitado': 'bg-[#b6d7a8]/20 hover:bg-[#b6d7a8]/30',
                  'Prorrogado': 'bg-[#f9cb9c]/20 hover:bg-[#f9cb9c]/30',
                  'Financiado': 'bg-[#46bdc6]/10 hover:bg-[#46bdc6]/20',
                  'Parcial': 'bg-cyan-50/60 hover:bg-cyan-100/60',
                  'Normal': 'bg-[#cfe2f3]/20 hover:bg-[#cfe2f3]/30'
                }[rowStatus];

                return (
                  <div key={contract.id} className={cn("p-4 space-y-3", group.meta?.rowClass ?? rowColors)}>
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-semibold text-slate-900">{contract.clients?.name || 'Cliente não vinculado'}</div>
                        <ContractNumberBadge
                          contractNumber={contract.contractNumber}
                          processNumber={contract.processNumber}
                          contractId={contract.id}
                          className="mt-1"
                        />
                      </div>
                      <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium", getContractStatusTone(rowStatus).pill)}>
                        <span className={cn("h-1.5 w-1.5 rounded-full", getContractStatusTone(rowStatus).dot)} />
                        {rowStatus}
                      </span>
                    </div>
                    <div className="text-sm text-slate-600">
                      <span className="font-medium text-slate-500">Produto:</span> {contract.product_id != null ? (productMap.get(contract.product_id)?.name || 'Produto não vinculado') : 'Produto não vinculado'}
                    </div>
                    <div className="text-sm text-slate-600">
                      <span className="font-medium text-slate-500">Data:</span> {formatDate(contract.launchDate)}
                    </div>
                    {contract.inssNB && (
                      <div className="text-sm text-blue-600 font-bold">
                        <span className="font-medium text-slate-500">NB:</span> {contract.inssNB}
                      </div>
                    )}
                    <div className="text-sm text-slate-700 font-medium">
                      <span className="font-medium text-slate-500">Valor:</span> {isVisible('finance_table_value') ? formatCurrency(contract.contractValue) : 'R$ •••••'}
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                        {isQuitado && (
                          <BtnAcao
                            slug="contracts.read"
                            onClick={() => void openContractReceipt(contract)}
                            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100 transition-colors"
                          >
                            <Receipt size={14} /> Recibo de quitação
                          </BtnAcao>
                        )}
                        <BtnAcao
                          slug="contracts.update"
                          onClick={() => handleOpenModal(contract)}
                          disabled={contract.status === 'Cancelado' || contract.status === 'Quitado'}
                          className={cn(
                            "inline-flex min-h-[40px] items-center justify-center px-3 py-2 rounded-lg text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                            (contract.status === 'Cancelado' || contract.status === 'Quitado')
                              ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                              : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                          )}
                        >
                          Editar
                        </BtnAcao>
                        {contract.status !== 'Cancelado' && contract.status !== 'Quitado' && (
                          <BtnAcao
                            slug="contracts.update"
                            onClick={(e) => handleCancelClick(e, contract)}
                            className="inline-flex min-h-[40px] items-center justify-center px-3 py-2 bg-rose-50 text-rose-600 rounded-lg text-xs font-medium hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Cancelar
                          </BtnAcao>
                        )}
                    </div>
                  </div>
                )
                  })}
                </React.Fragment>
              ))}
            </div>

          </div>
          {filteredContracts.length === 0 && (
            <div className="p-12 text-center">
              <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                <DollarSign className="text-slate-400" size={24} />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">Nenhum contrato encontrado</h3>
              <p className="text-slate-500 mt-1">Crie um novo contrato para começar a gerenciar.</p>
            </div>
          )}
        </div>
          </div>

        {selectedContractPanel && (() => {
          const contract = selectedContractPanel
          const productName = contract.product_id != null
            ? (productMap.get(contract.product_id)?.name || 'Produto não vinculado')
            : (contract.product || 'Produto não vinculado')
          const lawyerName = lawyers.find(l => l.id === contract.lawyer_id)?.users?.name || '-'
          const contractInstallments = contract.installments || []
          const paidInstallments = contractInstallments.filter(i => Number(i.amountPaid || 0) > 0 || i.status === 'Quitado').length
          const totalInstallments = contractInstallments.length || Number(contract.installmentsCount || 0)
          const quitadoParaRecibo = contractIsQuitadoForReceipt(contract)
          const statusTone = contract.status === 'Aberto'
            ? 'bg-blue-50 text-blue-600'
            : contract.status === 'Parcial'
              ? 'bg-blue-50 text-blue-600'
              : getStatusColor(contract.status)
          const initials = (contract.clients?.name || 'C')
            .split(' ')
            .filter(Boolean)
            .map(n => n[0])
            .join('')
            .slice(0, 2)
            .toUpperCase()
          const detailFields = [
            { label: 'Cliente', value: contract.clients?.name || '-' },
            { label: 'Produto', value: productName },
            { label: 'Status', value: contract.status || '-' },
            { label: 'Data do Contrato', value: contract.contractDate ? formatDate(contract.contractDate) : '-' },
            { label: 'Data do Lançamento', value: contract.launchDate ? formatDate(contract.launchDate) : '-' },
            { label: 'Valor do Contrato', value: formatCurrency(Number(contract.contractValue || 0), isVisible('finance_table_value')) },
            { label: 'Parcelas', value: `${totalInstallments} parcela(s) · ${paidInstallments} paga(s)` },
            { label: 'Comissão', value: `${Number(contract.commissionPercent || 0)}% · ${formatCurrency(Number(contract.commissionValue || 0))}` },
            { label: 'Valor a Receber', value: formatCurrency(Number(contract.amountReceivable || 0), isVisible('finance_table_receivable')) },
            { label: 'Valor Recebido', value: formatCurrency(Number(contract.amountReceived || 0), isVisible('finance_total_received')) },
            { label: 'Número do Processo', value: contract.processNumber || '-' },
            { label: 'Advogado Responsável', value: lawyerName },
            { label: 'Observações', value: contract.observations || '-' },
          ]

          return (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm xl:sticky xl:top-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="flex min-w-0 items-center gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-sm font-extrabold text-white">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Detalhe</div>
                    <h2 className="truncate text-base font-extrabold tracking-tight text-slate-900">
                      {contract.clients?.name || 'Cliente não vinculado'}
                    </h2>
                    <p className="truncate text-[11px] text-slate-500">
                      Contrato #{contract.contractNumber || contract.id}
                      {contract.processNumber ? ` · Processo ${contract.processNumber}` : ''}
                    </p>
                  </div>
                </div>
                <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold', statusTone)}>
                  {contract.status || 'Aberto'}
                </span>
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
                      <p className="text-xs font-bold text-slate-800">Registro atualizado</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">Última atualização registrada para este contrato.</p>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-300 ring-4 ring-slate-100" />
                    <div>
                      <p className="text-xs font-bold text-slate-800">Registro criado</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">Cadastro inicial do contrato concluído.</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-4">
                <button
                  type="button"
                  onClick={() => handleOpenModal(contract)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#d7e0ff] bg-[#eef2ff] px-3 py-1.5 text-[12px] font-bold text-[#4f6af5] transition-colors hover:bg-[#e3e9ff]"
                >
                  <Edit2 size={13} /> Alterar
                </button>
                {quitadoParaRecibo && (
                  <button
                    type="button"
                    onClick={() => void openContractReceipt(contract)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[12px] font-bold text-emerald-700 transition-colors hover:bg-emerald-100"
                  >
                    <Receipt size={13} /> Emitir recibo de quitação
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-slate-50"
                >
                  <Printer size={13} /> Imprimir
                </button>
                <button
                  type="button"
                  onClick={(e) => handleCancelClick(e, contract)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[12px] font-bold text-rose-600 transition-colors hover:bg-rose-100"
                >
                  <Trash2 size={13} /> Excluir
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedContractPanel(null)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-slate-50"
                >
                  <X size={13} /> Fechar
                </button>
              </div>
            </div>
          )
        })()}
        </div>

        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingContract ? 'Editar Contrato' : 'Novo Contrato'}
          className="max-w-3xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Seção 1: Dados Básicos */}
            <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <FileText size={16} />
                </span>
                <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Dados do Contrato</h3>
              </div>
              <div className={cn(
                "grid grid-cols-1 gap-4",
                formData.product?.toLowerCase().includes('maternidade') ? "md:grid-cols-4" : "md:grid-cols-3"
              )}>
                <div className={formData.product?.toLowerCase().includes('maternidade') ? "md:col-span-1" : "md:col-span-2"}>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Cliente</label>
                  <ClientCombobox 
                    clients={clients}
                    value={formData.client_id || null}
                    onChange={(id) => setFormData({ ...formData, client_id: id })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Produto</label>
                  <select 
                    required
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.product_id || ''}
                    onChange={e => handleProductChange(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">Selecione um produto...</option>
                    {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                
                <div className="md:col-span-3">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Doenças (CIDs)</label>
                  <DiseaseSelector 
                    selectedDiseases={selectedContractDiseases}
                    onDiseaseSelect={(d) => setSelectedContractDiseases(prev => [...prev, d])}
                    onDiseaseRemove={(id) => setSelectedContractDiseases(prev => prev.filter(d => d.id !== id))}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Status do Contrato</label>
                  <select 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.status || 'Aberto'}
                    onChange={e => {
                      if (e.target.value === 'Cancelado') {
                        const hasReceived = installments.some(i => (Number(i.amountPaid) || 0) > 0)
                        if (hasReceived) {
                          alert('Não é possível cancelar este contrato pois existem parcelas já recebidas. Estorne os pagamentos antes.')
                          return
                        }
                      }
                      setFormData({ ...formData, status: e.target.value })
                    }}
                  >
                    <option value="Aberto">Aberto</option>
                    <option value="Parcial">Parcial</option>
                    <option value="Quitado">Quitado</option>
                    <option value="Cancelado" disabled={installments.some(i => (Number(i.amountPaid) || 0) > 0)}>Cancelado</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Data do Lançamento</label>
                  <input 
                    type="date" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.launchDate || ''}
                    onChange={e => setFormData({ ...formData, launchDate: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Data do Contrato</label>
                  <input 
                    type="date" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.contractDate || ''}
                    onChange={e => setFormData({ ...formData, contractDate: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Área do Direito</label>
                  <input 
                    type="text" 
                    disabled
                    className="w-full rounded-xl border border-[#e3e8f2] bg-slate-50 px-4 py-2.5 text-sm text-slate-500 outline-none"
                    value={formData.lawArea || ''}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Número do Processo Judicial</label>
                  <input 
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.processNumber || ''}
                    onChange={e => setFormData({ ...formData, processNumber: formatProcessNumber(e.target.value) })}
                    placeholder="0000000-00.0000.0.00.0000"
                    maxLength={25}
                  />
                </div>
                {formData.product?.toLowerCase().includes('maternidade') && (
                  <>
                    <div>
                      <label className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-rose-500">
                        <Calendar size={13} /> Previsão Nascimento <span className="text-rose-500">*</span>
                      </label>
                      <input 
                        type="date" 
                        required
                        className="w-full rounded-xl border border-rose-200 bg-rose-50/30 px-4 py-2.5 text-sm text-rose-900 outline-none transition focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10"
                        value={formData.childbirthDate || ''}
                        onChange={e => setFormData({ ...formData, childbirthDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Nascimento do Recém-Nascido</label>
                      <input 
                        type="date" 
                        className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                        value={formData.rn_birth_date || ''}
                        onChange={e => setFormData({ ...formData, rn_birth_date: e.target.value })}
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => {
                          if (formData.rn_name) {
                            setSelectedMaternityClient({
                              name: formData.rn_name, 
                              id: editingContract ? `maternity_${editingContract.id}` : 'new'
                            })
                          } else {
                            toast.error('Informe o nome do recém-nascido para gerar o cartão.')
                          }
                        }}
                        className="w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-4 text-slate-700 font-bold shadow-sm transition-all hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 active:scale-95"
                      >
                        <Gift size={18} className="text-blue-600" />
                        <span className="leading-tight text-xs uppercase tracking-wider">Gerar<br/>Card</span>
                      </button>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Nome do Recém-Nascido</label>
                      <input 
                        type="text" 
                        className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                        value={formData.rn_name || ''}
                        onChange={e => setFormData({ ...formData, rn_name: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Sexo do Recém-Nascido</label>
                      <select 
                        className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                        value={formData.rn_sex || ''}
                        onChange={e => setFormData({ ...formData, rn_sex: e.target.value })}
                      >
                        <option value="">Selecione...</option>
                        <option value="Masculino">Masculino</option>
                        <option value="Feminino">Feminino</option>
                        <option value="Indeterminado">Indeterminado</option>
                      </select>
                    </div>
                  </>
                )}
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Advogado Responsável</label>
                  <select 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.lawyer_id || ''}
                    onChange={e => setFormData({ ...formData, lawyer_id: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">Selecione um advogado...</option>
                    {lawyers.map(l => (
                      <option key={l.id} value={l.id}>{l.users?.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Número do Benefício/NB</label>
                  <input 
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.inssNB || ''}
                    onChange={e => {
                      let v = e.target.value.replace(/\D/g, '');
                      if (v.length > 10) v = v.slice(0, 10);
                      
                      let maskedValue = v;
                      if (v.length > 3 && v.length <= 6) maskedValue = v.replace(/(\d{3})(\d{1,3})/, '$1.$2');
                      else if (v.length > 6 && v.length <= 9) maskedValue = v.replace(/(\d{3})(\d{3})(\d{1,3})/, '$1.$2.$3');
                      else if (v.length > 9) maskedValue = v.replace(/(\d{3})(\d{3})(\d{3})(\d{1})/, '$1.$2.$3-$4');
                      
                      setFormData({ ...formData, inssNB: maskedValue });
                    }}
                    placeholder="Ex: 123.456.789-0"
                  />
                </div>
              </div>
            </section>

            {/* Seção 2: Financeiro */}
            <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                    <Wallet size={16} />
                  </span>
                  <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Financeiro</h3>
                </div>
                <div className="flex gap-4">
                  <label className={cn(
                    "flex items-center gap-2 p-3 rounded-xl border border-[#e3e8f2] bg-white cursor-pointer transition-colors hover:border-blue-200 hover:bg-[#f6faff] transition-colors",
                    formData.isProBono ? "bg-yellow-50 border-yellow-200" : "border-slate-200"
                  )}>
                    <input 
                      type="checkbox" 
                      disabled={!!formData.isFinanced}
                      className="w-4 h-4 text-yellow-500 rounded border-slate-300 focus:ring-yellow-500 disabled:opacity-50"
                      checked={!!formData.isProBono}
                      onChange={e => {
                        const isProBono = e.target.checked
                        setFormData({ 
                          ...formData, 
                          isProBono, 
                          paymentMethod: isProBono ? 'À Vista' : formData.paymentMethod,
                          commissionPercent: isProBono ? 0 : formData.commissionPercent
                        })
                        if (isProBono) {
                          setInstallments([])
                        }
                      }}
                    />
                    <span className={cn("text-sm font-medium", formData.isFinanced ? 'text-slate-400' : 'text-slate-700')}>Pro Bono</span>
                  </label>
                  <label className={cn(
                    "flex items-center gap-2 p-3 rounded-xl border border-[#e3e8f2] bg-white cursor-pointer transition-colors hover:border-blue-200 hover:bg-[#f6faff] transition-colors",
                    formData.isFinanced ? "bg-blue-50 border-blue-200" : "border-slate-200"
                  )}>
                    <input 
                      type="checkbox" 
                      disabled={!!formData.isProBono}
                      className="w-4 h-4 text-blue-500 rounded border-slate-300 focus:ring-blue-500 disabled:opacity-50"
                      checked={!!formData.isFinanced}
                      onChange={e => setFormData({ ...formData, isFinanced: e.target.checked })}
                    />
                    <span className={cn("text-sm font-medium", formData.isProBono ? 'text-slate-400' : 'text-slate-700')}>Financiado</span>
                  </label>
                </div>
              </div>

              <div className="mb-6 p-4 bg-blue-50/50 border border-blue-100 rounded-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-blue-900 flex items-center gap-2">
                      <CheckCircle2 size={16} className="text-blue-600" />
                      Controle de GPS
                    </h4>
                    <label className="flex items-center gap-2 cursor-pointer bg-white px-3 py-1 rounded-lg border border-blue-200 shadow-sm hover:bg-blue-50 transition-colors">
                      <input 
                        type="checkbox" 
                        className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                        checked={formData.hasGpsControl || false}
                        onChange={e => setFormData({...formData, hasGpsControl: e.target.checked})}
                      />
                      <span className="text-xs font-bold text-blue-900 uppercase">Habilitar Seção</span>
                    </label>
                  </div>
                  
                  {formData.hasGpsControl && (
                    <div className="animate-in fade-in slide-in-from-top-2 space-y-4 pt-2 border-t border-blue-100/50">
                      <div className="flex items-center gap-6 py-2">
                        <label className="flex items-center gap-2 cursor-pointer group">
                          <input 
                            type="checkbox" 
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                            checked={formData.gpsGenerated || false}
                            onChange={e => setFormData({...formData, gpsGenerated: e.target.checked})}
                          />
                          <div className="flex flex-col">
                            <span className="text-sm font-semibold text-slate-700 group-hover:text-blue-600 transition-colors">Previsão de GPS</span>
                            <span className="text-[10px] text-slate-400">Define data e valor previsto</span>
                          </div>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer group">
                          <input 
                            type="checkbox" 
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                            checked={formData.gps_generated_status || false}
                            onChange={e => setFormData({...formData, gps_generated_status: e.target.checked})}
                          />
                          <div className="flex flex-col">
                            <span className="text-sm font-semibold text-slate-700 group-hover:text-blue-600 transition-colors">GPS Gerada?</span>
                            <span className="text-[10px] text-slate-400">Guia emitida para o cliente</span>
                          </div>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer group">
                          <input 
                            type="checkbox" 
                            className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                            checked={formData.gpsPaid || false}
                            onChange={e => {
                              const isPaid = e.target.checked;
                              setFormData({
                                ...formData, 
                                gpsPaid: isPaid,
                                gps_payment_date: (isPaid && !formData.gps_payment_date) ? getTodayBR() : formData.gps_payment_date,
                                gps_paid_value: (isPaid && (!formData.gps_paid_value || formData.gps_paid_value === 0)) ? (formData.gps_value || 0) : formData.gps_paid_value
                              });
                            }}
                          />
                          <div className="flex flex-col">
                            <span className="text-sm font-semibold text-slate-700 group-hover:text-emerald-600 transition-colors">GPS Paga?</span>
                            <span className="text-[10px] text-slate-400">Confirmação do pagamento</span>
                          </div>
                        </label>
                      </div>

                      {(formData.gpsGenerated || formData.gps_generated_status || formData.gpsPaid) && (
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-4 border-t border-blue-100 animate-in fade-in slide-in-from-top-2">
                          {(formData.gpsGenerated || formData.gps_generated_status) && (
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Vencimento GPS</label>
                              <input 
                                type="date" 
                                className="w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                                value={formData.gps_forecast_date || ''}
                                onChange={e => setFormData({...formData, gps_forecast_date: e.target.value})}
                              />
                            </div>
                          )}
                          {(formData.gpsGenerated || formData.gps_generated_status) && (
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Valor da GPS</label>
                              <CurrencyInput 
                                className="w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                                value={formData.gps_value || 0}
                                onChange={(val: number) => setFormData({ ...formData, gps_value: val })}
                              />
                            </div>
                          )}
                          {formData.gpsPaid && (
                            <>
                              <div>
                                <label className="block text-[10px] font-bold text-emerald-600 uppercase mb-1">Data Pagamento</label>
                                <input 
                                  type="date" 
                                  className="w-full rounded-xl border border-emerald-200 bg-emerald-50/30 px-3 py-2.5 text-sm text-emerald-900 outline-none transition focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
                                  value={formData.gps_payment_date || ''}
                                  onChange={e => setFormData({...formData, gps_payment_date: e.target.value})}
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-emerald-600 uppercase mb-1">Valor Pago</label>
                                <CurrencyInput 
                                  className={cn(
                                    "w-full px-3 py-2 border rounded-lg focus:ring-2 outline-none text-sm bg-emerald-50/30",
                                    (formData.gps_paid_value !== formData.gps_value) ? "border-amber-300 focus:ring-amber-500/20 focus:border-amber-500" : "border-emerald-200 focus:ring-emerald-500/20 focus:border-emerald-500"
                                  )}
                                  value={formData.gps_paid_value || 0}
                                  onChange={(val: number) => setFormData({ ...formData, gps_paid_value: val })}
                                />
                                {formData.gps_paid_value !== formData.gps_value && (
                                  <span className="text-[9px] text-amber-600 font-bold mt-1 block">Divergência de valor</span>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Valor do Contrato</label>
                  <CurrencyInput 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:bg-slate-50 disabled:text-slate-500"
                    value={formData.contractValue || 0}
                    onChange={(val: number) => setFormData({ ...formData, contractValue: val })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Base Comissão</label>
                  <CurrencyInput 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.base_comissao || 0}
                    onChange={(val: number) => setFormData({ ...formData, base_comissao: val })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Forma de Pagamento</label>
                  <select 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:bg-slate-50 disabled:text-slate-500"
                    value={formData.paymentMethod}
                    onChange={e => setFormData({ ...formData, paymentMethod: e.target.value })}
                  >
                    <option>À Vista</option>
                    <option>À Prazo</option>
                    <option>Parcelado</option>
                  </select>
                </div>
                <div className="flex items-end">
                  {formData.paymentMethod === 'À Vista' && (
                    <button 
                      type="button" 
                      onClick={generateInstallments}
                      className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Gerar Parcela Única
                    </button>
                  )}
                  {(formData.paymentMethod === 'Parcelado' || formData.paymentMethod === 'À Prazo') && (
                    <button 
                      type="button" 
                      onClick={generateInstallments}
                      className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {formData.paymentMethod === 'À Prazo' ? 'Gerar Vencimento' : 'Gerar Parcelas'}
                    </button>
                  )}
                </div>
              </div>
              
              {(formData.paymentMethod === 'Parcelado' || formData.paymentMethod === 'À Prazo') && (
                <div className="mb-4">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    {formData.paymentMethod === 'À Prazo' ? 'Vencimento' : 'Qtd. Parcelas (Até 12x)'}
                  </label>
                  {formData.paymentMethod === 'Parcelado' && (
                    <input 
                      type="number" 
                      min="2" max="12"
                      className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      value={formData.installmentsCount || ''}
                      onChange={e => setFormData({ ...formData, installmentsCount: Number(e.target.value) })}
                    />
                  )}
                </div>
              )}

              {/* Grid de Parcelas */}
              {!formData.isProBono && (
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Cronograma de Parcelas</h4>
                    <span className="text-sm font-medium text-slate-500">{contractInstallments.length} parcelas</span>
                  </div>
                  
                  {contractInstallments.length > 0 ? (
                    <>
                      {/* Summary Card */}
                  <div className="mb-6">
                    <div className="flex flex-col overflow-hidden rounded-xl shadow-sm bg-white border border-slate-200">
                      <div className="h-32 w-full bg-gradient-to-br from-blue-600 to-blue-700 relative flex flex-col justify-end p-5">
                        <p className="text-white/80 text-xs font-medium uppercase tracking-wider">Status: {formData.status || 'Aberto'}</p>
                        <div className="overflow-hidden whitespace-nowrap" ref={containerRef}>
                          <AutoResizeText 
                            text={formatCurrency(financialSummary.total)}
                            className="text-white text-3xl font-extrabold tracking-tight"
                            containerRef={containerRef}
                          />
                        </div>
                      </div>
                      <div className="flex flex-col gap-3 p-5">
                        <div className="flex justify-between items-center">
                          <span className="text-slate-500 text-sm font-medium">Saldo Remanescente</span>
                          <span className="text-blue-600 font-bold text-lg">{formatCurrency(financialSummary.saldoRemanescente)}</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-blue-600 h-full transition-all" style={{ width: `${Math.min(100, (financialSummary.liquidado / (financialSummary.total || 1)) * 100)}%` }}></div>
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-400 uppercase font-bold tracking-widest">
                          <span>Liquidado: {formatCurrency(financialSummary.liquidado)}</span>
                          <span>Total: {contractInstallments.length} Parcelas</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-sm">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-4 py-3 font-semibold text-slate-600">Parcela</th>
                          <th className="px-4 py-3 font-semibold text-slate-600">Vencimento</th>
                          <th className="px-4 py-3 font-semibold text-slate-600">Valor Original</th>
                          <th className="px-4 py-3 font-semibold text-slate-600">Saldo Devedor</th>
                          <th className="px-4 py-3 font-semibold text-slate-600">Status</th>
                          <th className="px-4 py-3 font-semibold text-slate-600 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {contractInstallments.map((inst) => {
                              // Índice real no estado para os handlers de edição continuarem apontando para a parcela certa.
                              const idx = installments.indexOf(inst)
                              const saldoDevedor = Math.max(0, inst.amount - Number(inst.amountPaid || 0));
                              
                              let displayStatus = inst.status;
                              if (inst.status !== 'Quitado' && inst.status !== 'Cancelado' && inst.status !== 'Estornado' && inst.original_due_date && inst.dueDate !== inst.original_due_date) {
                                if (new Date(inst.dueDate) > new Date(inst.original_due_date)) displayStatus = 'Prorrogado';
                                else if (new Date(inst.dueDate) < new Date(inst.original_due_date)) displayStatus = 'Antecipado';
                              }

                              return (
                                <tr key={idx} className="border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors">
                                  <td className="px-4 py-3 font-medium text-slate-900">
                                    {inst.installmentNumber}/{contractInstallments.length}
                                  </td>
                                  <td className="px-4 py-3">
                                    <input 
                                      type="date" 
                                      className="text-xs font-medium px-2 py-1 border border-transparent hover:border-slate-200 rounded bg-transparent focus:bg-white focus:border-blue-500 outline-none transition-all" 
                                      value={inst.dueDate} 
                                      onChange={e => updateInstallment(idx, 'dueDate', e.target.value)} 
                                    />
                                  </td>
                                  <td className="px-4 py-3">
                                    <CurrencyInput 
                                      value={inst.amount} 
                                      onChange={(val: number) => updateInstallment(idx, 'amount', val)} 
                                      className="w-24 text-sm bg-transparent border-b border-transparent hover:border-slate-200 focus:border-blue-500 outline-none" 
                                    />
                                  </td>
                                  <td className="px-4 py-3 font-semibold text-slate-900">
                                    {formatCurrency(saldoDevedor)}
                                  </td>
                                  <td className="px-4 py-3">
                                    <span className={cn(
                                      "inline-flex items-center px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider",
                                      displayStatus === 'Quitado' ? "bg-emerald-100 text-emerald-700" :
                                      displayStatus === 'Parcial' ? "bg-blue-100 text-blue-700" :
                                      displayStatus === 'Atrasada' ? "bg-rose-100 text-rose-700" :
                                      displayStatus === 'Prorrogado' ? "bg-amber-100 text-amber-700" :
                                      displayStatus === 'Antecipado' ? "bg-blue-100 text-blue-700" :
                                      displayStatus === 'Estornado' ? "bg-red-600 text-white shadow-sm" :
                                      displayStatus === 'Cancelado' ? "bg-slate-100 text-slate-600" :
                                      "bg-slate-100 text-slate-600"
                                    )}>
                                      {formatInstallmentStatus(displayStatus)}
                                    </span>
                                  </td>
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  {inst.status === 'Cancelado' ? (
                                    <button type="button" onClick={() => updateInstallment(idx, 'status', 'Aberto')} className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors" title="Reabrir">
                                      <History size={16} />
                                    </button>
                                  ) : (
                                    <>
                                      {/* Cancelar Button: Disabled if not Aberto or Atrasada */}
                                      <button 
                                        type="button" 
                                        onClick={() => updateInstallment(idx, 'status', 'Cancelado')} 
                                        disabled={!['Aberto', 'Atrasada'].includes(inst.status)}
                                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-slate-400 disabled:hover:bg-transparent" 
                                        title="Cancelar"
                                      >
                                        <Ban size={16} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="text-center py-8 text-slate-500">
                  Nenhuma parcela gerada. Clique em &quot;Gerar Vencimento&quot; para criar o cronograma.
                </div>
              )}

            </div>
          )}
        </section>

            {/* Seção 3: Checklist INSS e Documentos */}
            <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <CheckCircle2 size={16} />
                </span>
                <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Checklist &amp; INSS</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <label className="flex items-center gap-2 p-3 rounded-xl border border-[#e3e8f2] bg-white cursor-pointer transition-colors hover:border-blue-200 hover:bg-[#f6faff]">
                  <input type="checkbox" className="w-4 h-4 text-blue-600 rounded" checked={formData.contractSigned} onChange={e => setFormData({...formData, contractSigned: e.target.checked})} />
                  <span className="text-sm font-medium text-slate-700">Contrato Assinado?</span>
                </label>
                <label className="flex items-center gap-2 p-3 rounded-xl border border-[#e3e8f2] bg-white cursor-pointer transition-colors hover:border-blue-200 hover:bg-[#f6faff]">
                  <input type="checkbox" className="w-4 h-4 text-blue-600 rounded" checked={formData.proxySigned} onChange={e => setFormData({...formData, proxySigned: e.target.checked})} />
                  <span className="text-sm font-medium text-slate-700">Procuração Assinada?</span>
                </label>
                {formData.product?.toLowerCase().includes('maternidade') && (
                  <></>
                )}
                <label className="flex items-center gap-2 p-3 rounded-xl border border-[#e3e8f2] bg-white cursor-pointer transition-colors hover:border-blue-200 hover:bg-[#f6faff]">
                  <input type="checkbox" className="w-4 h-4 text-blue-600 rounded" checked={formData.inssDeferred} onChange={e => setFormData({...formData, inssDeferred: e.target.checked})} />
                  <span className="text-sm font-medium text-slate-700">Deferimento INSS?</span>
                </label>
                <div>
                  <input 
                    type="text" 
                    placeholder="Requerimento/Protocolo INSS"
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.inssProtocol || ''}
                    onChange={e => setFormData({ ...formData, inssProtocol: e.target.value })}
                  />
                </div>
              </div>
            </section>

            {/* Seção 4: Indicador e Comissões */}
            {!formData.isProBono && (
              <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
                <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                    <DollarSign size={16} />
                  </span>
                  <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Indicador &amp; Comissões</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Indicador</label>
                    <select 
                      className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      value={formData.indicator_id || ''}
                      onChange={e => setFormData({ ...formData, indicator_id: e.target.value ? Number(e.target.value) : null })}
                    >
                      <option value="">Nenhum</option>
                      {indicators.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">% Comissão</label>
                    <input 
                      type="number" 
                      step="0.01"
                      className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      value={formData.commissionPercent || ''}
                      onChange={e => setFormData({ ...formData, commissionPercent: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Valor da Comissão</label>
                    <CurrencyInput 
                      disabled
                      className="w-full rounded-xl border border-[#e3e8f2] bg-slate-50 px-4 py-2.5 text-sm text-slate-500 outline-none"
                      value={calculatedCommission}
                    />
                  </div>
                </div>
              </section>
            )}

            {/* Observações */}
            <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
              <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <FileText size={16} />
                </span>
                <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Observações</h3>
              </div>
              <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Observações</label>
              <textarea 
                rows={3}
                className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 resize-none"
                value={formData.observations || ''}
                onChange={e => setFormData({ ...formData, observations: e.target.value })}
              />
            </section>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button 
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug={editingContract ? 'contracts.update' : 'contracts.create'}
                type="submit"
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                Salvar
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
      {/* Estorno Modal */}
      {estornoModalOpen && estornoIndex !== null && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <button className="flex h-6 w-full shrink-0 items-center justify-center pt-2 sm:hidden" onClick={() => setEstornoModalOpen(false)}>
              <div className="h-1.5 w-12 rounded-full bg-slate-200"></div>
            </button>
            <div className="flex-1 overflow-y-auto px-4 pb-0 pt-4 sm:px-6 sm:pt-6">
              <header className="mb-6 border-b border-slate-100 pb-4">
                <div className="mb-3 flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-[0_8px_18px_-8px_rgba(244,63,94,.55)]">
                    <History size={16} />
                  </span>
                  <div>
                    <h2 className="text-base font-extrabold tracking-tight text-slate-900">Confirmar Estorno</h2>
                    <p className="text-xs text-slate-500">Ação irreversível de estorno financeiro</p>
                  </div>
                </div>
              </header>

              <div className="mb-6 rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                    <FileText size={22} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      Vencimento: {formatDate(installments[estornoIndex].dueDate)}
                    </p>
                    <p className="text-2xl font-extrabold tracking-tight text-slate-900">
                      {formatCurrency(installments[estornoIndex].amountPaid || 0)}
                    </p>
                    <p className="text-xs font-medium text-slate-500">
                      Parcela {installments[estornoIndex].installmentNumber}/{installments.length}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mb-6 flex gap-3 rounded-xl border border-orange-100 bg-orange-50 p-4">
                <AlertTriangle className="mt-0.5 shrink-0 text-orange-600" size={20} />
                <p className="text-sm leading-relaxed text-orange-800">
                  Esta ação irá <strong>restaurar o saldo</strong> ao título original. O pagamento será marcado como aberto.
                </p>
              </div>

              <div className="space-y-5">
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Motivo do Estorno</label>
                  <select 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={estornoReason}
                    onChange={(e) => setEstornoReason(e.target.value)}
                  >
                    <option disabled value="">Selecione um motivo...</option>
                    <option value="Lançamento Duplicado">Lançamento Duplicado</option>
                    <option value="Solicitação do Cliente">Solicitação do Cliente</option>
                    <option value="Erro de Digitação/Processamento">Erro de Digitação/Processamento</option>
                    <option value="Outro Motivo">Outro Motivo</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Observações adicionais (Opcional)</label>
                  <textarea 
                    className="min-h-[110px] w-full resize-none rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10" 
                    placeholder="Descreva o motivo detalhadamente..."
                    value={estornoObs}
                    onChange={(e) => setEstornoObs(e.target.value)}
                  ></textarea>
                </div>
              </div>

              <div className="sticky bottom-0 z-10 flex gap-2 border-t border-slate-100 bg-white/95 py-3 backdrop-blur sm:gap-3 sm:py-4">
                <button 
                  onClick={() => setEstornoModalOpen(false)}
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleConfirmEstorno}
                  disabled={!estornoReason}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-[0_10px_24px_-10px_rgba(244,63,94,.6)] transition-all hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <History size={16} />
                  Confirmar Estorno
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <ReceiptModal
        isOpen={receiptModalOpen}
        onClose={() => setReceiptModalOpen(false)}
        tituloData={receiptTituloData}
        initialKind="titulo"
      />
      {/* Maternity Card Modal */}
      {isModalOpen && selectedMaternityClient && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <button className="flex h-6 w-full shrink-0 items-center justify-center pt-2 sm:hidden" onClick={() => {
              setIsModalOpen(false)
              setSelectedMaternityClient(null)
            }}>
              <div className="h-1.5 w-12 rounded-full bg-slate-200"></div>
            </button>
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <Gift size={16} />
                </span>
                <h2 className="text-base font-extrabold tracking-tight text-slate-900">Gerar Cartão de Nascimento</h2>
              </div>
              <BirthdayCardGenerator 
                clientName={selectedMaternityClient.name}
                clientId={selectedMaternityClient.id}
                onClose={() => {
                  setIsModalOpen(false)
                  setSelectedMaternityClient(null)
                }}
                onSuccess={() => {
                  setIsModalOpen(false)
                  setSelectedMaternityClient(null)
                }}
              />
            </div>
          </div>
        </div>
      )}
      {/* Cancel Contract Modal */}
      {cancelModalOpen && contractToCancel && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <button className="flex h-6 w-full shrink-0 items-center justify-center pt-2 sm:hidden" onClick={() => setCancelModalOpen(false)}>
              <div className="h-1.5 w-12 rounded-full bg-slate-200"></div>
            </button>
            <div className="flex-1 overflow-y-auto px-4 pb-0 pt-4 sm:px-6 sm:pt-6">
              <header className="mb-6 border-b border-slate-100 pb-4">
                <div className="mb-3 flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-[0_8px_18px_-8px_rgba(244,63,94,.55)]">
                    <Ban size={16} />
                  </span>
                  <div>
                    <h2 className="text-base font-extrabold tracking-tight text-slate-900">Cancelar Contrato</h2>
                    <p className="text-xs text-slate-500">Esta ação cancelará o contrato e todas as suas parcelas em aberto.</p>
                  </div>
                </div>
              </header>

              <div className="space-y-5">
                {cancelError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700">
                    <AlertCircle size={18} className="mt-0.5 shrink-0" />
                    <p>{cancelError}</p>
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Motivo do Cancelamento <span className="text-rose-500">*</span></label>
                  <textarea 
                    className="h-32 w-full resize-none rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10"
                    placeholder="Descreva detalhadamente o motivo do cancelamento..."
                    value={cancelReason}
                    onChange={e => setCancelReason(e.target.value)}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Confirmação de Segurança <span className="text-rose-500">*</span></label>
                  <p className="mb-2 text-xs text-slate-500">Digite <strong>CANCELAR</strong> no campo abaixo para confirmar a operação.</p>
                  <input 
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 font-mono text-sm uppercase text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10"
                    placeholder="CANCELAR"
                    value={cancelConfirmation}
                    onChange={e => setCancelConfirmation(e.target.value.toUpperCase())}
                  />
                </div>
              </div>

              <div className="sticky bottom-0 z-10 flex gap-2 border-t border-slate-100 bg-white/95 py-3 backdrop-blur sm:gap-3 sm:py-4">
                <button 
                  onClick={() => setCancelModalOpen(false)}
                  className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50"
                >
                  Voltar
                </button>
                <button 
                  onClick={executeCancelContract}
                  disabled={contractToCancel.status === 'Cancelado'}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white shadow-[0_10px_24px_-10px_rgba(244,63,94,.6)] transition-all hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Ban size={16} />
                  {contractToCancel.status === 'Cancelado' ? 'Contrato já cancelado' : 'Confirmar Cancelamento'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  )
}
