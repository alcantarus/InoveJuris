'use client'

import React, { useState, useEffect, useMemo } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { 
  Search, 
  Plus, 
  MoreVertical, 
  Trash2, 
  Edit2,
  AlertTriangle,
  Check,
  DollarSign,
  CheckCircle2,
  XCircle,
  Clock,
  Link as LinkIcon,
  Copy,
  Phone,
  RefreshCw,
  Power,
  PowerOff,
  Gift,
  User,
  Wallet,
  X,
  type LucideIcon
} from 'lucide-react'
import { toast } from 'sonner'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { BirthdayCardGenerator } from '@/components/BirthdayCardGenerator'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { formatCPF, formatCNPJ, formatPhone, cn, formatDate, formatDateTime, formatCurrency, removeAccents } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { PaymentFields } from '@/components/indicadores/PaymentFields'
import { BtnAcao } from '@/components/BtnAcao'

interface Indicator {
  id: number
  name: string
  phone: string
  cpf: string | null
  pixKey: string
  email: string
  data_nascimento: string | null
  created_at: string
  indicator_tokens?: { token: string }[]
}

interface Contract {
  id: number
  client_id: number
  clients: { name: string }
  contractDate: string
  contractValue: number
  base_comissao: number
  commissionPercent: number
  commissionValue: number
  commissionPaid: boolean
  status: string
}

const MobileField = ({ label, children, className }: { label: string, children: React.ReactNode, className?: string }) => (
  <div className={cn('min-w-0', className)}>
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-slate-700 break-words min-w-0 mt-0.5">{children}</div>
  </div>
)

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave, seções em card e rodapé fixo de ações.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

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

// Shared row helpers (used by both the desktop tables and the mobile cards)
const getCommissionRowState = (contract: Contract, status: any) => {
  const isCancelado = contract.status === 'Cancelado'
  const balance = Number(status?.remaining_balance || 0)
  return {
    isCancelado,
    hasBalance: balance > 0,
    totalCommission: isCancelado ? 0 : Number(status?.total_commission || 0),
    totalPaid: Number(status?.total_paid || 0),
    balance: isCancelado ? 0 : balance,
    rowClass: isCancelado
      ? 'bg-red-50/50 opacity-75'
      : balance <= 0 ? 'bg-emerald-50' : '',
    hoverClass: isCancelado ? '' : balance <= 0 ? 'hover:bg-emerald-100/50' : 'hover:bg-[#f6faff]',
    valueClass: isCancelado ? 'line-through text-slate-500' : 'text-slate-900',
    balanceClass: isCancelado ? 'text-slate-500 line-through' : 'text-emerald-600'
  }
}

const getTokenStatus = (token: any) => {
  const isExpired = token.type === 'temporary' && token.expires_at && new Date() > new Date(token.expires_at)
  return {
    label: !token.is_active ? 'Revogado' : isExpired ? 'Expirado' : 'Ativo',
    colorClass: !token.is_active ? 'bg-red-100 text-red-700' : isExpired ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
  }
}

