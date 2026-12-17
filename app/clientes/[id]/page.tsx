'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { AnexosArquivos } from '@/components/files/AnexosArquivos'
import { useParams, useRouter } from 'next/navigation'
import DashboardLayout from '../../dashboard-layout'
import { 
  ArrowLeft, 
  User, 
  Mail, 
  Phone, 
  MapPin, 
  FileText, 
  Briefcase, 
  CreditCard, 
  History, 
  Tag, 
  Plus,
  MessageCircle,
  PhoneCall,
  Video,
  Calendar,
  Download,
  Trash2,
  Edit2,
  Link as LinkIcon,
  Layers,
  Check,
  Coins,
  Truck,
  HeartHandshake,
  UserCheck,
  type LucideIcon
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { getAppEnv } from '@/lib/env'
import { storageUrl, uploadStorageFile, removeStorageFile } from '@/lib/storage-client'
import { formatCurrency, formatDate, cn, getTodayBR } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { motion } from 'motion/react'
import { BtnAcao } from '@/components/BtnAcao'
import { ClientAreaSections } from '@/components/clients/ClientAreaSections'
import { DadosPorArea } from '@/components/parceiros/DadosPorArea'
import { ParceiroFichaPanel, type FichaPanelTabDef, type FichaTab } from '@/components/parceiros/ParceiroFichaPanel'
import { buildUnifiedFichaTabs, panelTabForUnified } from '@/components/parceiros/parceiros-logic'
import { maskMinorName } from '@/components/parceiros/parceiros-logic'
import { isMinorRow, MINOR_REDACTED_NAME } from '@/lib/parceiros/privacy'
import {
  BTN_ICON,
  BTN_ICON_DANGER,
  BTN_OUTLINE,
  BTN_PRIMARY,
  BTN_PRIMARY_FOOTER,
  BTN_SECONDARY,
  BTN_SECONDARY_SM,
} from '@/lib/button-styles'

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave, seções em card e rodapé fixo de ações.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'min-h-[44px] md:min-h-0 w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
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

export default function ClientProfilePage() {
  usePrivacyVersion()
  const params = useParams()
  const router = useRouter()
  const { user, can, permissionsReady } = useAuth()
  const canSeeMinor = permissionsReady && can('clients.minor.read')
  const clientId = params.id as string

  const [client, setClient] = useState<any>(null)
  const [processes, setProcesses] = useState<any[]>([])
  const [contracts, setContracts] = useState<any[]>([])
  const [interactions, setInteractions] = useState<any[]>([])
  const [documents, setDocuments] = useState<any[]>([])
  const [tags, setTags] = useState<any[]>([])
  
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('overview')
  const [panelTabs, setPanelTabs] = useState<FichaPanelTabDef[]>([])

  const [showInteractionModal, setShowInteractionModal] = useState(false)
  const [showLinkProcessModal, setShowLinkProcessModal] = useState(false)
  const [availableProcesses, setAvailableProcesses] = useState<any[]>([])
  const [selectedProcessId, setSelectedProcessId] = useState<string>('')
  const [isLinkingProcess, setIsLinkingProcess] = useState(false)
  const [newInteraction, setNewInteraction] = useState({
    type: 'Call',
    notes: '',
    date: ''
  })

  useEffect(() => {
    setNewInteraction(prev => ({
      ...prev,
      date: getTodayBR()
    }))
  }, [])
  const [isSubmittingInteraction, setIsSubmittingInteraction] = useState(false)

  const [isUploading, setIsUploading] = useState(false)
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const [showTagModal, setShowTagModal] = useState(false)
  const [newTag, setNewTag] = useState('')
  const [isAddingTag, setIsAddingTag] = useState(false)

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTag.trim()) return
    setIsAddingTag(true)
    try {
      const { data, error } = await supabase
        .from('client_tags')
        .insert([{ client_id: clientId, tag: newTag.trim() }])
        .select()
        .single()
      if (error) throw error
      setTags([...tags, data])
      setNewTag('')
      setShowTagModal(false)
    } catch (error) {
      console.error('Error adding tag:', error)
      alert('Erro ao adicionar tag.')
    } finally {
      setIsAddingTag(false)
    }
  }

  useEffect(() => {
    const fetchClientData = async () => {
      if (!isSupabaseConfigured || !clientId) return

      try {
        // A2: sonda mínima primeiro (só o que decide a trava). Esta página
        // só usa nome/isMinor do cadastro — documento, endereço, telefone e
        // nascimento não vêm mais para o navegador daqui. Menor sem
        // clients.minor.read: nem o nome é buscado, e processos/contratos/
        // interações/documentos/tags também não são carregados.
        const { data: probe, error: probeError } = await supabase
          .from('clients')
          .select('id, status, type, "birthDate", "isMinor"')
          .eq('id', clientId)
          .single()

        if (probeError) throw probeError

        if (isMinorRow(probe) && !canSeeMinor) {
          setClient({ ...probe, name: MINOR_REDACTED_NAME })
          setProcesses([]); setContracts([]); setInteractions([])
          setDocuments([]); setTags([])
          return
        }

        const { data: clientData, error: clientError } = await supabase
          .from('clients')
          .select('id, name, status, type, "birthDate", "isMinor"')
          .eq('id', clientId)
          .single()

        if (clientError) throw clientError
        setClient(clientData)

        // Fetch Processes
        const { data: processesData } = await supabase
          .from('processes')
          .select('*')
          .eq('client_id', clientId)
        setProcesses(processesData || [])

        // Fetch Contracts
        const { data: contractsData } = await supabase
          .from('contracts')
          .select('*')
          .eq('client_id', clientId)
        setContracts(contractsData || [])

        // Fetch Interactions
        const { data: interactionsData } = await supabase
          .from('client_interactions')
          .select('*, users(name)')
          .eq('client_id', clientId)
          .order('date', { ascending: false })
        setInteractions(interactionsData || [])

        // Fetch Documents
        const { data: docsData } = await supabase
          .from('client_documents')
          .select('*')
          .eq('client_id', clientId)
          .order('uploaded_at', { ascending: false })
        setDocuments(docsData || [])

        // Fetch Tags
        const { data: tagsData } = await supabase
          .from('client_tags')
          .select('*')
          .eq('client_id', clientId)
        setTags(tagsData || [])

      } catch (error) {
        console.error('Error fetching client data:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchClientData()
    // canSeeMinor entra na dependência: quando as permissões terminam de
    // carregar, a ficha recarrega liberando (ou mantendo) a trava do menor.
  }, [clientId, canSeeMinor])

  // Barra ÚNICA de abas: papéis (painel) + ficha, sem duplicar conteúdo.
  const onPanelTabsChange = useCallback((tabs: FichaPanelTabDef[]) => {
    setPanelTabs((prev) => (JSON.stringify(prev) === JSON.stringify(tabs) ? prev : tabs))
  }, [])
  const unifiedTabs = useMemo(() => buildUnifiedFichaTabs(
    panelTabs,
    { processes: processes.length, contracts: contracts.length, documents: documents.length, interactions: interactions.length },
    {
      processes: !permissionsReady || can('processes.read'),
      contracts: !permissionsReady || can('contracts.read'),
      documents: !permissionsReady || can('documents.read'),
    },
  ), [panelTabs, processes.length, contracts.length, documents.length, interactions.length, permissionsReady, can])

  if (loading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-64">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      </DashboardLayout>
    )
  }

  if (!client) {
    return (
      <DashboardLayout>
        <div className="rounded-2xl border border-[#e3e8f2] bg-white px-4 sm:px-6 py-6 sm:py-12 text-center shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <h2 className="text-xl font-extrabold tracking-tight text-slate-800">Cliente não encontrado</h2>
          <button onClick={() => router.push('/clientes')} className={cn(BTN_SECONDARY_SM, 'min-h-[44px] md:min-h-0', 'mt-4')}>Voltar para Parceiros</button>
        </div>
      </DashboardLayout>
    )
  }

  const handleGenerateOnboardingLink = async () => {
    if (isMinorRow(client) && !canSeeMinor) {
      alert('Cadastro de menor protegido: é necessária a permissão de ver cadastro de menor (clients.minor.read).')
      return
    }
    try {
      const token = crypto.randomUUID()
      const expiresAt = new Date()
      expiresAt.setDate(expiresAt.getDate() + 7) // Expires in 7 days

      const dataToInsert = {
          client_id: parseInt(clientId, 10),
          token,
          expires_at: expiresAt.toISOString(),
          environment: getAppEnv()
      };

      const { error } = await supabase
        .from('client_onboarding_tokens')
        .insert([dataToInsert])

      if (error) throw error;

      const url = `${window.location.origin}/onboarding/${token}`
      await navigator.clipboard.writeText(url)
      alert('Link de onboarding gerado e copiado para a área de transferência!')
    } catch (error) {
      console.error('Error generating onboarding link:', error)
      alert('Erro ao gerar link de onboarding: ' + (error as any).message)
    }
  }

  const fetchAvailableProcesses = async () => {
    const { data, error } = await supabase
      .from('processes')
      .select('*')
      .is('client_id', null)
    if (error) {
      console.error('Error fetching available processes:', error)
      return
    }
    setAvailableProcesses(data || [])
    setShowLinkProcessModal(true)
  }

  const handleLinkProcess = async () => {
    if (!selectedProcessId) return
    setIsLinkingProcess(true)
    try {
      const { error } = await supabase
        .from('processes')
        .update({ client_id: clientId })
        .eq('id', selectedProcessId)
      if (error) throw error
      
      // Update local state
      const linkedProcess = availableProcesses.find(p => p.id === Number(selectedProcessId))
      setProcesses([...processes, linkedProcess])
      setShowLinkProcessModal(false)
      setSelectedProcessId('')
    } catch (error) {
      console.error('Error linking process:', error)
      alert('Erro ao vincular processo.')
    } finally {
      setIsLinkingProcess(false)
    }
  }

  const handleAddInteraction = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSubmittingInteraction(true)
    try {
      const { data, error } = await supabase
        .from('client_interactions')
        .insert([{
          client_id: clientId,
          type: newInteraction.type,
          notes: newInteraction.notes,
          date: newInteraction.date,
          user_id: user?.id,
          environment: getAppEnv()
        }])
        .select('*, users(name)')
        .single()

      if (error) throw error

      setInteractions([data, ...interactions])
      setShowInteractionModal(false)
      setNewInteraction({ type: 'Call', notes: '', date: getTodayBR() })
    } catch (error) {
      console.error('Error adding interaction:', error)
      alert('Erro ao registrar interação.')
    } finally {
      setIsSubmittingInteraction(false)
    }
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setIsUploading(true)
    try {
      const fileExt = file.name.split('.').pop()
      const fileName = `${crypto.randomUUID()}.${fileExt}`

      // Upload feito no servidor com service role. Gravamos apenas o path
      // relativo; a exibicao passa pela rota de URL assinada.
      const { path } = await uploadStorageFile('client_documents', file, {
        clientId,
        path: fileName,
      })

      const { data, error: dbError } = await supabase
        .from('client_documents')
        .insert([{
          client_id: clientId,
          file_url: path,
          document_type: file.name,
          created_by: user?.id,
          environment: getAppEnv()
        }])
        .select()
        .single()

      if (dbError) throw dbError

      setDocuments([data, ...documents])
      alert('Documento adicionado com sucesso!')
    } catch (error) {
      console.error('Error uploading document:', error)
      alert('Erro ao fazer upload do documento.')
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const handleDeleteDocument = async (doc: any) => {
    if (!doc?.id) return
    if (!confirm(`Excluir o documento "${doc.document_type || 'Documento'}"? Esta ação não pode ser desfeita.`)) return

    setDeletingDocId(doc.id)
    try {
      if (doc.file_url) {
        try {
          await removeStorageFile('client_documents', doc.file_url)
        } catch (storageError) {
          console.warn('Falha ao remover arquivo do storage (seguindo com remoção do registro):', storageError)
        }
      }

      const { error } = await supabase
        .from('client_documents')
        .delete()
        .eq('id', doc.id)

      if (error) throw error

      setDocuments((prev) => prev.filter((d) => d.id !== doc.id))
    } catch (error) {
      console.error('Erro ao excluir documento:', error)
      alert('Erro ao excluir documento.')
    } finally {
      setDeletingDocId(null)
    }
  }

  // Contratos cancelados nao entram no valor total exibido no resumo.
  const minorMasked = isMinorRow(client) && !canSeeMinor
  const displayName = minorMasked ? maskMinorName(client.name) : client.name
  const totalContractValue = contracts
    .filter((curr) => String(curr.status || '').toLowerCase() !== 'cancelado')
    .reduce((acc, curr) => acc + Number(curr.contractValue || 0), 0)

  const TAB_ICONS: Record<string, LucideIcon> = {
    overview: User, cliente: UserCheck, indicador: Coins, fornecedor: Truck,
    responsavel: HeartHandshake, processes: Briefcase, contracts: CreditCard,
    documents: FileText, areas: Layers, history: History,
  }
  const effectiveTab = unifiedTabs.some((t) => t.id === activeTab) ? activeTab : 'overview'

  return (
    <DashboardLayout>
      <div className="space-y-4 pb-10 sm:space-y-6">
        {/* Header / Back Button */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push('/clientes')}
            className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
            title="Voltar para Parceiros"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              <span>InoveJuris</span>
              <span className="text-slate-300">/</span>
              <span>Parceiros</span>
              <span className="text-slate-300">/</span>
              <span className="text-slate-500">Perfil</span>
            </div>
            <h1 className="text-[20px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-2xl">Ficha do Parceiro</h1>
          </div>
        </div>

        {/* Cabeçalho único + barra única de abas: o painel de papéis traz
            identidade, selos, ações de papel e o conteúdo das abas dele;
            a página injeta a barra mesclada e as ações da ficha. */}
        <ParceiroFichaPanel
          clientId={Number(clientId)}
          tab={panelTabForUnified(effectiveTab) as FichaTab | 'none'}
          onTabsChange={onPanelTabsChange}
          headerExtra={(
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <BtnAcao
                slug="clients.update"
                onClick={handleGenerateOnboardingLink}
                className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`}
                title="Gerar Link de Atualização Cadastral"
              >
                <LinkIcon size={16} /> Link Onboarding
              </BtnAcao>
              <button className={`${BTN_OUTLINE} min-h-[44px] md:min-h-0`}>
                <MessageCircle size={16} /> WhatsApp
              </button>
              <button className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`} onClick={() => setActiveTab('overview')}>
                <Edit2 size={16} /> Editar dados
              </button>
              <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" aria-hidden="true" />
              {tags.map(tag => (
                <span key={tag.id} className="inline-flex max-w-full items-center gap-1 break-words rounded-full border border-[#e3e8f2] bg-[#f6faff] px-3 py-1 text-xs font-semibold text-slate-600">
                  <Tag size={12} className="text-blue-600" /> {tag.tag}
                </span>
              ))}
              <BtnAcao
                slug="clients.update"
                onClick={() => setShowTagModal(true)}
                className={`${BTN_SECONDARY_SM} min-h-[44px] md:min-h-0`}
              >
                <Plus size={12} /> Adicionar Tag
              </BtnAcao>
            </div>
          )}
          tabBar={(
            <div role="tablist" aria-label="Abas da ficha do parceiro" className="syn-scroll ij-tabbar mt-4 sm:mt-5 flex max-w-full overflow-x-auto rounded-2xl border border-[#e3e8f2] bg-white p-1.5 shadow-[0_2px_6px_rgba(20,35,70,.04)]">
              {unifiedTabs.map(tab => {
                const Icon = TAB_ICONS[tab.id] || User
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    aria-selected={effectiveTab === tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2.5 md:min-h-0 text-xs font-bold transition-all",
                      effectiveTab === tab.id
                        ? "bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]"
                        : "text-slate-500 hover:bg-[#f6faff] hover:text-blue-700"
                    )}
                  >
                    <Icon size={15} />
                    {tab.label}
                    {typeof tab.count === 'number' && (
                      <span className={cn(
                        "rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none",
                        effectiveTab === tab.id ? "bg-white/25 text-white" : "bg-[#edf5ff] text-blue-700"
                      )}>{tab.count}</span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        />

        {/* Tab Content */}
        <div className="mt-4 sm:mt-6">
          {effectiveTab === 'areas' && (
            <div className="space-y-4 sm:space-y-6">
              {/* Cofre por área (mockup aprovado): seções por área, Senha do
                  Meu INSS, campos personalizados por nível e histórico. */}
              <DadosPorArea clientId={Number(clientId)} clientName={displayName} />
              <div>
                <h3 className="mb-3 text-sm font-extrabold tracking-tight text-slate-900">
                  Campos personalizados já existentes por área
                </h3>
                <ClientAreaSections clientId={Number(clientId)} />
              </div>
            </div>
          )}
          {effectiveTab === 'overview' && (
            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-6">
              <h3 className="mb-4 text-base font-extrabold tracking-tight text-slate-900">Resumo</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:gap-4 sm:grid-cols-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] px-3 py-2.5 sm:px-4 sm:py-3">
                  <span className="text-sm text-slate-500">Processos Ativos</span>
                  <span className="font-extrabold text-slate-900">{processes.length}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] px-3 py-2.5 sm:px-4 sm:py-3">
                  <span className="text-sm text-slate-500">Contratos</span>
                  <span className="font-extrabold text-slate-900">{contracts.length}</span>
                </div>
                <div className="col-span-2 sm:col-span-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl border border-[#e8eef5] bg-[#f9fbfe] px-3 py-2.5 sm:px-4 sm:py-3">
                  <span className="text-sm text-slate-500">Valor Total em Contratos</span>
                  <span className="font-extrabold text-blue-700">{formatCurrency(totalContractValue)}</span>
                </div>
              </div>
            </div>
          )}

          {effectiveTab === 'processes' && (
            <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8eef5] p-4">
                <h3 className="text-sm font-extrabold tracking-tight text-slate-900">Processos Vinculados</h3>
                <button 
                  onClick={fetchAvailableProcesses}
                  className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`}
                >
                  <Plus size={14} />
                  Vincular Processo
                </button>
              </div>
              {processes.length > 0 ? (
                <>
                <div className="divide-y divide-[#e8eef5] sm:hidden">
                  {processes.map(proc => (
                    <div key={proc.id} className="space-y-1.5 p-4">
                      <p className="break-all font-mono text-xs font-semibold text-blue-700">{proc.number}</p>
                      <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                        {proc.type}
                        <span className="syn-pill border border-slate-200 bg-slate-100 text-slate-500">{proc.status}</span>
                      </p>
                    </div>
                  ))}
                </div>
                <div className="syn-scroll ij-table-wrap hidden min-w-0 overflow-x-auto sm:block">
                  <table className="w-full min-w-[520px] text-left">
                    <thead className="border-b border-[#dfe8f3] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb]">
                      <tr>
                        <th className="px-4 sm:px-6 py-3 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Número</th>
                        <th className="px-4 sm:px-6 py-3 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Tipo</th>
                        <th className="px-4 sm:px-6 py-3 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e8eef5]">
                      {processes.map(proc => (
                        <tr key={proc.id} className="transition-colors hover:bg-[#f6faff]">
                          <td className="px-4 sm:px-6 py-4 font-mono text-xs font-semibold text-blue-700">{proc.number}</td>
                          <td className="px-4 sm:px-6 py-4 text-slate-600">{proc.type}</td>
                          <td className="px-4 sm:px-6 py-4">
                            <span className="syn-pill border border-slate-200 bg-slate-100 text-slate-500">{proc.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              ) : (
                <div className="p-4 sm:p-8 text-center text-sm text-slate-500">Nenhum processo vinculado a este cliente.</div>
              )}
            </div>
          )}

          {effectiveTab === 'contracts' && (
            <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8eef5] p-4">
                <h3 className="text-sm font-extrabold tracking-tight text-slate-900">Contratos</h3>
                <button className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`}>
                  <Plus size={14} />
                  Novo Contrato
                </button>
              </div>
              {contracts.length > 0 ? (
                <>
                <div className="divide-y divide-[#e8eef5] sm:hidden">
                  {contracts.map(contract => (
                    <div key={contract.id} className="space-y-1.5 p-4">
                      <p className="break-words font-semibold text-slate-800">{contract.product}</p>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
                        <span>{contract.contractDate ? formatDate(contract.contractDate) : '-'}</span>
                        <span className="font-semibold text-slate-800">{formatCurrency(contract.contractValue)}</span>
                        <span className="syn-pill border border-slate-200 bg-slate-100 text-slate-500">{contract.status}</span>
                      </p>
                    </div>
                  ))}
                </div>
                <div className="syn-scroll ij-table-wrap hidden min-w-0 overflow-x-auto sm:block">
                  <table className="w-full min-w-[640px] text-left">
                    <thead className="border-b border-[#dfe8f3] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb]">
                      <tr>
                        <th className="px-4 sm:px-6 py-3 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Produto/Serviço</th>
                        <th className="px-4 sm:px-6 py-3 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Data</th>
                        <th className="px-4 sm:px-6 py-3 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Valor</th>
                        <th className="px-4 sm:px-6 py-3 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e8eef5]">
                      {contracts.map(contract => (
                        <tr key={contract.id} className="transition-colors hover:bg-[#f6faff]">
                          <td className="px-4 sm:px-6 py-4 font-semibold text-slate-800">{contract.product}</td>
                          <td className="px-4 sm:px-6 py-4 text-slate-600">{contract.contractDate ? formatDate(contract.contractDate) : '-'}</td>
                          <td className="px-4 sm:px-6 py-4 font-semibold text-slate-800">{formatCurrency(contract.contractValue)}</td>
                          <td className="px-4 sm:px-6 py-4">
                            <span className="syn-pill border border-slate-200 bg-slate-100 text-slate-500">{contract.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              ) : (
                <div className="p-4 sm:p-8 text-center text-sm text-slate-500">Nenhum contrato encontrado.</div>
              )}
            </div>
          )}

          {effectiveTab === 'documents' && (
            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-6">
              <AnexosArquivos
                module="clientes"
                clientId={Number(clientId)}
                titulo="Anexos no Acervo (Google Drive)"
                descricao="Arquivos grandes e procurações guardados no Drive do escritório, com acesso controlado por organização."
              />
              <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-extrabold tracking-tight text-slate-900">Documentos do Cliente</h3>
                <div>
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    onChange={handleFileUpload} 
                    className="hidden" 
                  />
                  <BtnAcao
                    slug="documents.create"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`}
                  >
                    {isUploading ? (
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                    ) : (
                      <Plus size={16} />
                    )}
                    {isUploading ? 'Enviando...' : 'Adicionar Documento'}
                  </BtnAcao>
                </div>
              </div>
              {documents.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                  {documents.map(doc => (
                    <div
                      key={doc.id}
                      className="group flex flex-wrap cursor-pointer items-start gap-3 rounded-xl border border-[#e3e8f2] p-4 transition-colors hover:border-blue-200 hover:bg-[#f6faff]"
                      onClick={() => window.open(storageUrl(doc.file_url, 'client_documents'), '_blank')}
                    >
                      <div className="rounded-lg bg-[#edf5ff] p-2 text-blue-600">
                        <FileText size={24} />
                      </div>
                      <div className="min-w-0 flex-1 basis-32">
                        <p className="ij-break font-semibold text-slate-800 sm:truncate">{doc.document_type || 'Documento'}</p>
                        <p className="text-xs text-slate-500">{formatDate(doc.uploaded_at)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                        <button
                          className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
                          title="Abrir/baixar"
                          onClick={(e) => { e.stopPropagation(); window.open(storageUrl(doc.file_url, 'client_documents'), '_blank') }}
                        >
                          <Download size={18} />
                        </button>
                        <BtnAcao
                          slug="documents.delete"
                          onClick={(e: any) => { e?.stopPropagation?.(); void handleDeleteDocument(doc) }}
                          disabled={deletingDocId === doc.id}
                          title="Excluir documento"
                          className={`${BTN_ICON_DANGER} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
                        >
                          {deletingDocId === doc.id ? (
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-red-500 border-t-transparent" />
                          ) : (
                            <Trash2 size={18} />
                          )}
                        </BtnAcao>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border-2 border-dashed border-[#e3e8f2] py-6 sm:py-12 text-center">
                  <FileText className="mx-auto mb-3 text-slate-300" size={48} />
                  <p className="font-semibold text-slate-500">Nenhum documento anexado</p>
                  <p className="mt-1 text-sm text-slate-400">Clique no botão acima para adicionar arquivos.</p>
                </div>
              )}
            </div>
          )}

          {effectiveTab === 'history' && (
            <div className="rounded-2xl border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-6">
              <div className="mb-4 sm:mb-6 flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-extrabold tracking-tight text-slate-900">Histórico de Interações</h3>
                <button 
                  onClick={() => setShowInteractionModal(true)}
                  className={`${BTN_PRIMARY} min-h-[44px] md:min-h-0`}
                >
                  <Plus size={16} /> Registrar Interação
                </button>
              </div>
              
              <div className="relative space-y-4 sm:space-y-6 before:absolute before:inset-0 before:ml-5 before:h-full before:w-0.5 before:-translate-x-px before:bg-gradient-to-b before:from-transparent before:via-slate-200 before:to-transparent md:before:mx-auto md:before:translate-x-0">
                {interactions.length > 0 ? interactions.map(interaction => (
                  <div key={interaction.id} className="group is-active relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse">
                    <div className="z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e3e8f2] bg-[#f6faff] text-blue-600 shadow-sm md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
                      {interaction.type === 'Call' && <PhoneCall size={18} />}
                      {interaction.type === 'Email' && <Mail size={18} />}
                      {interaction.type === 'Meeting' && <Video size={18} />}
                      {interaction.type === 'WhatsApp' && <MessageCircle size={18} />}
                    </div>
                    <div className="w-[calc(100%-4rem)] rounded-xl border border-[#e3e8f2] bg-white p-4 shadow-sm transition-colors hover:bg-[#f6faff] md:w-[calc(50%-2.5rem)]">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="ij-break min-w-0 font-extrabold text-slate-900">{interaction.type}</span>
                        <span className="text-xs text-slate-500">{formatDate(interaction.date)}</span>
                      </div>
                      <p className="break-words text-sm text-slate-600">{interaction.notes}</p>
                      {interaction.users?.name && (
                        <p className="ij-break mt-2 text-xs text-slate-400">Por {interaction.users.name}</p>
                      )}
                    </div>
                  </div>
                )) : (
                  <div className="relative z-10 bg-white py-5 sm:py-8 text-center text-sm text-slate-500">
                    Nenhuma interação registrada.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal Registrar Interação */}
      {showInteractionModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-[#e3e8f2] bg-white pb-[env(safe-area-inset-bottom)] shadow-xl sm:my-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:pb-0"
          >
            <div className="flex items-center justify-between border-b border-[#e8eef5] p-3.5 sm:p-6">
              <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Registrar Interação</h2>
              <button 
                onClick={() => setShowInteractionModal(false)}
                className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
              >
                &times;
              </button>
            </div>
            
            <form onSubmit={handleAddInteraction} className="space-y-4 p-3.5 sm:p-6">
              <FormSection title="Dados da interação" icon={MessageCircle}>
                <div>
                  <label className={SYNAPSE_LABEL}>Tipo de Interação</label>
                  <select 
                    className={SYNAPSE_INPUT}
                    value={newInteraction.type}
                    onChange={e => setNewInteraction({...newInteraction, type: e.target.value})}
                    required
                  >
                    <option value="Call">Ligação</option>
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Email">E-mail</option>
                    <option value="Meeting">Reunião</option>
                  </select>
                </div>
                
                <div>
                  <label className={SYNAPSE_LABEL}>Data</label>
                  <input 
                    type="date" 
                    className={SYNAPSE_INPUT}
                    value={newInteraction.date}
                    onChange={e => setNewInteraction({...newInteraction, date: e.target.value})}
                    required
                  />
                </div>

                <div>
                  <label className={SYNAPSE_LABEL}>Anotações</label>
                  <textarea 
                    className={cn(SYNAPSE_INPUT, 'resize-none')}
                    rows={4}
                    value={newInteraction.notes}
                    onChange={e => setNewInteraction({...newInteraction, notes: e.target.value})}
                    placeholder="Descreva os detalhes da interação..."
                    required
                  ></textarea>
                </div>
              </FormSection>

              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
                <button 
                  type="button"
                  onClick={() => setShowInteractionModal(false)}
                  className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`}
                >
                  Cancelar
                </button>
                <BtnAcao
                  slug="clients.update"
                  type="submit"
                  disabled={isSubmittingInteraction}
                  className={`${BTN_PRIMARY_FOOTER} min-h-[44px] md:min-h-0`}
                >
                  <Check size={15} strokeWidth={3} />
                  {isSubmittingInteraction ? 'Salvando...' : 'Salvar'}
                </BtnAcao>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* Modal Vincular Processo */}
      {showLinkProcessModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-[#e3e8f2] bg-white pb-[env(safe-area-inset-bottom)] shadow-xl sm:my-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:pb-0"
          >
            <div className="flex items-center justify-between border-b border-[#e8eef5] p-3.5 sm:p-6">
              <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Vincular Processo</h2>
              <button 
                onClick={() => setShowLinkProcessModal(false)}
                className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
              >
                &times;
              </button>
            </div>
            
            <div className="space-y-4 p-3.5 sm:p-6">
              <FormSection title="Processo" icon={LinkIcon}>
                <div>
                  <label className={SYNAPSE_LABEL}>Selecione o Processo</label>
                  <select 
                    className={SYNAPSE_INPUT}
                    value={selectedProcessId}
                    onChange={e => setSelectedProcessId(e.target.value)}
                  >
                    <option value="">Selecione um processo...</option>
                    {availableProcesses.map(proc => (
                      <option key={proc.id} value={proc.id}>{proc.number} - {proc.type}</option>
                    ))}
                  </select>
                </div>
              </FormSection>

              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
                <button 
                  type="button"
                  onClick={() => setShowLinkProcessModal(false)}
                  className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`}
                >
                  Cancelar
                </button>
                <BtnAcao
                  slug="processes.update"
                  onClick={handleLinkProcess}
                  disabled={isLinkingProcess || !selectedProcessId}
                  className={`${BTN_PRIMARY_FOOTER} min-h-[44px] md:min-h-0`}
                >
                  {isLinkingProcess ? 'Vinculando...' : 'Salvar'}
                </BtnAcao>
              </div>
            </div>
          </motion.div>
        </div>
      )}
      {showTagModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-[#e3e8f2] bg-white pb-[env(safe-area-inset-bottom)] shadow-xl sm:my-auto sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:pb-0"
          >
            <div className="flex items-center justify-between border-b border-[#e8eef5] p-3.5 sm:p-6">
              <h2 className="text-lg font-extrabold tracking-tight text-slate-900">Adicionar Tag</h2>
              <button 
                onClick={() => setShowTagModal(false)}
                className={`${BTN_ICON} grid h-11 w-11 shrink-0 place-items-center md:h-auto md:w-auto`}
              >
                &times;
              </button>
            </div>
            
            <form onSubmit={handleAddTag} className="space-y-4 p-3.5 sm:p-6">
              <FormSection title="Tag" icon={Tag}>
                <div>
                  <label className={SYNAPSE_LABEL}>Nome da Tag</label>
                  <input 
                    type="text" 
                    className={SYNAPSE_INPUT}
                    value={newTag}
                    onChange={e => setNewTag(e.target.value)}
                    placeholder="Ex: Prioridade Alta"
                    required
                  />
                </div>
              </FormSection>

              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
                <button 
                  type="button"
                  onClick={() => setShowTagModal(false)}
                  className={`${BTN_SECONDARY} min-h-[44px] md:min-h-0`}
                >
                  Cancelar
                </button>
                <BtnAcao
                  slug="clients.update"
                  type="submit"
                  disabled={isAddingTag}
                  className={`${BTN_PRIMARY_FOOTER} min-h-[44px] md:min-h-0`}
                >
                  <Check size={15} strokeWidth={3} />
                  {isAddingTag ? 'Salvando...' : 'Salvar'}
                </BtnAcao>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </DashboardLayout>
  )
}

