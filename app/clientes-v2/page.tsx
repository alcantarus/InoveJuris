'use client'

import React, { useState, useEffect } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { SlideOver } from '@/app/components/SlideOver'
import { 
  Search, 
  Plus, 
  Mail, 
  Phone, 
  Loader2, 
  AlertTriangle,
  Edit2,
  Trash2,
  Users,
  UserCheck,
  UserX,
  type LucideIcon
} from 'lucide-react'
import { motion } from 'motion/react'
import { validateCPF, validateCNPJ, validatePIS, formatCPF, formatCNPJ, formatCEP, formatPhone, removeAccents, normalizeSearchText, cn } from '@/lib/utils'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { getAppEnv } from '@/lib/env'
import { BtnAcao } from '@/components/BtnAcao'

// ... (Interface Client and other logic remains the same as in /app/clientes/page.tsx)
// I will copy the interface and necessary logic here to make it functional.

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
}

/** KPI SYNAPSE: acento azul → ciano, label uppercase pequena e número em destaque. */
function KpiCard({ label, value, icon: Icon }: { label: string; value: number; icon: LucideIcon }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] transition-shadow hover:shadow-[0_14px_34px_rgba(20,35,70,.10)] sm:p-5">
      <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
      <div className="flex items-center gap-3 sm:gap-4">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] sm:h-11 sm:w-11">
          <Icon size={20} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{label}</p>
          <p className="text-2xl font-extrabold leading-tight tracking-tight text-slate-900">{value}</p>
        </div>
      </div>
    </div>
  )
}

const initials = (name: string) =>
  name.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()

