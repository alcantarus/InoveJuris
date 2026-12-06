'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { ClientStatsWidget } from '@/components/tasks/ClientStatsWidget'
import { ClientSlideOver } from '@/components/clients/ClientSlideOver'
import { GuardianPicker, type GuardianCandidate } from '@/components/clients/GuardianPicker'
import { ProcessPopover } from '@/components/clients/ProcessPopover'
import { 
  Search, 
  Plus, 
  MoreVertical, 
  Mail, 
  Phone, 
  MapPin, 
  Filter, 
  Download, 
  Trash2, 
  Edit2,
  Link2,
  CheckCircle2,
  XCircle,
  Users,
  User,
  Gift,
  Check,
  X
} from 'lucide-react'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { BirthdayCardGenerator } from '@/components/BirthdayCardGenerator'
import { BtnAcao } from '@/components/BtnAcao'
import { validateCPF, validateCNPJ, formatCPF, formatCNPJ, validatePIS, formatPIS, cn, formatCEP, formatPhone, removeAccents, normalizeSearchText, formatDate, formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { Loader2, AlertTriangle } from 'lucide-react'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { getAppEnv } from '@/lib/env'
import {
  fetchGuardiansForClients,
  saveClientGuardians,
  GUARDIAN_RELATIONSHIP_OPTIONS,
  GUARDIANSHIP_OPTIONS,
  getGuardianRelationshipOption,
  type GuardianLink,
} from '@/lib/client-guardians'
import Link from 'next/link'

interface Client {
  id: number
  name: string
  email: string
  phone: string
  address: string
  addressNumber: string
  addressComplement: string
  neighborhood: string
  city: string
  uf: string
  cep: string
  status: string
  type: string
  document: string | null
  inssPassword?: string
  civilStatus?: string
  profession?: string
  birthDate?: string | null
  pisNisNit?: string | null
  contractSigned: boolean
  proxySigned: boolean
  isMinor: boolean
  legalRepresentative?: string
  guardians?: GuardianLink[]
  tags: string[]
  last_contact_at?: string | null
  next_follow_up_at?: string | null
  vw_client_process_summary?: {
    active_processes_count: number
    delayed_processes_count: number
  }[]
  health_score?: number
  total_receivable?: number
  total_received?: number
  total_overdue?: number
}

const DEFAULT_CLIENTS: Client[] = [
  { 
    id: 1, 
    name: 'João Silva', 
    email: 'joao.silva@email.com', 
    phone: '(11) 98765-4321', 
    address: 'Rua das Flores, 123',
    addressNumber: '123',
    addressComplement: '',
    neighborhood: 'Centro',
    city: 'São Paulo', 
    uf: 'SP',
    cep: '01001-000',
    status: 'Ativo', 
    type: 'Pessoa Física',
    document: '123.456.789-09',
    pisNisNit: '170.33259.50-4',
    contractSigned: true,
    proxySigned: true,
    isMinor: false,
    tags: [],
    last_contact_at: null,
    next_follow_up_at: null
  },
]

function ClientCombobox({ value, onChange, placeholder, excludeId }: { value: string | null, onChange: (name: string) => void, placeholder?: string, excludeId?: number }) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [localClients, setLocalClients] = useState<{id: number, name: string, document?: string | null}[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const debouncedSearch = useDebounce(searchTerm, 300)

  useEffect(() => {
    if (value) {
      setSearchTerm(value)
    } else {
      setSearchTerm('')
    }
  }, [value])

  useEffect(() => {
    const fetchLocalClients = async () => {
      if (!isSupabaseConfigured || !isOpen) return
      
      setIsLoading(true)
      try {
        let query = supabase
          .from('clients')
          .select('id, name, document')
          .eq('environment', getAppEnv())
          .order('name')
          .limit(1000)
        
        if (excludeId) {
          query = query.neq('id', excludeId)
        }
        
        const { data, error } = await query
        if (error) throw error
        setLocalClients(data || [])
      } catch (error) {
        console.error('Error fetching local clients:', error)
      } finally {
        setIsLoading(false)
      }
    }

    fetchLocalClients()
  }, [isOpen, excludeId])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false)
        setSearchTerm(value || '')
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [value])

  const filteredClients = localClients.filter(c => 
    removeAccents(c.name).toLowerCase().includes(removeAccents(searchTerm).toLowerCase()) || 
    (c.document && removeAccents(c.document).toLowerCase().includes(removeAccents(searchTerm).toLowerCase()))
  );

  return (
    <div className="relative" ref={wrapperRef}>
      <div className="relative">
        <input
          type="text"
          className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 pl-10"
          placeholder={placeholder || "Buscar cliente..."}
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
        />
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
        {isLoading ? (
          <Loader2 className="absolute right-10 top-1/2 -translate-y-1/2 text-slate-400 animate-spin" size={16} />
        ) : null}
        {searchTerm && (
          <button 
            type="button"
            onClick={() => {
              onChange('')
              setSearchTerm('')
              setIsOpen(true)
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
          >
            <XCircle size={16} />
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
                  onChange(client.name)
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
              {isLoading ? 'Buscando...' : 'Nenhum cliente encontrado.'}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Debounce hook implementation
const useDebounce = (value: string, delay: number) => {
  const [debouncedValue, setDebouncedValue] = useState(value);
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);
    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);
  return debouncedValue;
};

export default function ClientesPage() {
  usePrivacyVersion()
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [clients, setClients] = useState<Client[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [selectedClient, setSelectedClient] = useState<Client | null>(null)
  const [selectedBirthdayClient, setSelectedBirthdayClient] = useState<Client | null>(null)
  const [editingClient, setEditingClient] = useState<Client | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    addressNumber: '',
    addressComplement: '',
    neighborhood: '',
    city: '',
    uf: '',
    cep: '',
    status: 'Ativo',
    type: 'Pessoa Física',
    document: '',
    inssPassword: '',
    civilStatus: 'Solteiro(a)',
    profession: '',
    birthDate: '',
    pisNisNit: '',
    contractSigned: false,
    proxySigned: false,
    isMinor: false,
    legalRepresentative: '',
    tags: [] as string[],
    last_contact_at: '',
    next_follow_up_at: ''
  })
  const [errors, setErrors] = useState<{ document?: string; pis?: string; cep?: string }>({})
  const [isSearchingCEP, setIsSearchingCEP] = useState(false)
  const [conflictWarning, setConflictWarning] = useState<string | null>(null)
  const [pendingSubmitData, setPendingSubmitData] = useState<any>(null)

  const [guardianLinks, setGuardianLinks] = useState<GuardianLink[]>([])
  const [guardianPick, setGuardianPick] = useState<GuardianCandidate | null>(null)
  const [guardianRelationship, setGuardianRelationship] = useState('mae')
  const [guardianLabel, setGuardianLabel] = useState('mãe')
  const [guardianshipType, setGuardianshipType] = useState('')
  const [guardianPrimary, setGuardianPrimary] = useState(true)
  const [guardianError, setGuardianError] = useState('')

  const [isLoading, setIsLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize] = useState(50)
  const [totalCount, setTotalCount] = useState(0)
  const [selectedFilter, setSelectedFilter] = useState<string | null>(null)
  const [selectedClients, setSelectedClients] = useState<number[]>([])
  
  const debouncedSearchTerm = useDebounce(searchTerm, 500);

  const filteredClients = useMemo(() => clients.filter(client => {
    if (!selectedFilter) return true;
    if (selectedFilter === 'total') return true;
    if (selectedFilter === 'minors') return client.isMinor;
    if (selectedFilter === 'assisted') return (client.guardians?.length ?? 0) > 0 || !!client.legalRepresentative;
    if (selectedFilter === 'health') return !!(client.name && client.email && client.document);
    return true;
  }), [clients, selectedFilter]);

  const toggleSelectAll = () => {
    if (selectedClients.length === filteredClients.length) {
      setSelectedClients([]);
    } else {
      setSelectedClients(filteredClients.map(c => c.id));
    }
  };

  const toggleSelectClient = (id: number) => {
    setSelectedClients(prev => 
      prev.includes(id) ? prev.filter(cId => cId !== id) : [...prev, id]
    );
  };

  const fetchClients = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setMounted(true)
      return
    }

    setIsLoading(true)

    try {
      const from = (page - 1) * pageSize
      const to = from + pageSize - 1

      // Obtém o total real de clientes para o ambiente atual
      const { count: totalCount, error: countError } = await supabase
        .from('clients')
        .select('*', { count: 'exact', head: true })
        .eq('environment', getAppEnv());

      if (countError) throw countError;
      setTotalCount(totalCount || 0);

      // Busca usando a nova RPC
      const { data, error } = await supabase.rpc('get_clients_with_process_summary', { 
        p_from: from,
        p_to: to,
        p_search_term: debouncedSearchTerm || '',
        p_environment: getAppEnv()
      })
      
      if (error) throw error
      
      const formattedClients: Client[] = (data || []).map((item: any) => ({
        ...item.client_data,
        vw_client_process_summary: [{
          active_processes_count: item.active_processes_count,
          delayed_processes_count: item.delayed_processes_count
        }],
        health_score: item.health_score,
        total_receivable: item.total_receivable,
        total_received: item.total_received,
        total_overdue: item.total_overdue
      }))

      const guardiansByClient = await fetchGuardiansForClients(
        formattedClients.map(client => client.id).filter(id => Number.isFinite(id))
      )
      setClients(formattedClients.map(client => ({
        ...client,
        guardians: guardiansByClient.get(client.id) || [],
      })))
    } catch (error: any) {
      console.error('Error fetching clients:', error.message || error)
    } finally {
      setIsLoading(false)
      setMounted(true)
    }
  }, [page, pageSize, debouncedSearchTerm]);

  useEffect(() => {
    fetchClients()
  }, [fetchClients])

  if (!mounted) return null

  const handleOpenModal = (client?: Client) => {
    setErrors({})
    if (client) {
      setEditingClient(client)
      setFormData({
        name: client.name || '',
        email: client.email || '',
        phone: client.phone || '',
        address: client.address || '',
        addressNumber: client.addressNumber || '',
        addressComplement: client.addressComplement || '',
        neighborhood: client.neighborhood || '',
        city: client.city || '',
        uf: client.uf || '',
        cep: client.cep || '',
        status: client.status || 'Ativo',
        type: client.type || 'Pessoa Física',
        document: client.document || '',
        inssPassword: client.inssPassword || '',
        civilStatus: client.civilStatus || 'Solteiro(a)',
        profession: client.profession || '',
        birthDate: client.birthDate || '',
        pisNisNit: client.pisNisNit || '',
        contractSigned: !!client.contractSigned,
        proxySigned: !!client.proxySigned,
        isMinor: !!client.isMinor,
        legalRepresentative: client.legalRepresentative || '',
        tags: client.tags || [],
        last_contact_at: client.last_contact_at ? client.last_contact_at.split('T')[0] : '',
        next_follow_up_at: client.next_follow_up_at ? client.next_follow_up_at.split('T')[0] : '',
      })
      setGuardianLinks(client.guardians || [])
      setGuardianPick(null)
      setGuardianRelationship('mae')
      setGuardianLabel('mãe')
      setGuardianshipType('')
      setGuardianPrimary((client.guardians || []).length === 0)
      setGuardianError('')
    } else {
      setEditingClient(null)
      setFormData({
        name: '',
        email: '',
        phone: '',
        address: '',
        addressNumber: '',
        addressComplement: '',
        neighborhood: '',
        city: '',
        uf: '',
        cep: '',
        status: 'Ativo',
        type: 'Pessoa Física',
        document: '',
        inssPassword: '',
        civilStatus: 'Solteiro(a)',
        profession: '',
        birthDate: '',
        pisNisNit: '',
        contractSigned: false,
        proxySigned: false,
        isMinor: false,
        legalRepresentative: '',
        tags: [],
        last_contact_at: '',
        next_follow_up_at: ''
      })
      setGuardianLinks([])
      setGuardianPick(null)
      setGuardianRelationship('mae')
      setGuardianLabel('mãe')
      setGuardianshipType('')
      setGuardianPrimary(true)
      setGuardianError('')
    }
    setIsModalOpen(true)
  }

  const handleDocumentChange = (value: string) => {
    const formatted = formData.type === 'Pessoa Física' ? formatCPF(value) : formatCNPJ(value)
    setFormData({ ...formData, document: formatted })
    setErrors({ ...errors, document: undefined })
  }

  const handlePISChange = (value: string) => {
    const formatted = formatPIS(value)
    setFormData({ ...formData, pisNisNit: formatted })
    setErrors({ ...errors, pis: undefined })
  }

  const handleCEPChange = async (value: string) => {
    const formatted = formatCEP(value)
    setFormData(prev => ({ ...prev, cep: formatted }))
    
    const cleanCEP = formatted.replace(/\D/g, '')
    if (cleanCEP.length === 8) {
      setIsSearchingCEP(true)
      setErrors(prev => ({ ...prev, cep: undefined }))
      try {
        const response = await fetch(`https://viacep.com.br/ws/${cleanCEP}/json/`)
        const data = await response.json()
        
        if (data.erro) {
          setErrors(prev => ({ ...prev, cep: 'CEP não encontrado.' }))
        } else {
          setFormData(prev => ({
            ...prev,
            address: data.logradouro || prev.address,
            neighborhood: data.bairro || prev.neighborhood,
            city: data.localidade || prev.city,
            uf: data.uf || prev.uf
          }))
          // Focus the addressNumber field if address was found
          if (data.logradouro) {
            setTimeout(() => {
              const numberInput = document.getElementById('addressNumber')
              if (numberInput) numberInput.focus()
            }, 100)
          }
        }
      } catch (error) {
        setErrors(prev => ({ ...prev, cep: 'Erro ao buscar CEP.' }))
      } finally {
        setIsSearchingCEP(false)
      }
    }
  }

  const checkConflictOfInterest = async (name: string, document: string) => {
    if (!name) return null;
    const normalizedName = normalizeSearchText(name)
    if (!normalizedName) return null;

    try {
      // Check for similar names in clients (accent-insensitive, excluding current if editing)
      let clientsQuery = supabase.from('clients').select('id, name, document')
      if (editingClient) {
        clientsQuery = clientsQuery.neq('id', editingClient.id)
      }
      const { data: clientsData } = await clientsQuery
      const similarClient = (clientsData || []).find((c: any) => normalizeSearchText(c.name).includes(normalizedName))
      if (similarClient) {
        return `Atenção: Já existe um cliente com nome similar (${similarClient.name}). Verifique se não é a mesma pessoa.`
      }

      // Check for similar names in processes (accent-insensitive)
      const { data: processesData } = await supabase
        .from('processes')
        .select('number, client')
      const similarProcess = (processesData || []).find((p: any) => normalizeSearchText(p.client).includes(normalizedName))
      if (similarProcess) {
        return `Atenção: O nome ${name} aparece no processo ${similarProcess.number}. Verifique se há conflito de interesses.`
      }

      return null;
    } catch (error) {
      console.error("Error checking conflicts:", error)
      return null;
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    // Validation
    const isCPF = formData.type === 'Pessoa Física'
    const isDocumentValid = isCPF ? validateCPF(formData.document) : validateCNPJ(formData.document)
    
    let newErrors: { document?: string; pis?: string } = {}

    if (!isDocumentValid) {
      newErrors.document = `Documento (${isCPF ? 'CPF' : 'CNPJ'}) inválido.`
    }

    if (formData.type === 'Pessoa Física' && formData.pisNisNit) {
      if (!validatePIS(formData.pisNisNit)) {
        newErrors.pis = 'PIS/NIT/NIS inválido.'
      }
    }

    // Check for duplicate document
    const duplicate = clients.find(c => 
      c.document === formData.document && 
      (!editingClient || c.id !== editingClient.id)
    )

    if (duplicate) {
      newErrors.document = `Este ${isCPF ? 'CPF' : 'CNPJ'} já está cadastrado para o cliente: ${duplicate.name}`
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors)
      return
    }

    const clientData = {
      ...formData,
      document: formData.document || null,
      pisNisNit: formData.pisNisNit || null,
      birthDate: formData.birthDate || null,
      tags: formData.tags || [],
      last_contact_at: formData.last_contact_at || null,
      next_follow_up_at: formData.next_follow_up_at || null,
      updated_by: user?.id || null
    }

    // Check for conflicts before saving
    if (!conflictWarning) {
      const warning = await checkConflictOfInterest(formData.name, formData.document);
      if (warning) {
        setConflictWarning(warning);
        setPendingSubmitData(clientData);
        return; // Stop submission to show warning
      }
    }

    await executeSubmit(clientData);
  }

  const executeSubmit = async (clientData: any) => {
    let clientId: number | undefined = editingClient?.id
    let clientError: any = null

    if (editingClient) {
      const { data, error } = await supabase
        .from('clients')
        .update(clientData)
        .eq('id', editingClient.id)
        .select('id')
      clientError = error
      if (!clientError && (!data || data.length === 0)) {
        alert('Nenhuma alteração foi salva. Verifique suas permissões ou se o cliente ainda existe.')
        return
      }
    } else {
      const { data, error } = await supabase
        .from('clients')
        .insert([{ ...clientData, created_by: user?.id || null }])
        .select('id')
        .single()
      clientError = error
      clientId = data?.id
    }

    if (clientError) {
      console.error('Error saving client:', clientError)
      alert(`Erro ao salvar cliente: ${clientError.message || clientError.details || JSON.stringify(clientError)}`)
      return
    }

    if (!clientId) {
      alert('Erro ao salvar cliente: não foi possível obter o identificador.')
      return
    }

    // Se o cliente deixou de ser menor, os vínculos antigos são removidos.
    const linksToSave = formData.isMinor ? guardianLinks : []
    const { error: guardiansError } = await saveClientGuardians(
      clientId,
      linksToSave,
      getAppEnv(),
      user?.id ?? null
    )

    if (guardiansError) {
      console.error('Error saving legal guardians:', guardiansError)
      alert(`Cliente salvo, mas não foi possível salvar os responsáveis legais: ${guardiansError}`)
      return
    }

    await fetchClients()
    setIsModalOpen(false)
    setConflictWarning(null)
    setPendingSubmitData(null)
  }

  const handleDelete = async (e: React.MouseEvent, id: number) => {
    e.preventDefault()
    e.stopPropagation()

    // 1. Verificar dependências em todas as tabelas relacionadas
    setIsLoading(true)
    try {
      // 1. Verificar dependências na tabela 'contracts'
      const { data, error } = await supabase
        .from('contracts')
        .select('id')
        .eq('client_id', id)
        .limit(1)
      
      if (error) {
        console.error('Erro ao verificar contratos:', error)
        throw error
      }
      
      if (data && data.length > 0) {
        alert('Não é possível excluir este cliente pois ele possui contratos vinculados.')
        setIsLoading(false)
        return
      }

      // 2. Excluir se não houver dependências
      if (window.confirm('Tem certeza que deseja excluir este cliente?')) {
        const { error } = await supabase
          .from('clients')
          .delete()
          .eq('id', id)
        
        if (error) {
          console.error('Error deleting client:', error)
          alert('Erro ao excluir cliente.')
        } else {
          setClients(prev => prev.filter(c => String(c.id) !== String(id)))
        }
      }
    } catch (error) {
      console.error('Error checking dependencies or deleting client:', error)
      alert('Erro ao processar exclusão.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader 
              icon={Users}
              title="Clientes" 
              description="Gerencie sua base de clientes e contatos."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <BtnAcao
              slug="clients.create"
              onClick={() => handleOpenModal()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Novo Cliente
            </BtnAcao>
          </div>
        </div>

        <ClientStatsWidget 
          clients={clients} 
          onFilterChange={setSelectedFilter} 
          selectedFilter={selectedFilter}
          totalCount={totalCount}
        />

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

        <div className="flex flex-col md:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
            <input 
              type="text" 
              placeholder="Buscar por nome, email, CPF, CNPJ ou TAG..."
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex gap-2 overflow-x-auto pb-2 md:pb-0">
            {['Processos Ativos', 'Pendências', 'Aniversariantes'].map(filter => (
              <button 
                key={filter}
                className="px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                {filter}
              </button>
            ))}
          </div>
        </div>

        {/* Removed bulk actions bar */}

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse hidden md:table table-fixed">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-4 py-4 text-sm font-semibold text-slate-600 w-[35%]">Cliente</th>
                  <th className="px-4 py-4 text-sm font-semibold text-slate-600 w-[12%] text-center" title="Próximo Follow-up">
                    <div className="flex flex-col items-center gap-1">
                      <Search size={16} className="text-slate-400" />
                      <span className="text-[10px] uppercase tracking-wider">Follow-up</span>
                    </div>
                  </th>
                  <th className="px-4 py-4 text-sm font-semibold text-slate-600 w-[10%] text-center" title="Processos">
                    <div className="flex flex-col items-center gap-1">
                      <MoreVertical size={16} className="text-slate-400" />
                      <span className="text-[10px] uppercase tracking-wider">Proc.</span>
                    </div>
                  </th>
                  <th className="px-4 py-4 text-sm font-semibold text-slate-600 w-[18%]">Status Financeiro</th>
                  <th className="px-4 py-4 text-sm font-semibold text-slate-600 w-[10%] text-center" title="Score de Saúde">
                    <div className="flex flex-col items-center gap-1">
                      <CheckCircle2 size={16} className="text-slate-400" />
                      <span className="text-[10px] uppercase tracking-wider">Score</span>
                    </div>
                  </th>
                  <th className="px-4 py-4 text-sm font-semibold text-slate-600 w-[15%] text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-12 text-center text-slate-500">
                      <div className="flex flex-col items-center gap-2">
                        <Loader2 className="animate-spin text-blue-600" size={24} />
                        <p>Buscando clientes...</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredClients.map((client) => (
                    <motion.tr 
                      key={client.id}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.15 }}
                      className="hover:bg-slate-50 transition-colors group cursor-pointer"
                      onClick={() => setSelectedClient(client)}
                    >
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            "w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0",
                            client.contractSigned ? "bg-emerald-100 text-emerald-600" : "bg-amber-100 text-amber-600"
                          )}>
                            {client.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0 overflow-hidden">
                            <span className="font-semibold text-slate-900 block truncate" title={client.name}>{client.name}</span>
                            <div className="flex flex-col gap-0.5 mt-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-slate-500 flex items-center gap-1 truncate"><Mail size={10} /> {client.email}</span>
                                <span className="text-[10px] text-slate-500 flex items-center gap-1"><Phone size={10} /> {client.phone}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-medium text-blue-600 bg-blue-50 px-1.5 rounded">{client.document}</span>
                                {client.tags && client.tags.length > 0 && (
                                  <span className="text-[10px] text-slate-400 truncate italic">
                                    {client.tags.join(', ')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <span className="text-xs font-medium text-slate-600">
                          {client.next_follow_up_at ? formatDate(client.next_follow_up_at) : '-'}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <div className="flex flex-col items-center">
                          <span className="text-sm font-bold text-slate-700">
                            {client.vw_client_process_summary?.[0]?.active_processes_count || 0}
                          </span>
                          <ProcessPopover clientId={client.id} clientName={client.name} />
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-col items-start leading-tight">
                          {client.total_overdue! > 0 ? (
                            <>
                              <span className="text-sm text-rose-600 font-bold">{formatCurrency(client.total_overdue || 0)}</span>
                              <span className="text-[10px] text-rose-500 uppercase font-medium">Atrasado</span>
                            </>
                          ) : client.total_receivable! > 0 ? (
                            <>
                              <span className="text-sm text-amber-600 font-bold">{formatCurrency(client.total_receivable || 0)}</span>
                              <span className="text-[10px] text-amber-500 uppercase font-medium">A receber</span>
                            </>
                          ) : (
                            <>
                              <span className="text-sm text-emerald-600 font-bold">R$ 0,00</span>
                              <span className="text-[10px] text-emerald-500 uppercase font-medium">Em dia</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <div className="flex flex-col items-center gap-0.5">
                          <span className={cn(
                            "text-sm font-bold",
                            client.health_score! >= 70 ? 'text-emerald-600' : client.health_score! >= 40 ? 'text-amber-600' : 'text-rose-600'
                          )}>
                            {client.health_score}%
                          </span>
                          <div className="flex items-center gap-1">
                            <div className={cn("w-1.5 h-1.5 rounded-full", client.status === 'Ativo' ? "bg-emerald-500" : "bg-slate-400")} />
                            <span className="text-[9px] uppercase text-slate-400 font-medium">{client.status}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <div className="flex items-center justify-center gap-0.5">
                          <a href={`https://wa.me/${client.phone.replace(/\D/g, '')}`} target="_blank" className="text-emerald-600 hover:text-emerald-700 p-1 hover:bg-emerald-50 rounded transition-colors" title="WhatsApp">
                            <Phone size={14} />
                          </a>
                          <button onClick={(e) => { e.stopPropagation(); setSelectedBirthdayClient(client); }} className="text-amber-500 hover:text-amber-600 p-1 hover:bg-amber-50 rounded transition-colors" title="Card Aniversário">
                            <Gift size={14} />
                          </button>
                          <Link href={`/clientes/${client.id}`} className="text-blue-500 hover:text-blue-600 p-1 hover:bg-blue-50 rounded transition-colors" title="Ver Perfil" onClick={(e) => e.stopPropagation()}>
                            <User size={14} />
                          </Link>
                          <BtnAcao slug="clients.update" onClick={(e) => { e.stopPropagation(); handleOpenModal(client); }} className="text-slate-500 hover:text-blue-600 p-1 hover:bg-slate-100 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed" title="Editar">
                            <Edit2 size={14} />
                          </BtnAcao>
                          <BtnAcao slug="clients.delete" onClick={(e) => { e.stopPropagation(); handleDelete(e as any, client.id); }} className="text-slate-500 hover:text-rose-600 p-1 hover:bg-rose-50 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed" title="Excluir">
                            <Trash2 size={14} />
                          </BtnAcao>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <div className={cn("w-2 h-2 rounded-full", Math.round((Number(!!client.email) + Number(!!client.document) + Number(!!client.phone) + Number(!!client.address)) * 25) > 50 ? "bg-emerald-500" : "bg-amber-500")} />
                          <span className="text-sm font-medium text-slate-700">
                            {Math.round((Number(!!client.email) + Number(!!client.document) + Number(!!client.phone) + Number(!!client.address)) * 25)}%
                          </span>
                        </div>
                      </td>
                    </motion.tr>
                  ))
                )}
              </tbody>
            </table>
            
            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-slate-100">
              {isLoading ? (
                <div className="p-12 text-center text-slate-500">
                  <Loader2 className="animate-spin text-blue-600 mx-auto" size={24} />
                  <p>Buscando clientes...</p>
                </div>
              ) : (
                filteredClients.map((client) => (
                  <div key={client.id} className="p-4 space-y-3">
                    <div className="flex justify-between items-start">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-sm shrink-0">
                          {client.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900">{client.name}</div>
                          <div className="text-xs text-slate-400">{client.type}</div>
                        </div>
                      </div>
                      <span className={cn(
                        "px-2.5 py-1 rounded-full text-xs font-medium",
                        client.status === 'Ativo' ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-600"
                      )}>
                        {client.status}
                      </span>
                    </div>
                    <div className="text-sm text-slate-600">
                      <span className="font-medium text-slate-500">Doc:</span> {client.document}
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm text-slate-500">
                        <Mail size={14} />
                        {client.email}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-slate-500">
                        <Phone size={14} />
                        {client.phone}
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button 
                        onClick={() => setSelectedBirthdayClient(client)}
                        className="px-3 py-1.5 bg-pink-50 text-pink-600 rounded-lg text-xs font-medium hover:bg-pink-100"
                      >
                        Gerar Card
                      </button>
                      <Link 
                        href={`/clientes/${client.id}`}
                        className="px-3 py-1.5 bg-blue-50 text-blue-600 rounded-lg text-xs font-medium hover:bg-blue-100"
                      >
                        Ver Perfil
                      </Link>
                      <BtnAcao
                        slug="clients.update"
                        onClick={() => handleOpenModal(client)}
                        className="px-3 py-1.5 bg-slate-50 text-slate-600 rounded-lg text-xs font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Editar
                      </BtnAcao>
                      <BtnAcao
                        slug="clients.delete"
                        onClick={(e) => handleDelete(e, client.id)}
                        className="px-3 py-1.5 bg-rose-50 text-rose-600 rounded-lg text-xs font-medium hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Excluir
                      </BtnAcao>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          {filteredClients.length === 0 && !isLoading && (
            <div className="p-12 text-center">
              <h3 className="text-lg font-semibold text-slate-900">Nenhum cliente encontrado</h3>
            </div>
          )}
          
          {/* Pagination */}
          {!isLoading && totalCount > 0 && (
            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between">
              <div className="text-sm text-slate-500">
                Mostrando <span className="font-medium">{(page - 1) * pageSize + 1}</span> a <span className="font-medium">{Math.min(page * pageSize, totalCount)}</span> de <span className="font-medium">{totalCount}</span> resultados
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 border border-slate-200 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Anterior
                </button>
                <button 
                  onClick={() => setPage(p => p + 1)}
                  disabled={page * pageSize >= totalCount}
                  className="px-3 py-1 border border-slate-200 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Próxima
                </button>
              </div>
            </div>
          )}
        </div>
        
        <ClientSlideOver 
          client={selectedClient} 
          isOpen={!!selectedClient} 
          onClose={() => setSelectedClient(null)}
          onEdit={(client) => { setSelectedClient(null); handleOpenModal(client as any) }}
          onDelete={(client) => { setSelectedClient(null); handleDelete({ preventDefault() {}, stopPropagation() {} } as any, client.id) }}
          onGuardianLinked={(clientId, guardians) => {
            setSelectedClient(previous => previous && previous.id === clientId
              ? { ...previous, legalRepresentative: '', guardians }
              : previous)
            void fetchClients()
          }}
        />
        
        <Modal 
          isOpen={isModalOpen} 
          onClose={() => {
            setIsModalOpen(false)
            setConflictWarning(null)
            setPendingSubmitData(null)
          }} 
          title={editingClient ? 'Editar Cliente' : 'Novo Cliente'}
          className="max-w-3xl"
        >
          {conflictWarning ? (
            <div className="space-y-6">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
                <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={20} />
                <div>
                  <h4 className="font-semibold text-amber-800">Possível Conflito de Interesses</h4>
                  <p className="text-sm text-amber-700 mt-1">{conflictWarning}</p>
                </div>
              </div>
              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex justify-end gap-2 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:gap-3 sm:px-6 sm:py-4">
                <button 
                  type="button"
                  onClick={() => {
                    setConflictWarning(null)
                    setPendingSubmitData(null)
                  }}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50"
                >
                  Revisar Dados
                </button>
                <BtnAcao
                  slug={editingClient ? 'clients.update' : 'clients.create'}
                  type="button"
                  onClick={() => executeSubmit(pendingSubmitData)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-bold text-white shadow-[0_10px_24px_-10px_rgba(245,158,11,.6)] transition-all hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Check size={16} strokeWidth={3} />
                  Ignorar e Salvar
                </BtnAcao>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-8">
              {/* Dados Principais */}
              <div>
              <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <User size={16} />
                </span>
                <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Dados Principais e Contato</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Tipo de Cliente</label>
                  <select 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.type}
                    onChange={e => setFormData({ ...formData, type: e.target.value, document: '' })}
                  >
                    <option>Pessoa Física</option>
                    <option>Pessoa Jurídica</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Nome Completo / Razão Social</label>
                  <input 
                    required
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.name || ''}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    {formData.type === 'Pessoa Física' ? 'CPF' : 'CNPJ'}
                  </label>
                  <input 
                    required
                    type="text" 
                    className={cn(
                      "w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400",
                      errors.document ? "border-rose-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10" : "border-[#e3e8f2] focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    )}
                    value={formData.document || ''}
                    onChange={e => handleDocumentChange(e.target.value)}
                    placeholder={formData.type === 'Pessoa Física' ? '000.000.000-00' : '00.000.000/0000-00'}
                  />
                  {errors.document && <p className="text-xs text-rose-500 mt-1">{errors.document}</p>}
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">E-mail</label>
                  <input 
                    type="email" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.email || ''}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Celular / WhatsApp</label>
                  <input 
                    required
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.phone || ''}
                    onChange={e => setFormData({ ...formData, phone: formatPhone(e.target.value) })}
                    placeholder="(00) 00000-0000"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Tags (separadas por vírgula)</label>
                  <input 
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.tags?.join(', ') || ''}
                    onChange={e => setFormData({ ...formData, tags: e.target.value.split(',').map(t => t.trim()).filter(Boolean) })}
                    placeholder="ex: vip, urgente, inss"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Último Contato</label>
                  <input 
                    type="date" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.last_contact_at || ''}
                    onChange={e => setFormData({ ...formData, last_contact_at: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Próximo Follow-up</label>
                  <input 
                    type="date" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.next_follow_up_at || ''}
                    onChange={e => setFormData({ ...formData, next_follow_up_at: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Endereço */}
            <div>
              <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <MapPin size={16} />
                </span>
                <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Endereço</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 flex items-center gap-2">
                    CEP
                    {isSearchingCEP && <Loader2 size={14} className="animate-spin text-blue-600" />}
                  </label>
                  <input 
                    type="text" 
                    className={cn(
                      "w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400",
                      errors.cep ? "border-rose-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10" : "border-[#e3e8f2] focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    )}
                    value={formData.cep || ''}
                    onChange={e => handleCEPChange(e.target.value)}
                    placeholder="00000-000"
                    maxLength={9}
                  />
                  {errors.cep && <p className="text-xs text-rose-500 mt-1">{errors.cep}</p>}
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Endereço</label>
                  <input 
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.address || ''}
                    onChange={e => setFormData({ ...formData, address: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Número</label>
                  <input 
                    id="addressNumber"
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.addressNumber || ''}
                    onChange={e => setFormData({ ...formData, addressNumber: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Complemento</label>
                  <input 
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.addressComplement || ''}
                    onChange={e => setFormData({ ...formData, addressComplement: e.target.value })}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Bairro</label>
                  <input 
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.neighborhood || ''}
                    onChange={e => setFormData({ ...formData, neighborhood: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-3">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Cidade</label>
                  <input 
                    required
                    type="text" 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.city || ''}
                    onChange={e => setFormData({ ...formData, city: e.target.value })}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">UF</label>
                  <input 
                    type="text" 
                    maxLength={2}
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 uppercase"
                    value={formData.uf || ''}
                    onChange={e => setFormData({ ...formData, uf: e.target.value.toUpperCase() })}
                  />
                </div>
              </div>
            </div>

            {/* Informações Adicionais */}
            {formData.type === 'Pessoa Física' && (
              <div>
                <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                    <Users size={16} />
                  </span>
                  <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Informações Adicionais</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Estado Civil</label>
                    <select 
                      className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      value={formData.civilStatus}
                      onChange={e => setFormData({ ...formData, civilStatus: e.target.value })}
                    >
                      <option>Solteiro(a)</option>
                      <option>Casado(a)</option>
                      <option>Divorciado(a)</option>
                      <option>Viúvo(a)</option>
                      <option>União Estável</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Profissão</label>
                    <input 
                      type="text" 
                      className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      value={formData.profession || ''}
                      onChange={e => setFormData({ ...formData, profession: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Data de Nascimento</label>
                    <input 
                      type="date" 
                      className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      value={formData.birthDate || ''}
                      onChange={e => setFormData({ ...formData, birthDate: e.target.value })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Senha Meu INSS</label>
                    <input 
                      type="text" 
                      className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      value={formData.inssPassword || ''}
                      onChange={e => setFormData({ ...formData, inssPassword: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">PIS / NIS / NIT</label>
                    <input 
                      type="text" 
                      className={cn(
                        "w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400",
                        errors.pis ? "border-rose-400 focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10" : "border-[#e3e8f2] focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                      )}
                      value={formData.pisNisNit || ''}
                      onChange={e => handlePISChange(e.target.value)}
                      placeholder="000.00000.00-0"
                    />
                    {errors.pis && <p className="text-xs text-rose-500 mt-1">{errors.pis}</p>}
                  </div>
                  <div className="flex items-center gap-4 pt-6">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input 
                        type="checkbox" 
                        className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500"
                        checked={formData.isMinor}
                        onChange={e => setFormData({ ...formData, isMinor: e.target.checked })}
                      />
                      <span className="text-sm font-medium text-slate-700">Menor de Idade</span>
                    </label>
                  </div>
                </div>

                {formData.isMinor && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    className="mt-4 p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-4"
                  >
                    <div className="flex items-start gap-2">
                      <Link2 size={18} className="text-blue-600 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-slate-900">Responsável legal</p>
                        <p className="text-xs text-slate-500">
                          O responsável é outro cliente cadastrado. Seus dados não são copiados para o menor.
                        </p>
                      </div>
                    </div>

                    {formData.legalRepresentative && guardianLinks.length === 0 && (
                      <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
                        Representante legado: <strong>{formData.legalRepresentative}</strong>. Selecione esse cliente abaixo
                        para converter o texto em vínculo.
                      </div>
                    )}

                    {guardianLinks.length === 0 && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                        <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                        <span>Nenhum responsável vinculado. O cadastro pode ser salvo, mas recomendamos vincular ao menos um responsável legal.</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Responsável</label>
                        <GuardianPicker
                          excludeId={editingClient?.id}
                          excludeIds={guardianLinks.map(link => link.related_client_id)}
                          initialQuery={guardianLinks.length === 0 ? (formData.legalRepresentative || '') : ''}
                          onSelect={candidate => {
                            setGuardianPick(candidate)
                            setGuardianError('')
                          }}
                        />
                        {guardianPick && (
                          <p className="mt-1 text-xs text-emerald-700 font-semibold">
                            Selecionado: {guardianPick.name}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Parentesco / qualidade</label>
                        <select
                          value={guardianRelationship}
                          onChange={event => {
                            const key = event.target.value
                            setGuardianRelationship(key)
                            setGuardianLabel(getGuardianRelationshipOption(key).text)
                          }}
                          className="w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                        >
                          {GUARDIAN_RELATIONSHIP_OPTIONS.map(option => (
                            <option key={option.key} value={option.key}>{option.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Texto no documento</label>
                        <input
                          value={guardianLabel}
                          onChange={event => setGuardianLabel(event.target.value)}
                          className="w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                          placeholder="Ex.: mãe, genitora, tutor"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Tipo de guarda (opcional)</label>
                        <select
                          value={guardianshipType}
                          onChange={event => setGuardianshipType(event.target.value)}
                          className="w-full rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                        >
                          {GUARDIANSHIP_OPTIONS.map(option => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                        <input
                          type="checkbox"
                          className="w-4 h-4 text-blue-600 border-slate-300 rounded"
                          checked={guardianPrimary}
                          onChange={event => setGuardianPrimary(event.target.checked)}
                        />
                        Usar como responsável principal na cláusula
                      </label>
                      <button
                        type="button"
                        disabled={!guardianPick}
                        onClick={() => {
                          if (!guardianPick) return
                          const duplicate = guardianLinks.some(
                            link => Number(link.related_client_id) === Number(guardianPick.id)
                          )
                          if (duplicate) {
                            setGuardianError('Este vínculo já foi adicionado.')
                            return
                          }
                          const option = getGuardianRelationshipOption(guardianRelationship)
                          setGuardianLinks(previous => {
                            const base = guardianPrimary
                              ? previous.map(link => ({ ...link, is_primary: false }))
                              : previous
                            return [...base, {
                              related_client_id: guardianPick.id,
                              guardian_name: guardianPick.name,
                              guardian_document: guardianPick.document,
                              relationship_type: option.type,
                              relationship_label: guardianLabel.trim() || option.text,
                              guardianship_type: guardianshipType || null,
                              is_primary: guardianPrimary || base.length === 0,
                            }]
                          })
                          setGuardianPick(null)
                          setGuardianshipType('')
                          setGuardianPrimary(false)
                          setGuardianError('')
                        }}
                        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-xs font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus size={15} /> Adicionar vínculo
                      </button>
                    </div>
                    {guardianError && <p className="text-xs text-rose-600">{guardianError}</p>}

                    {guardianLinks.length > 0 && (
                      <div className="space-y-2">
                        {guardianLinks.map((link, index) => (
                          <div
                            key={`${link.related_client_id}-${link.relationship_type}-${index}`}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-white"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 break-words">
                                {link.guardian_name || `Cliente #${link.related_client_id}`}
                                {link.is_primary && (
                                  <span className="ml-2 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                                    Principal
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-slate-500">
                                {link.relationship_label}
                                {link.guardianship_type ? ` · ${link.guardianship_type}` : ''}
                                {link.guardian_document ? ` · ${link.guardian_document}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {!link.is_primary && (
                                <button
                                  type="button"
                                  onClick={() => setGuardianLinks(previous => previous.map((item, i) => ({
                                    ...item,
                                    is_primary: i === index,
                                  })))}
                                  className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                                >
                                  Tornar principal
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setGuardianLinks(previous => previous.filter((_, i) => i !== index))}
                                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg p-2 text-rose-500 hover:bg-rose-50"
                                title="Remover vínculo"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </div>
            )}

            {/* Status e Documentação */}
            <div>
              <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <CheckCircle2 size={16} />
                </span>
                <h3 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-600">Status e Documentação</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-4 bg-blue-50/50 rounded-xl border border-blue-100">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500"
                    checked={formData.contractSigned}
                    onChange={e => setFormData({ ...formData, contractSigned: e.target.checked })}
                  />
                  <span className="text-sm font-medium text-slate-700">Contrato Assinado</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500"
                    checked={formData.proxySigned}
                    onChange={e => setFormData({ ...formData, proxySigned: e.target.checked })}
                  />
                  <span className="text-sm font-medium text-slate-700">Procuração Assinada</span>
                </label>
                <div>
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Status</label>
                  <select 
                    className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                    value={formData.status}
                    onChange={e => setFormData({ ...formData, status: e.target.value })}
                  >
                    <option>Ativo</option>
                    <option>Inativo</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button 
                type="button"
                onClick={() => {
                  setIsModalOpen(false)
                  setConflictWarning(null)
                  setPendingSubmitData(null)
                }}
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug={editingClient ? 'clients.update' : 'clients.create'}
                type="submit"
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                {editingClient ? 'Salvar' : 'Criar Cliente'}
              </BtnAcao>
            </div>
          </form>
          )}
        </Modal>

        <BirthdayCardGenerator 
          isOpen={!!selectedBirthdayClient}
          onClose={() => setSelectedBirthdayClient(null)}
          clientName={selectedBirthdayClient?.name || ''}
          clientId={selectedBirthdayClient ? `client_${selectedBirthdayClient.id}` : ''}
          onGenerated={() => {
            // O log é gravado pelo BirthdayCardGenerator (uma única vez).
            setSelectedBirthdayClient(null)
          }}
        />
      </div>
    </DashboardLayout>
  )
}

