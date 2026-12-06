'use client'

import React, { useState, useEffect } from 'react'
import { 
  Scale, 
  Plus, 
  Search, 
  Filter, 
  MoreVertical, 
  Edit2, 
  Trash2, 
  User as UserIcon,
  Shield,
  CheckCircle2,
  XCircle,
  Palette
} from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import DashboardLayout from '../dashboard-layout'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { toast } from 'sonner'
import { cn, normalizeSearchText } from '@/lib/utils'
import { ModuleHeader } from '@/components/ModuleHeader'
import { getAppEnv } from '@/lib/env'
import { BtnAcao } from '@/components/BtnAcao'

interface Lawyer {
  id: number
  user_id?: string
  name?: string
  oab_number: string
  uf_oab: string
  environment?: string
  specialty: string
  color_code: string
  is_partner: boolean
  created_at: string
  users?: {
    name: string
    email: string
  }
}

interface User {
  id: string
  name: string
  email: string
}

const BRAZILIAN_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]

export default function LawyersPage() {
  const { user: currentUser } = useAuth()
  const [lawyers, setLawyers] = useState<Lawyer[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingLawyer, setEditingLawyer] = useState<Lawyer | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  
  const [formData, setFormData] = useState({
    user_id: undefined as string | undefined,
    name: '',
    is_manual: false,
    oab_number: '',
    uf_oab: '',
    specialty: '',
    color_code: '#4F46E5',
    is_partner: false
  })

  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    fetchData()
  }, [])

  async function fetchData() {
    if (!isSupabaseConfigured) {
      setMounted(true)
      return
    }
    setLoading(true)
    try {
      // Fetch lawyers with user info
      const { data: lawyersData, error: lawyersError } = await supabase
        .from('lawyers')
        .select(`
          *,
          users:user_id (name, email)
        `)
        .order('created_at', { ascending: false })

      if (lawyersError) throw lawyersError
      setLawyers(lawyersData || [])

      // Fetch users who are not yet lawyers (optional, but helpful)
      const { data: usersData, error: usersError } = await supabase
        .from('users')
        .select('id, name, email')
        .order('name')

      if (usersError) throw usersError
      setUsers(usersData || [])
    } catch (error: any) {
      console.error('Error fetching data:', error)
      toast.error('Erro ao carregar dados')
    } finally {
      setLoading(false)
      setMounted(true)
    }
  }

  const handleOpenModal = (lawyer?: Lawyer) => {
    if (lawyer) {
      setEditingLawyer(lawyer)
      // Registros antigos podem chegar com a UF embutida no número (ex.: 84503BA).
      const legacyUf = (lawyer.oab_number || '').match(/([A-Za-z]{2})$/)?.[1]?.toUpperCase() || ''
      setFormData({
        user_id: lawyer.user_id,
        name: lawyer.name || '',
        is_manual: !lawyer.user_id,
        oab_number: (lawyer.oab_number || '').replace(/[A-Za-z]{2}$/, ''),
        uf_oab: lawyer.uf_oab || legacyUf,
        specialty: lawyer.specialty || '',
        color_code: lawyer.color_code || '#4F46E5',
        is_partner: lawyer.is_partner
      })
    } else {
      setEditingLawyer(null)
      setFormData({
        user_id: undefined,
        name: '',
        is_manual: false,
        oab_number: '',
        uf_oab: '',
        specialty: '',
        color_code: '#4F46E5',
        is_partner: false
      })
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.is_manual && !formData.user_id) {
      toast.error('Selecione um usuário ou opte pelo cadastro manual')
      return
    }

    if (formData.is_manual && !formData.name.trim()) {
      toast.error('Digite o nome do advogado')
      return
    }

    const oabNumber = formData.oab_number.replace(/\D/g, '')
    const ufOab = formData.uf_oab.trim().toUpperCase()

    if (!/^\d{1,10}$/.test(oabNumber)) {
      toast.error('Informe um número de OAB válido (somente dígitos).')
      return
    }
    if (!/^[A-Z]{2}$/.test(ufOab)) {
      toast.error('Informe a UF da OAB com 2 letras.')
      return
    }

    const targetEnvironment = editingLawyer?.environment || getAppEnv()

    try {
      const payload: Record<string, any> = {
        user_id: formData.is_manual ? null : formData.user_id,
        name: formData.is_manual ? formData.name : null,
        oab_number: oabNumber,
        uf_oab: ufOab,
        specialty: formData.specialty,
        color_code: formData.color_code,
        is_partner: formData.is_partner,
        updated_at: new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).replace(' ', 'T') + '.000Z'
      }

      if (!editingLawyer) payload.environment = targetEnvironment

      const isOabInUse = lawyers.some(l =>
        l.id !== editingLawyer?.id &&
        String(l.oab_number).replace(/\D/g, '') === oabNumber &&
        String(l.uf_oab || '').toUpperCase() === ufOab &&
        (l.environment || 'production') === targetEnvironment
      )
      if (isOabInUse) {
        toast.error('Esta combinação de número de OAB e UF já está cadastrada neste ambiente.')
        return
      }

      if (editingLawyer) {
        const { error } = await supabase
          .from('lawyers')
          .update(payload)
          .eq('id', editingLawyer.id)

        if (error) throw error
        toast.success('Advogado atualizado com sucesso')
      } else {
        if (!formData.is_manual) {
          const isAlreadyLawyer = lawyers.some(l => l.user_id === formData.user_id)
          if (isAlreadyLawyer) {
            toast.error('Este usuário já está cadastrado como advogado')
            return
          }
        }

        const { error } = await supabase
          .from('lawyers')
          .insert([payload])

        if (error) throw error
        toast.success('Advogado cadastrado com sucesso')
      }

      setIsModalOpen(false)
      fetchData()
    } catch (error: any) {
      console.error('Error saving lawyer:', error)
      if (/oab_number.*(?:key|unique)|lawyers_oab.*key/i.test(error?.message || '')) {
        toast.error('Esta combinação de número de OAB e UF já está cadastrada neste ambiente.')
      } else {
        toast.error(error.message || 'Erro ao salvar advogado')
      }
    }
  }

  const handleDelete = async (id: number) => {
    if (!confirm('Tem certeza que deseja excluir este advogado?')) return

    try {
      const { error } = await supabase
        .from('lawyers')
        .delete()
        .eq('id', id)

      if (error) throw error
      toast.success('Advogado excluído com sucesso')
      fetchData()
    } catch (error: any) {
      console.error('Error deleting lawyer:', error)
      toast.error('Erro ao excluir advogado')
    }
  }

  const normalizedSearch = normalizeSearchText(searchTerm)
  const filteredLawyers = lawyers.filter(l => {
    if (!normalizedSearch) return true
    return [l.users?.name, l.name, l.oab_number, l.uf_oab, `${l.oab_number}/${l.uf_oab}`, l.specialty]
      .some(v => normalizeSearchText(v).includes(normalizedSearch))
  })

  if (!mounted) return null

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader 
              title="Gestão de Advogados" 
              description="Gerencie o corpo jurídico e os filtros de OAB usados na captura do DJEN"
              icon={Scale}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <button 
              onClick={() => handleOpenModal()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Novo Advogado
            </button>
          </div>
        </div>

        {/* Toolbar SYNAPSE: busca e filtros */}
        <div className="flex flex-col gap-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] md:flex-row md:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              type="text" 
              placeholder="Buscar por nome, OAB/UF ou especialidade..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-500">
              {filteredLawyers.length} {filteredLawyers.length === 1 ? 'advogado' : 'advogados'}
            </span>
            <button className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700">
              <Filter size={18} />
              Filtros
            </button>
          </div>
        </div>

        {/* Lawyers Grid/List */}
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : filteredLawyers.length > 0 ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredLawyers.map((lawyer) => (
              <motion.div 
                layout
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                key={lawyer.id}
                className="group relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] transition-all hover:border-blue-200 hover:bg-[#f6faff] hover:shadow-[0_14px_34px_rgba(20,35,70,.10)]"
              >
                <div className="h-[3px] w-full" style={{ backgroundColor: lawyer.color_code }} />
                <div className="p-5">
                  <div className="mb-4 flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                        <UserIcon size={20} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate font-bold leading-tight text-slate-800">{lawyer.users?.name || lawyer.name}</h3>
                        <p className="truncate text-xs text-slate-500">{lawyer.users?.email || 'Sem usuário vinculado'}</p>
                      </div>
                    </div>
                    <div className="relative group/menu shrink-0">
                      <button className="rounded-lg p-2 text-slate-400 transition-all hover:bg-white hover:text-blue-700">
                        <MoreVertical size={18} />
                      </button>
                      <div className="absolute right-0 top-full z-10 mt-1 hidden w-40 rounded-xl border border-[#e3e8f2] bg-white py-1 shadow-xl group-hover/menu:block">
                        <button 
                          onClick={() => handleOpenModal(lawyer)}
                          className="flex w-full items-center gap-2 px-4 py-2 text-sm text-slate-600 hover:bg-[#f6faff] hover:text-blue-700"
                        >
                          <Edit2 size={14} /> Editar
                        </button>
                        <BtnAcao
                          slug="lawyers.delete"
                          type="button"
                          onClick={() => handleDelete(lawyer.id)}
                          className="flex w-full items-center gap-2 px-4 py-2 text-sm text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 size={14} /> Excluir
                        </BtnAcao>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">
                      <Shield size={11} />
                      {lawyer.oab_number ? `OAB ${lawyer.oab_number}/${lawyer.uf_oab || '--'}` : 'OAB não informada'}
                    </span>
                    <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-600">
                      <Scale size={11} />
                      {lawyer.specialty || 'Geral'}
                    </span>
                    <span className={cn(
                      "syn-pill border",
                      lawyer.is_partner
                        ? "border-amber-200 bg-amber-50 text-amber-700"
                        : "border-cyan-200 bg-cyan-50 text-cyan-700"
                    )}>
                      <span
                        aria-hidden="true"
                        className={cn("h-1.5 w-1.5 rounded-full", lawyer.is_partner ? "bg-amber-500" : "bg-cyan-500")}
                      />
                      {lawyer.is_partner ? 'Sócio' : 'Associado'}
                    </span>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[#eef2f9] pt-3">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      <Shield size={12} className="text-emerald-500" />
                      Acesso Ativo
                    </span>
                    <span
                      className="h-4 w-4 rounded-full border border-white shadow ring-1 ring-[#e3e8f2]"
                      style={{ backgroundColor: lawyer.color_code }}
                      title="Cor de identificação"
                    />
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-12 text-center shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
              <Scale size={30} />
            </div>
            <h3 className="text-lg font-bold text-slate-800">Nenhum advogado encontrado</h3>
            <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
              Comece cadastrando os profissionais do seu escritório para gerenciar seus processos.
            </p>
            <button 
              onClick={() => handleOpenModal()}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600"
            >
              <Plus size={18} />
              Cadastrar Primeiro Advogado
            </button>
          </div>
        )}

        {/* Modal */}
        <AnimatePresence>
          {isModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsModalOpen(false)}
                className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-100"
              >
                <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                  <h2 className="text-xl font-bold text-slate-800">
                    {editingLawyer ? 'Editar Advogado' : 'Novo Advogado'}
                  </h2>
                  <button onClick={() => setIsModalOpen(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-lg">
                    <XCircle size={20} />
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-4">
                  {!editingLawyer && (
                    <div className="flex items-center gap-4 mb-2">
                      <button
                        type="button"
                        onClick={() => setFormData({...formData, is_manual: false})}
                        className={cn(
                          "flex-1 py-2 text-xs font-bold rounded-lg border transition-all",
                          !formData.is_manual 
                            ? "bg-blue-50 border-blue-200 text-blue-700" 
                            : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                        )}
                      >
                        Vincular Usuário
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({...formData, is_manual: true})}
                        className={cn(
                          "flex-1 py-2 text-xs font-bold rounded-lg border transition-all",
                          formData.is_manual 
                            ? "bg-blue-50 border-blue-200 text-blue-700" 
                            : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"
                        )}
                      >
                        Cadastro Manual
                      </button>
                    </div>
                  )}

                  {!editingLawyer && !formData.is_manual && (
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Usuário Vinculado</label>
                      <select 
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 transition-all"
                        value={formData.user_id || ''}
                        onChange={(e) => setFormData({...formData, user_id: e.target.value || undefined})}
                        required
                      >
                        <option value="">Selecione um usuário...</option>
                        {users.map(u => (
                          <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                        ))}
                      </select>
                      <p className="mt-1 text-[10px] text-slate-500 italic">
                        O advogado deve ter um usuário cadastrado para acessar o sistema.
                      </p>
                    </div>
                  )}

                  {formData.is_manual && (
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Nome do Advogado</label>
                      <input 
                        type="text" 
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 transition-all"
                        placeholder="Digite o nome completo..."
                        value={formData.name}
                        onChange={(e) => setFormData({...formData, name: e.target.value})}
                        required
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">UF da OAB</label>
                      <select
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 transition-all"
                        value={formData.uf_oab}
                        onChange={(e) => setFormData({...formData, uf_oab: e.target.value})}
                        required
                      >
                        <option value="">UF</option>
                        {BRAZILIAN_STATES.map(uf => <option key={uf} value={uf}>{uf}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Número da OAB</label>
                      <input 
                        type="text" 
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={10}
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 transition-all"
                        placeholder="Ex.: 84503"
                        value={formData.oab_number}
                        onChange={(e) => setFormData({...formData, oab_number: e.target.value.replace(/\D/g, '')})}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Especialidade</label>
                      <input 
                        type="text" 
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 transition-all"
                        placeholder="Ex: Cível, Penal..."
                        value={formData.specialty}
                        onChange={(e) => setFormData({...formData, specialty: e.target.value})}
                      />
                    </div>
                  </div>
                  <p className="-mt-2 text-[11px] text-slate-500">
                    UF e número são usados para capturar somente as publicações deste advogado no DJEN.
                  </p>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1 flex items-center gap-2">
                      <Palette size={14} /> Cor de Identificação
                    </label>
                    <div className="flex items-center gap-3">
                      <input 
                        type="color" 
                        className="w-12 h-10 p-0.5 bg-white border border-slate-200 rounded-lg cursor-pointer"
                        value={formData.color_code}
                        onChange={(e) => setFormData({...formData, color_code: e.target.value})}
                      />
                      <input 
                        type="text" 
                        className="flex-1 px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 transition-all font-mono text-sm"
                        value={formData.color_code}
                        onChange={(e) => setFormData({...formData, color_code: e.target.value})}
                      />
                    </div>
                  </div>

                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input 
                        type="checkbox" 
                        className="w-5 h-5 text-blue-600 rounded-lg border-slate-300 focus:ring-blue-500"
                        checked={formData.is_partner}
                        onChange={(e) => setFormData({...formData, is_partner: e.target.checked})}
                      />
                      <div>
                        <span className="block text-sm font-bold text-slate-800">Sócio do Escritório</span>
                        <span className="text-xs text-slate-500">Define privilégios em relatórios financeiros</span>
                      </div>
                    </label>
                  </div>

                  <div className="pt-4 flex gap-3">
                    <button 
                      type="button"
                      onClick={() => setIsModalOpen(false)}
                      className="flex-1 px-4 py-2 text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 transition-all font-medium"
                    >
                      Cancelar
                    </button>
                    <button 
                      type="submit"
                      className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-all font-medium shadow-sm"
                    >
                      {editingLawyer ? 'Salvar Alterações' : 'Cadastrar Advogado'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </DashboardLayout>
  )
}