export default function ClientesPageV2() {
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [clients, setClients] = useState<Client[]>([])
  const [isSlideOverOpen, setIsSlideOverOpen] = useState(false)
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
    legalRepresentative: ''
  })
  const [errors, setErrors] = useState<{ document?: string; pis?: string; cep?: string }>({})
  const [isLoading, setIsLoading] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)

  // ... (Fetch logic, handleOpenSlideOver, handleSubmit, etc. same as original)
  // I will implement the core functionality here to make it work.

  useEffect(() => {
    const fetchClients = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        return
      }
      setIsLoading(true)
      try {
        const { data, error } = await supabase.from('clients').select('*').order('name')
        if (error) throw error
        setClients(data || [])
      } catch (error: any) {
        console.error('Error fetching clients:', error.message)
      } finally {
        setIsLoading(false)
        setMounted(true)
      }
    }
    fetchClients()
  }, [])

  if (!mounted) return null

  const handleOpenSlideOver = (client?: Client) => {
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
        legalRepresentative: client.legalRepresentative || ''
      })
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
        legalRepresentative: ''
      })
    }
    setIsSlideOverOpen(true)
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
      updated_by: user?.id || null
    }

    if (editingClient) {
      const { error } = await supabase
        .from('clients')
        .update(clientData)
        .eq('id', editingClient.id)
      
      if (error) {
        console.error('Error updating client:', error)
        alert(`Erro ao atualizar cliente: ${error.message || error.details || JSON.stringify(error)}`)
      } else {
        setClients(prev => prev.map(c => c.id === editingClient.id ? { ...c, ...clientData } : c).sort((a, b) => a.name.localeCompare(b.name)))
        setIsSlideOverOpen(false)
      }
    } else {
      const { data, error } = await supabase
        .from('clients')
        .insert([{ ...clientData, created_by: user?.id || null }])
        .select()
      
      if (error) {
        console.error('Error creating client:', error)
        alert(`Erro ao criar cliente: ${error.message || error.details || JSON.stringify(error)}`)
      } else {
        if (data) {
          setClients(prev => [...prev, data[0]].sort((a, b) => a.name.localeCompare(b.name)))
        }
        setIsSlideOverOpen(false)
      }
    }
  }

  const handleDelete = async (id: number) => {
    if (!confirm('Tem certeza que deseja excluir este cliente?')) return
    
    const { error } = await supabase.from('clients').delete().eq('id', id)
    if (error) {
      console.error('Error deleting client:', error)
      alert('Erro ao excluir cliente.')
    } else {
      setClients(prev => prev.filter(c => c.id !== id))
    }
  }

  const normalizedSearch = normalizeSearchText(searchTerm)
  const filteredClients = clients.filter(c => {
    if (!normalizedSearch) return true
    return [c.name, c.document].some(v => normalizeSearchText(v).includes(normalizedSearch))
  })

  // Pagination
  const itemsPerPage = 10
  const totalPages = Math.ceil(filteredClients.length / itemsPerPage)
  const paginatedClients = filteredClients.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <ModuleHeader 
          icon={Users}
          title="Clientes (V2 - Novo Layout)" 
          description="Gerencie sua base de clientes com uma interface otimizada."
        />
        
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <KpiCard label="Total de clientes" value={clients.length} icon={Users} />
          <KpiCard label="Ativos" value={clients.filter(c => c.status === 'Ativo').length} icon={UserCheck} />
          <KpiCard label="Inativos" value={clients.filter(c => c.status !== 'Ativo').length} icon={UserX} />
        </div>

        <div className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1 sm:max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                placeholder="Buscar por nome ou documento..."
                className="w-full rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value)
                  setCurrentPage(1)
                }}
              />
            </div>
            <button 
              onClick={() => handleOpenSlideOver()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110 sm:ml-auto"
            >
              <Plus size={18} />
              Novo Cliente
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Visão</span>
            <span className="syn-pill border border-slate-200 bg-slate-100 text-slate-500">{filteredClients.length} clientes</span>
            <span className="syn-pill border border-blue-200 bg-[#edf5ff] text-blue-700">{paginatedClients.length} nesta página</span>
            <span className="ml-auto text-xs font-semibold text-slate-500">
              Página {currentPage} de {Math.max(totalPages, 1)}
            </span>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="syn-scroll overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead className="border-b border-[#dfe8f3] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb]">
                <tr>
                  <th className="px-6 py-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Cliente</th>
                  <th className="px-6 py-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Documento</th>
                  <th className="px-6 py-4 text-right text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eef5]">
                {paginatedClients.map(client => (
                  <tr key={client.id} className="transition-colors hover:bg-[#f6faff]">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-[11px] font-extrabold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                          {initials(client.name)}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-800">{client.name}</p>
                          <p className="truncate text-xs text-slate-400">{client.type || 'Cliente'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-mono text-xs text-slate-600">{client.document || '—'}</span>
                      <span className={cn(
                        "syn-pill ml-2 border",
                        client.status === 'Ativo' ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-500"
                      )}>
                        <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", client.status === 'Ativo' ? "bg-emerald-500" : "bg-slate-400")} />
                        {client.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <BtnAcao slug="clients.update" type="button" onClick={() => handleOpenSlideOver(client)} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-[#edf5ff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40" title="Editar"><Edit2 size={18}/></BtnAcao>
                      <BtnAcao slug="clients.delete" type="button" onClick={() => handleDelete(client.id)} className="rounded-lg p-2 text-rose-500 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40" title="Excluir"><Trash2 size={18}/></BtnAcao>
                    </td>
                  </tr>
                ))}
                {paginatedClients.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-6 py-12 text-center text-sm text-slate-500">
                      Nenhum cliente encontrado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="flex flex-wrap justify-center gap-2 border-t border-[#e8eef5] px-6 py-4">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                <button
                  key={page}
                  onClick={() => setCurrentPage(page)}
                  className={cn(
                    "min-w-8 rounded-lg px-3 py-1.5 text-xs font-bold transition-all",
                    currentPage === page
                      ? "bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]"
                      : "border border-[#e3e8f2] bg-white text-slate-600 hover:bg-[#f6faff] hover:text-blue-700"
                  )}
                >
                  {page}
                </button>
              ))}
            </div>
          )}
        </div>
        
        <SlideOver 
          isOpen={isSlideOverOpen} 
          onClose={() => setIsSlideOverOpen(false)} 
          title={editingClient ? 'Editar Cliente' : 'Novo Cliente'}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Nome</label>
                <input required className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">E-mail</label>
                <input type="email" className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Telefone</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Tipo</label>
                <select className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.type} onChange={e => setFormData({...formData, type: e.target.value})}>
                  <option>Pessoa Física</option>
                  <option>Pessoa Jurídica</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Documento</label>
                <input className={cn("w-full rounded-xl border px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20", errors.document ? "border-rose-500" : "border-[#e3e8f2]")} value={formData.document || ''} onChange={e => setFormData({...formData, document: e.target.value})} />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Endereço</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Número</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.addressNumber} onChange={e => setFormData({...formData, addressNumber: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Complemento</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.addressComplement} onChange={e => setFormData({...formData, addressComplement: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Bairro</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.neighborhood} onChange={e => setFormData({...formData, neighborhood: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Cidade</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.city} onChange={e => setFormData({...formData, city: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">UF</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.uf} onChange={e => setFormData({...formData, uf: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">CEP</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.cep} onChange={e => setFormData({...formData, cep: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Status</label>
                <select className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.status} onChange={e => setFormData({...formData, status: e.target.value})}>
                  <option>Ativo</option>
                  <option>Inativo</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Estado Civil</label>
                <select className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.civilStatus} onChange={e => setFormData({...formData, civilStatus: e.target.value})}>
                  <option>Solteiro(a)</option>
                  <option>Casado(a)</option>
                  <option>União Estável</option>
                  <option>Divorciado(a)</option>
                  <option>Viúvo(a)</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Profissão</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.profession} onChange={e => setFormData({...formData, profession: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Data de Nascimento</label>
                <input type="date" className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.birthDate || ''} onChange={e => setFormData({...formData, birthDate: e.target.value})} />
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">PIS/NIS/NIT</label>
                <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.pisNisNit || ''} onChange={e => setFormData({...formData, pisNisNit: e.target.value})} />
              </div>
              <div className="md:col-span-2 flex items-center gap-4">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input type="checkbox" checked={formData.contractSigned} onChange={e => setFormData({...formData, contractSigned: e.target.checked})} />
                  Contrato Assinado
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input type="checkbox" checked={formData.proxySigned} onChange={e => setFormData({...formData, proxySigned: e.target.checked})} />
                  Procuração Assinada
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <input type="checkbox" checked={formData.isMinor} onChange={e => setFormData({...formData, isMinor: e.target.checked})} />
                  Menor de Idade
                </label>
              </div>
              {formData.isMinor && (
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Representante Legal</label>
                  <input className="w-full rounded-xl border border-[#e3e8f2] px-4 py-2 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20" value={formData.legalRepresentative} onChange={e => setFormData({...formData, legalRepresentative: e.target.value})} />
                </div>
              )}
            </div>
            <button type="submit" className="w-full rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 py-2.5 font-bold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110">Salvar</button>
          </form>
        </SlideOver>
      </div>
    </DashboardLayout>
  )
}