const copyPortalLink = async (tokenValue: string) => {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/portal/indicador/${tokenValue}`)
    toast.success('Link copiado para a área de transferência!')
  } catch {
    toast.error('Não foi possível copiar automaticamente. Copie o link da lista.')
  }
}

export default function IndicadoresPage() {
  const { isVisible } = usePrivacy()
  const { user } = useAuth()
  const [indicators, setIndicators] = useState<Indicator[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [selectedBirthdayIndicator, setSelectedBirthdayIndicator] = useState<Indicator | null>(null)
  const [editingIndicator, setEditingIndicator] = useState<Indicator | null>(null)
  const [mounted, setMounted] = useState(false)

  // Commission Modal State
  const [commissionsModalOpen, setCommissionsModalOpen] = useState(false)
  const [selectedIndicator, setSelectedIndicator] = useState<Indicator | null>(null)
  const [indicatorContracts, setIndicatorContracts] = useState<Contract[]>([])

  // Access Modal State
  const [isAccessModalOpen, setIsAccessModalOpen] = useState(false)
  const [selectedIndicatorForAccess, setSelectedIndicatorForAccess] = useState<Indicator | null>(null)
  const [indicatorTokens, setIndicatorTokens] = useState<any[]>([])
  const [tempLinkDuration, setTempLinkDuration] = useState('24') // hours

  const [formData, setFormData] = useState<Partial<Indicator>>({
    name: '',
    phone: '',
    cpf: '',
    pixKey: '',
    email: '',
    data_nascimento: ''
  })

  const [pixKeyType, setPixKeyType] = useState('CPF')

  useEffect(() => {
    const fetchIndicators = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        return
      }

      const { data, error } = await supabase
        .from('indicators')
        .select('*, indicator_tokens(token)')
        .order('name')
      
      if (error) {
        console.error('Error fetching indicators:', error.message || error)
      } else {
        setIndicators(data || [])
      }
      setMounted(true)
    }

    fetchIndicators()
  }, [])

  const fetchIndicatorTokens = async (indicatorId: number) => {
    const { data, error } = await supabase
      .from('indicator_tokens')
      .select('*')
      .eq('indicator_id', indicatorId)
      .eq('environment', getAppEnv())
      .order('created_at', { ascending: false })
    
    if (error) {
      console.error('Error fetching tokens:', error)
      toast.error('Erro ao buscar acessos.')
    } else {
      setIndicatorTokens(data || [])
    }
  }

  const handleOpenAccessModal = (indicator: Indicator) => {
    setSelectedIndicatorForAccess(indicator)
    setIsAccessModalOpen(true)
    fetchIndicatorTokens(indicator.id)
  }

  const generateFixedLink = async () => {
    if (!selectedIndicatorForAccess) return

    if (!window.confirm(
      'Gerar um novo link fixo vai revogar imediatamente o link fixo atual. ' +
      'O indicador só terá acesso pelo novo link. Deseja continuar?'
    )) return

    // Deactivate existing fixed links first (somente do ambiente atual)
    await supabase
      .from('indicator_tokens')
      .update({ is_active: false })
      .eq('indicator_id', selectedIndicatorForAccess.id)
      .eq('type', 'fixed')
      .eq('environment', getAppEnv())

    const { data, error } = await supabase
      .from('indicator_tokens')
      .insert({ 
        indicator_id: selectedIndicatorForAccess.id,
        environment: getAppEnv(),
        type: 'fixed',
        is_active: true
      })
      .select('*')
      .single()
    
    if (error) {
      console.error('Error generating fixed token:', error)
      toast.error('Erro ao gerar link fixo.')
    } else {
      toast.success('Novo link fixo gerado com sucesso.')
      fetchIndicatorTokens(selectedIndicatorForAccess.id)
      await copyPortalLink(data.token)

      // Update local state to reflect the new token for the copy button in the table
      setIndicators(prev => prev.map(i => i.id === selectedIndicatorForAccess.id ? { ...i, indicator_tokens: [{ token: data.token }] } : i))
    }
  }

  const generateTempLink = async () => {
    if (!selectedIndicatorForAccess) return

    const hours = parseInt(tempLinkDuration)
    const expiresAt = new Date()
    expiresAt.setHours(expiresAt.getHours() + hours)

    const { data, error } = await supabase
      .from('indicator_tokens')
      .insert({ 
        indicator_id: selectedIndicatorForAccess.id,
        environment: getAppEnv(),
        type: 'temporary',
        expires_at: expiresAt.toISOString(),
        is_active: true
      })
      .select('*')
      .single()
    
    if (error) {
      console.error('Error generating temp token:', error)
      toast.error('Erro ao gerar link temporário.')
    } else {
      toast.success('Link temporário gerado com sucesso.')
      fetchIndicatorTokens(selectedIndicatorForAccess.id)
      await copyPortalLink(data.token)
    }
  }

  const toggleTokenStatus = async (tokenId: string, currentStatus: boolean) => {
    const { error } = await supabase
      .from('indicator_tokens')
      .update({ is_active: !currentStatus })
      .eq('id', tokenId)
      .eq('environment', getAppEnv())
    
    if (error) {
      console.error('Error toggling token status:', error)
      toast.error('Erro ao alterar status do acesso.')
    } else {
      toast.success(currentStatus ? 'Acesso revogado.' : 'Acesso reativado.')
      if (selectedIndicatorForAccess) {
        fetchIndicatorTokens(selectedIndicatorForAccess.id)
      }
    }
  }

  const handleOpenModal = (indicator?: Indicator) => {
    if (indicator) {
      setEditingIndicator(indicator)
      setFormData(indicator)
      // Try to guess pix key type
      if (indicator.pixKey.includes('@')) setPixKeyType('E-mail')
      else if (indicator.pixKey.length > 20) setPixKeyType('Chave Aleatória')
      else if (indicator.pixKey.length > 11) setPixKeyType('CNPJ') // Rough guess
      else setPixKeyType('CPF')
    } else {
      setEditingIndicator(null)
      setFormData({
        name: '',
        phone: '',
        cpf: '',
        pixKey: '',
        email: '',
        data_nascimento: ''
      })
      setPixKeyType('CPF')
    }
    setIsModalOpen(true)
  }

  const handlePixKeyChange = (value: string) => {
    let formatted = value
    switch (pixKeyType) {
      case 'Telefone':
        formatted = formatPhone(value)
        break
      case 'CPF':
        formatted = formatCPF(value)
        break
      case 'CNPJ':
        formatted = formatCNPJ(value)
        break
      case 'E-mail':
      case 'Chave Aleatória':
      default:
        formatted = value
        break
    }
    setFormData({ ...formData, pixKey: formatted })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!isSupabaseConfigured) {
      alert('Supabase não configurado. Não é possível salvar.')
      return
    }

    if (editingIndicator) {
      // Remove id, created_at, indicator_tokens from update payload to avoid errors
      const { id, created_at, indicator_tokens, ...updateData } = formData as any
      updateData.cpf = updateData.cpf || null
      updateData.data_nascimento = updateData.data_nascimento || null
      
      const { data, error } = await supabase
        .from('indicators')
        .update({ ...updateData, updated_by: user?.id || null })
        .eq('id', editingIndicator.id)
        .select()
      
      if (error) {
        console.error('Error updating indicator:', error)
        alert('Erro ao atualizar indicador.')
      } else {
        if (data) {
          setIndicators(prev => prev.map(i => i.id === editingIndicator.id ? data[0] : i))
        }
        setIsModalOpen(false)
      }
    } else {
      const { id, created_at, indicator_tokens, ...dataToInsert } = formData as any
      const insertData = { ...dataToInsert, cpf: dataToInsert.cpf || null, data_nascimento: dataToInsert.data_nascimento || null, created_by: user?.id || null, updated_by: user?.id || null }
      const { data, error } = await supabase
        .from('indicators')
        .insert([insertData])
        .select()
      
      if (error) {
        console.error('Error creating indicator:', error)
        alert(`Erro ao criar indicador: ${error.message || error.details || JSON.stringify(error)}`)
      } else {
        if (data) {
          setIndicators(prev => [...prev, data[0]])
        }
        setIsModalOpen(false)
      }
    }
  }

  const handleDelete = async (e: React.MouseEvent, id: number) => {
    e.preventDefault()
    e.stopPropagation()
    if (window.confirm('Tem certeza que deseja excluir este indicador?')) {
      const { error } = await supabase
        .from('indicators')
        .delete()
        .eq('id', id)
      
      if (error) {
        console.error('Error deleting indicator:', error)
        alert('Erro ao excluir indicador.')
      } else {
        setIndicators(prev => prev.filter(i => String(i.id) !== String(id)))
      }
    }
  }

  const [commissionStatus, setCommissionStatus] = useState<any[]>([])
  const [paymentResetKey, setPaymentResetKey] = useState(0)

  const handleOpenCommissions = async (indicator: Indicator) => {
    setSelectedIndicator(indicator)
    setIndicatorContracts([])
    setCommissionStatus([])
    setPaymentResetKey(prev => prev + 1)
    
    if (isSupabaseConfigured) {
      const [contractsRes, statusRes] = await Promise.all([
        supabase
          .from('contracts')
          .select('id, client_id, clients(name), contractDate, contractValue, base_comissao, commissionPercent, commissionValue, commissionPaid, status')
          .eq('indicator_id', indicator.id)
          .order('contractDate', { ascending: false }),
        supabase
          .from('vw_indicator_commission_status')
          .select('*')
          .eq('indicator_id', indicator.id)
      ])
      
      if (contractsRes.error) {
        console.error('Error fetching contracts for indicator:', contractsRes.error)
        alert('Erro ao buscar comissões.')
      } else {
        setIndicatorContracts(contractsRes.data as any || [])
      }
      if (statusRes.data) {
        setCommissionStatus(statusRes.data)
      }
    }
    
    setCommissionsModalOpen(true)
  }

  const handleAddPayment = async (contractId: number, value: string, paymentDescription: string) => {
    const amountPaid = value ? parseFloat(value.replace(/\./g, '').replace(',', '.')) : 0
    if (!amountPaid || amountPaid <= 0) return toast.error('Informe um valor válido')

    if (!selectedIndicator) {
      toast.error('Indicador não selecionado')
      return
    }

    // Validação de saldo e vínculo acontece no banco, na RPC. O cliente pode
    // estar com commissionStatus desatualizado; não bloqueamos por aqui.
    const { error } = await supabase.rpc('app_register_commission_payment', {
      p_contract_id: contractId,
      p_indicator_id: selectedIndicator.id,
      p_amount: amountPaid,
      p_description: paymentDescription || null
    })

    if (error) return toast.error(error.message || 'Erro ao registrar pagamento.')

    toast.success('Pagamento registrado!')
    setPaymentResetKey(prev => prev + 1)
    handleOpenCommissions(selectedIndicator!)
  }

  const handleToggleCommissionStatus = async (contractId: number, currentStatus: boolean) => {
    if (!isSupabaseConfigured) return

    const { error } = await supabase
      .from('contracts')
      .update({ commissionPaid: !currentStatus })
      .eq('id', contractId)
    
    if (error) {
      console.error('Error updating commission status:', error)
      alert('Erro ao atualizar status da comissão.')
    } else {
      setIndicatorContracts(prev => prev.map(c => 
        c.id === contractId ? { ...c, commissionPaid: !currentStatus } : c
      ))
    }
  }

  const filteredIndicators = useMemo(() => {
    const term = removeAccents(searchTerm).toLowerCase()
    return indicators.filter(i =>
      removeAccents(i.name.toLowerCase()).includes(term) ||
      (i.cpf && removeAccents(i.cpf).includes(term)) ||
      removeAccents(i.email.toLowerCase()).includes(term)
    )
  }, [indicators, searchTerm])

  if (!mounted) return null

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader 
              icon={DollarSign}
              title="Indicadores" 
              description="Gerencie os parceiros e indicadores de clientes."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <BtnAcao
              slug="indicators.create"
              type="button"
              onClick={() => handleOpenModal()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Novo Indicador
            </BtnAcao>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-800">
            <AlertTriangle className="text-amber-500 shrink-0" size={20} />
            <p className="text-sm">
              <strong>Supabase não configurado:</strong> Configure as variáveis de ambiente 
              <code className="mx-1 bg-amber-100 px-1 rounded">NEXT_PUBLIC_SUPABASE_URL</code> e 
              <code className="mx-1 bg-amber-100 px-1 rounded">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> 
              no painel do AI Studio para que os dados sejam salvos.
            </p>
          </div>
        )}

        {/* Toolbar SYNAPSE: busca e contagem */}
        <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                placeholder="Buscar por nome, CPF ou e-mail..." 
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <span className="syn-pill shrink-0 self-start border border-slate-200 bg-slate-50 text-slate-500 md:self-auto">
              {filteredIndicators.length} de {indicators.length} indicadores
            </span>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <span className="absolute left-4 right-4 top-0 z-10 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <div className="hidden md:block overflow-x-auto -mx-4 sm:mx-0">
            <table className="w-full text-left border-collapse min-w-[800px] hidden md:table">
              <thead>
                <tr className="bg-slate-50/50 border-b border-slate-200 text-sm text-slate-500">
                  <th className="p-4 font-medium">Nome</th>
                  <th className="p-4 font-medium">CPF</th>
                  <th className="p-4 font-medium">Contato</th>
                  <th className="p-4 font-medium">Chave PIX</th>
                  <th className="p-4 font-medium">Portal</th>
                  <th className="p-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eef5]">
                {filteredIndicators.map((indicator, index) => (
                  <motion.tr 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    key={indicator.id} 
                    className="group transition-colors hover:bg-[#f6faff]"
                  >
                    <td className="p-4">
                      <div className="font-medium text-slate-900">{indicator.name}</div>
                    </td>
                    <td className="p-4">
                      <span className="text-slate-600">{indicator.cpf}</span>
                    </td>
                    <td className="p-4">
                      <div className="text-sm text-slate-900">{indicator.phone}</div>
                      <div className="text-xs text-slate-500">{indicator.email}</div>
                    </td>
                    <td className="p-4">
                      <span className="text-slate-600">{indicator.pixKey}</span>
                    </td>
                    <td className="p-4">
                      <button 
                        onClick={() => handleOpenAccessModal(indicator)}
                        className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100"
                      >
                        <LinkIcon size={14} />
                        Acessos
                      </button>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center justify-end gap-2 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                        <button 
                          onClick={() => setSelectedBirthdayIndicator(indicator)}
                          className="p-2 text-slate-600 md:text-slate-400 hover:text-pink-600 hover:bg-pink-50 bg-slate-50 md:bg-transparent rounded-lg transition-colors"
                          title="Gerar Card de Aniversário"
                        >
                          <Gift size={18} />
                        </button>
                        <button 
                          onClick={() => handleOpenCommissions(indicator)}
                          className="p-2 text-slate-600 md:text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 bg-slate-50 md:bg-transparent rounded-lg transition-colors"
                          title="Ver Comissões"
                        >
                          <DollarSign size={18} />
                        </button>
                        <BtnAcao
                          slug="indicators.update"
                          type="button"
                          onClick={() => handleOpenModal(indicator)}
                          className="p-2 text-slate-600 md:text-slate-400 hover:text-blue-700 hover:bg-[#f6faff] bg-slate-50 md:bg-transparent rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          title="Editar Indicador"
                        >
                          <Edit2 size={18} />
                        </BtnAcao>
                        <BtnAcao
                          slug="indicators.delete"
                          type="button"
                          onClick={(e) => handleDelete(e, indicator.id)}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          title="Excluir Indicador"
                        >
                          <Trash2 size={18} />
                        </BtnAcao>
                      </div>
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-[#e8eef5]">
            {filteredIndicators.map((indicator) => (
              <div key={indicator.id} className="p-4 space-y-3 transition-colors hover:bg-[#f6faff]">
                <MobileField label="Nome">
                  <span className="font-semibold text-slate-900">{indicator.name}</span>
                </MobileField>
                <MobileField label="CPF">
                  <span className="text-slate-600">{indicator.cpf || '-'}</span>
                </MobileField>
                <MobileField label="Contato">
                  <div className="text-slate-900 break-words">{indicator.phone}</div>
                  <div className="text-xs text-slate-500 break-words">{indicator.email}</div>
                </MobileField>
                <MobileField label="Chave PIX">
                  <span className="text-slate-600 break-words">{indicator.pixKey}</span>
                </MobileField>
                <MobileField label="Portal">
                  <button
                    onClick={() => handleOpenAccessModal(indicator)}
                    className="min-h-[40px] inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 transition-colors hover:bg-blue-100"
                  >
                    <LinkIcon size={14} /> Acessos
                  </button>
                </MobileField>
                <MobileField label="Ações">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setSelectedBirthdayIndicator(indicator)}
                      className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-pink-50 hover:text-pink-600 rounded-lg transition-colors"
                    >
                      <Gift size={16} className="shrink-0" /> Aniversário
                    </button>
                    <button
                      onClick={() => handleOpenCommissions(indicator)}
                      className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-emerald-50 hover:text-emerald-600 rounded-lg transition-colors"
                    >
                      <DollarSign size={16} className="shrink-0" /> Comissões
                    </button>
                    <BtnAcao
                      slug="indicators.update"
                      type="button"
                      onClick={() => handleOpenModal(indicator)}
                      className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-[#f6faff] hover:text-blue-700 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Edit2 size={16} className="shrink-0" /> Editar
                    </BtnAcao>
                    <BtnAcao
                      slug="indicators.delete"
                      type="button"
                      onClick={(e) => handleDelete(e, indicator.id)}
                      className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-rose-50 hover:text-rose-600 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 size={16} className="shrink-0" /> Excluir
                    </BtnAcao>
                  </div>
                </MobileField>
              </div>
            ))}
          </div>

          {filteredIndicators.length === 0 && (
            <div className="p-12 text-center">
              <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
                <DollarSign size={26} />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Nenhum indicador encontrado</h3>
              <p className="mt-1 text-sm text-slate-500">Ajuste a busca ou cadastre um novo indicador.</p>
            </div>
          )}
        </div>

        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingIndicator ? 'Editar Indicador' : 'Novo Indicador'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <FormSection title="Dados pessoais" icon={User}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className={SYNAPSE_LABEL}>Nome Completo</label>
                  <input 
                    required
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.name || ''}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                
                <div>
                  <label className={SYNAPSE_LABEL}>CPF</label>
                  <input 
                    required
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.cpf || ''}
                    onChange={e => setFormData({ ...formData, cpf: formatCPF(e.target.value) })}
                    placeholder="000.000.000-00"
                  />
                </div>

                <div>
                  <label className={SYNAPSE_LABEL}>Data de Nascimento</label>
                  <input 
                    type="date" 
                    className={SYNAPSE_INPUT}
                    value={formData.data_nascimento || ''}
                    onChange={e => setFormData({ ...formData, data_nascimento: e.target.value })}
                  />
                </div>
              </div>
            </FormSection>

            <FormSection title="Contato" icon={Phone}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={SYNAPSE_LABEL}>Celular / WhatsApp</label>
                  <input 
                    required
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={formData.phone || ''}
                    onChange={e => setFormData({ ...formData, phone: formatPhone(e.target.value) })}
                    placeholder="(00) 00000-0000"
                  />
                </div>

                <div>
                  <label className={SYNAPSE_LABEL}>E-mail</label>
                  <input 
                    type="email" 
                    className={SYNAPSE_INPUT}
                    value={formData.email || ''}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>
              </div>
            </FormSection>

            <FormSection title="Pagamento" icon={Wallet}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={SYNAPSE_LABEL}>Tipo de Chave PIX</label>
                  <select 
                    className={SYNAPSE_INPUT}
                    value={pixKeyType}
                    onChange={e => {
                      setPixKeyType(e.target.value)
                      setFormData({ ...formData, pixKey: '' }) // Clear value on type change
                    }}
                  >
                    <option>CPF</option>
                    <option>CNPJ</option>
                    <option>Telefone</option>
                    <option>E-mail</option>
                    <option>Chave Aleatória</option>
                  </select>
                </div>

                <div>
                  <label className={SYNAPSE_LABEL}>Chave PIX</label>
                  <input 
                    required
                    type={pixKeyType === 'E-mail' ? 'email' : 'text'} 
                    className={SYNAPSE_INPUT}
                    value={formData.pixKey || ''}
                    onChange={e => handlePixKeyChange(e.target.value)}
                    placeholder={
                      pixKeyType === 'CPF' ? '000.000.000-00' :
                      pixKeyType === 'CNPJ' ? '00.000.000/0000-00' :
                      pixKeyType === 'Telefone' ? '(00) 00000-0000' :
                      pixKeyType === 'E-mail' ? 'exemplo@email.com' :
                      'Chave aleatória'
                    }
                  />
                </div>
              </div>
            </FormSection>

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
                slug={editingIndicator ? 'indicators.update' : 'indicators.create'}
                type="submit"
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                Salvar
              </BtnAcao>
            </div>
          </form>
        </Modal>

        {/* Commissions Modal */}
        <Modal
          isOpen={commissionsModalOpen}
          onClose={() => setCommissionsModalOpen(false)}
          title={`Comissões - ${selectedIndicator?.name}`}
          className="max-w-3xl"
        >
          <div className="space-y-6">
            <div className="relative flex flex-col gap-3 overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
              <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">Total de Comissões Geradas</p>
                <p className="text-2xl font-bold text-slate-900">
                  {formatCurrency(
                    indicatorContracts.filter(c => c.status !== 'Cancelado').reduce((acc, c) => acc + Number(c.commissionValue || 0), 0),
                    isVisible('indicators_commissions')
                  )}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">A Pagar</p>
                {commissionStatus.reduce((acc, s) => {
                  const contract = indicatorContracts.find(c => c.id === s.contract_id);
                  if (contract?.status === 'Cancelado') return acc;
                  return acc + Number(s.remaining_balance || 0);
                }, 0) > 0 ? (
                  <p className="text-2xl font-bold text-blue-600">
                    {formatCurrency(
                      commissionStatus.reduce((acc, s) => {
                        const contract = indicatorContracts.find(c => c.id === s.contract_id);
                        if (contract?.status === 'Cancelado') return acc;
                        return acc + Number(s.remaining_balance || 0);
                      }, 0),
                      isVisible('indicators_commissions')
                    )}
                  </p>
                ) : (
                  <p className="text-sm font-medium text-slate-500 italic">O Indicador não tem comissões a receber.</p>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-[#e3e8f2] overflow-hidden">
              <div className="hidden md:block overflow-x-auto -mx-4 sm:mx-0">
                <table className="w-full text-left border-collapse min-w-[800px] hidden md:table">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      <th className="p-4">Contrato</th>
                      <th className="p-4 text-right">Base Comissão</th>
                      <th className="p-4 text-right">Total Comissão</th>
                      <th className="p-4 text-right">Total Pago</th>
                      <th className="p-4 text-right">Saldo Devedor</th>
                      <th className="p-4 text-center">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {indicatorContracts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-500">
                          Nenhum contrato encontrado para este indicador.
                        </td>
                      </tr>
                    ) : (
                      indicatorContracts.map((contract) => {
                        const status = commissionStatus.find(s => s.contract_id === contract.id)
                        const row = getCommissionRowState(contract, status)

                        return (
                          <tr key={contract.id} className={cn("transition-colors", row.rowClass, row.hoverClass)}>
                            <td className={cn("p-4", row.isCancelado && "line-through text-slate-500")}>
                              <div className="font-medium text-slate-900">{contract.clients?.name || 'Cliente Removido'}</div>
                              <div className="text-xs text-slate-400">ID: {contract.id}</div>
                            </td>
                            <td className={cn("p-4 text-right font-medium", row.valueClass)}>
                              {formatCurrency(contract.base_comissao, isVisible('indicators_commissions'))}
                            </td>
                            <td className={cn("p-4 text-right font-medium", row.valueClass)}>
                              {formatCurrency(row.totalCommission, isVisible('indicators_commissions'))}
                            </td>
                            <td className={cn("p-4 text-right font-medium", row.valueClass)}>
                              {formatCurrency(row.totalPaid, isVisible('indicators_commissions'))}
                            </td>
                            <td className={cn("p-4 text-right font-bold", row.balanceClass)}>
                              {formatCurrency(row.balance, isVisible('indicators_commissions'))}
                            </td>
                            <td className="p-4 text-center">
                              {row.isCancelado ? (
                                <span className="inline-flex items-center px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-800 border border-red-200 no-underline">
                                  Cancelado
                                </span>
                              ) : row.hasBalance ? (
                                <PaymentFields
                                  key={`${contract.id}-${paymentResetKey}`}
                                  contractId={contract.id}
                                  onPay={handleAddPayment}
                                />
                              ) : (
                                <span className="text-emerald-700 font-semibold text-sm">Quitado</span>
                              )}
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-slate-100">
                {indicatorContracts.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">
                    Nenhum contrato encontrado para este indicador.
                  </div>
                ) : (
                  indicatorContracts.map((contract) => {
                    const status = commissionStatus.find(s => s.contract_id === contract.id)
                    const row = getCommissionRowState(contract, status)
                    const canSeeValues = isVisible('indicators_commissions')

                    return (
                      <div key={contract.id} className={cn("p-4 space-y-3", row.rowClass, row.hoverClass)}>
                        <MobileField label="Contrato">
                          <div className={cn("font-semibold text-slate-900 break-words", row.isCancelado && "line-through text-slate-500")}>
                            {contract.clients?.name || 'Cliente Removido'}
                          </div>
                          <div className="text-xs text-slate-400">ID: {contract.id}</div>
                        </MobileField>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                          <MobileField label="Base Comissão">
                            <span className={cn("font-medium", row.valueClass)}>{formatCurrency(contract.base_comissao, canSeeValues)}</span>
                          </MobileField>
                          <MobileField label="Total Comissão">
                            <span className={cn("font-medium", row.valueClass)}>{formatCurrency(row.totalCommission, canSeeValues)}</span>
                          </MobileField>
                          <MobileField label="Total Pago">
                            <span className={cn("font-medium", row.valueClass)}>{formatCurrency(row.totalPaid, canSeeValues)}</span>
                          </MobileField>
                          <MobileField label="Saldo Devedor">
                            <span className={cn("font-bold", row.balanceClass)}>{formatCurrency(row.balance, canSeeValues)}</span>
                          </MobileField>
                        </div>
                        <MobileField label="Ação">
                          {row.isCancelado ? (
                            <span className="inline-flex items-center px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-800 border border-red-200 no-underline">
                              Cancelado
                            </span>
                          ) : row.hasBalance ? (
                            <PaymentFields
                              key={`${contract.id}-${paymentResetKey}`}
                              contractId={contract.id}
                              mobile
                              onPay={handleAddPayment}
                            />
                          ) : (
                            <span className="text-emerald-700 font-semibold text-sm">Quitado</span>
                          )}
                        </MobileField>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button
                type="button"
                onClick={() => setCommissionsModalOpen(false)}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 sm:min-w-[140px] sm:flex-none"
              >
                <X size={16} />
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => setCommissionsModalOpen(false)}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                Salvar
              </button>
            </div>
          </div>
        </Modal>

        {/* Access Management Modal */}
        <Modal
          isOpen={isAccessModalOpen}
          onClose={() => setIsAccessModalOpen(false)}
          title={`Gerenciar Acessos - ${selectedIndicatorForAccess?.name}`}
          className="max-w-3xl"
        >
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="relative overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-4">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
                <h3 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                  <LinkIcon size={18} className="text-blue-600" />
                  Link Fixo
                </h3>
                <p className="text-sm text-slate-600 mb-4">
                  Um link permanente que o indicador pode usar para consultar suas comissões a qualquer momento.
                </p>
                <BtnAcao
                  slug="indicators.update"
                  type="button"
                  onClick={generateFixedLink}
                  className="w-full flex items-center justify-center gap-2 bg-white border border-blue-200 text-blue-700 px-4 py-2 rounded-lg hover:bg-[#f6faff] transition-colors font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <RefreshCw size={16} />
                  Gerar Novo Link Fixo
                </BtnAcao>
              </div>

              <div className="relative overflow-hidden rounded-xl border border-[#e3e8f2] bg-white p-4">
                <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-amber-400 to-orange-400" />
                <h3 className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                  <Clock size={18} className="text-amber-600" />
                  Link Temporário
                </h3>
                <p className="text-sm text-slate-600 mb-4">
                  Um link com validade definida. Ideal para acessos pontuais e maior segurança.
                </p>
                <div className="flex gap-2">
                  <select
                    value={tempLinkDuration}
                    onChange={(e) => setTempLinkDuration(e.target.value)}
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                  >
                    <option value="24">24 Horas</option>
                    <option value="48">48 Horas</option>
                    <option value="168">7 Dias</option>
                  </select>
                  <BtnAcao
                    slug="indicators.update"
                    type="button"
                    onClick={generateTempLink}
                    className="flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors font-medium whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus size={16} />
                    Gerar
                  </BtnAcao>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3 className="font-semibold text-slate-800">Links Gerados</h3>
                <button
                  type="button"
                  onClick={() => selectedIndicatorForAccess && fetchIndicatorTokens(selectedIndicatorForAccess.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-700 px-2 py-1 rounded-lg hover:bg-[#f6faff] transition-colors"
                >
                  <RefreshCw size={14} />
                  Atualizar
                </button>
              </div>
              <div className="bg-white border border-[#e3e8f2] rounded-xl overflow-hidden">
                <div className="hidden md:block">
                <table className="w-full table-fixed text-left border-collapse hidden md:table">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-xs uppercase tracking-wider">
                      <th className="w-[13%] px-2.5 py-3 font-medium">Tipo</th>
                      <th className="w-[16%] px-2.5 py-3 font-medium">Gerado em</th>
                      <th className="w-[16%] px-2.5 py-3 font-medium">Expira em</th>
                      <th className="w-[23%] px-2.5 py-3 font-medium">Último acesso</th>
                      <th className="w-[16%] px-2.5 py-3 font-medium">Status</th>
                      <th className="w-[16%] px-2.5 py-3 font-medium text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {indicatorTokens.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-slate-500">
                          Nenhum link gerado para este indicador.
                        </td>
                      </tr>
                    ) : (
                      indicatorTokens.map((token) => {
                        const tokenStatus = getTokenStatus(token)

                        return (
                          <tr key={token.id} className="hover:bg-slate-50 transition-colors">
                            <td className="px-2.5 py-3 align-top">
                              <span className={`syn-pill border ${token.type === 'fixed' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
                                {token.type === 'fixed' ? 'Fixo' : 'Temporário'}
                              </span>
                            </td>
                            <td className="px-2.5 py-3 align-top text-sm text-slate-600">
                              {formatDate(token.created_at)}
                            </td>
                            <td className="px-2.5 py-3 align-top text-sm text-slate-600">
                              {token.expires_at ? formatDate(token.expires_at) : '-'}
                            </td>
                            <td className="px-2.5 py-3 align-top text-sm text-slate-600 break-words">
                              {token.last_accessed_at ? formatDateTime(token.last_accessed_at) : 'Nunca acessado'}
                            </td>
                            <td className="px-2.5 py-3 align-top">
                              <span className={`syn-pill border ${tokenStatus.colorClass}`}>
                                {tokenStatus.label}
                              </span>
                            </td>
                            <td className="px-2.5 py-3 align-top text-right">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => copyPortalLink(token.token)}
                                  className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-[#f6faff] rounded transition-colors"
                                  title="Copiar Link"
                                >
                                  <Copy size={16} />
                                </button>
                                <BtnAcao
                                  slug="indicators.update"
                                  type="button"
                                  onClick={() => toggleTokenStatus(token.id, token.is_active)}
                                  className={`p-1.5 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${token.is_active ? 'text-slate-500 hover:text-red-600 hover:bg-red-50' : 'text-slate-500 hover:text-emerald-600 hover:bg-emerald-50'}`}
                                  title={token.is_active ? 'Revogar Acesso' : 'Reativar Acesso'}
                                >
                                  {token.is_active ? <PowerOff size={16} /> : <Power size={16} />}
                                </BtnAcao>
                              </div>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
                </div>

                {/* Mobile Card View */}
                <div className="md:hidden divide-y divide-slate-100">
                  {indicatorTokens.length === 0 ? (
                    <div className="p-6 text-center text-sm text-slate-500">
                      Nenhum link gerado para este indicador.
                    </div>
                  ) : (
                    indicatorTokens.map((token) => {
                      const tokenStatus = getTokenStatus(token)

                      return (
                        <div key={token.id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <MobileField label="Tipo" className="flex-1">
                              <span className={`syn-pill border ${token.type === 'fixed' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>
                                {token.type === 'fixed' ? 'Fixo' : 'Temporário'}
                              </span>
                            </MobileField>
                            <MobileField label="Status">
                              <span className={`syn-pill border ${tokenStatus.colorClass}`}>
                                {tokenStatus.label}
                              </span>
                            </MobileField>
                          </div>
                          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                            <MobileField label="Gerado em">{formatDate(token.created_at)}</MobileField>
                            <MobileField label="Expira em">{token.expires_at ? formatDate(token.expires_at) : '-'}</MobileField>
                            <MobileField label="Último acesso" className="col-span-2">
                              {token.last_accessed_at ? formatDateTime(token.last_accessed_at) : 'Nunca acessado'}
                            </MobileField>
                          </div>
                          <MobileField label="Ações">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                onClick={() => copyPortalLink(token.token)}
                                className="min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-xs font-medium text-slate-600 bg-slate-50 hover:bg-[#f6faff] hover:text-blue-700 rounded-lg transition-colors"
                                title="Copiar Link"
                              >
                                <Copy size={16} className="shrink-0" /> Copiar Link
                              </button>
                              <BtnAcao
                                slug="indicators.update"
                                type="button"
                                onClick={() => toggleTokenStatus(token.id, token.is_active)}
                                className={`min-h-[40px] px-2 py-2 flex items-center justify-center gap-2 text-xs font-medium bg-slate-50 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${token.is_active ? 'text-slate-600 hover:bg-red-50 hover:text-red-600' : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-600'}`}
                                title={token.is_active ? 'Revogar Acesso' : 'Reativar Acesso'}
                              >
                                {token.is_active ? <PowerOff size={16} className="shrink-0" /> : <Power size={16} className="shrink-0" />}
                                {token.is_active ? 'Revogar' : 'Reativar'}
                              </BtnAcao>
                            </div>
                          </MobileField>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button
                type="button"
                onClick={() => setIsAccessModalOpen(false)}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 sm:min-w-[140px] sm:flex-none"
              >
                <X size={16} />
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => setIsAccessModalOpen(false)}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                Salvar
              </button>
            </div>
          </div>
        </Modal>

        <BirthdayCardGenerator 
          isOpen={!!selectedBirthdayIndicator}
          onClose={() => setSelectedBirthdayIndicator(null)}
          clientName={selectedBirthdayIndicator?.name || ''}
          clientId={selectedBirthdayIndicator ? `indicator_${selectedBirthdayIndicator.id}` : ''}
          onGenerated={() => {
            // O log é gravado pelo BirthdayCardGenerator (uma única vez).
            setSelectedBirthdayIndicator(null)
          }}
        />
      </div>
    </DashboardLayout>
  )
}
