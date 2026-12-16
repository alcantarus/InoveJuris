'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Edit2,
  Palette,
  Pencil,
  Plus,
  Scale,
  Search,
  Shield,
  Settings2,
  Trash2,
  User as UserIcon,
  UserPlus,
  Check,
  X,
  type LucideIcon,
} from 'lucide-react'
import { motion } from 'motion/react'
import DashboardLayout from '../dashboard-layout'
import { supabase, getSupabase, isSupabaseConfigured } from '@/lib/supabase'
import { getSessionOrganizationId } from '@/lib/session-token'
import { buildLawyerPayload } from '@/lib/lawyers'
import { useAuth } from '@/lib/auth'
import { toast } from 'sonner'
import { cn, formatDate, normalizeSearchText } from '@/lib/utils'
import { ModuleHeader } from '@/components/ModuleHeader'
import { Modal } from '@/components/Modal'
import { getAppEnv } from '@/lib/env'
import { BtnAcao } from '@/components/BtnAcao'
import {
  BTN_CHIP,
  BTN_CHIP_ACTIVE,
  BTN_CHIP_COUNT,
  BTN_CHIP_COUNT_ACTIVE,
  BTN_DANGER,
  BTN_DANGER_SOFT,
  BTN_ICON,
  BTN_ICON_DANGER,
  BTN_OUTLINE,
  BTN_PRIMARY,
  BTN_PRIMARY_FOOTER,
  BTN_SECONDARY,
  BTN_SECONDARY_SM,
} from '@/lib/button-styles'

interface Lawyer {
  id: number
  user_id?: string
  name?: string
  oab_number: string
  uf_oab: string
  environment?: string
  organization_id?: string | null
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

type LawyerFilter = 'all' | 'partners' | 'associates' | 'pending'

const BRAZILIAN_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]

const LAWYER_FILTERS: { id: LawyerFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'partners', label: 'Sócios' },
  { id: 'associates', label: 'Associados' },
  { id: 'pending', label: 'OAB pendente' },
]

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave, seções em card e rodapé fixo de ações.
const LABEL_CLASS = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const FIELD_CLASS =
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

const lawyerDisplayName = (lawyer: Lawyer) => lawyer.users?.name || lawyer.name || 'Advogado sem nome'

const oabLabel = (lawyer: Lawyer) =>
  lawyer.oab_number ? `OAB ${lawyer.oab_number}/${lawyer.uf_oab || '--'}` : 'OAB não informada'

function LawyerKpi({
  label,
  value,
  hint,
  icon: Icon,
  active,
  onClick,
}: {
  label: string
  value: number
  hint: string
  icon: LucideIcon
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'relative overflow-hidden rounded-2xl border bg-white p-4 text-left shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] transition-all hover:shadow-[0_14px_34px_rgba(20,35,70,.10)] sm:p-5',
        active ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-[#e3e8f2]'
      )}
    >
      <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
      <div className="flex items-center gap-3 sm:gap-4">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] sm:h-11 sm:w-11">
          <Icon size={20} />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{label}</p>
          <p className="text-2xl font-extrabold leading-tight tracking-tight text-slate-900">{value}</p>
          <p className="truncate text-[10px] font-medium text-slate-400">{hint}</p>
        </div>
      </div>
    </button>
  )
}

function DetailField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">{label}</p>
      <div className="mt-1 break-words text-[13px] text-slate-800">{children}</div>
    </div>
  )
}

export default function LawyersPage() {
  const { user: currentUser } = useAuth()
  const [lawyers, setLawyers] = useState<Lawyer[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingLawyer, setEditingLawyer] = useState<Lawyer | null>(null)
  const [selectedLawyer, setSelectedLawyer] = useState<Lawyer | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedFilter, setSelectedFilter] = useState<LawyerFilter>('all')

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

  useEffect(() => {
    if (!isModalOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsModalOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isModalOpen])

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
        // Nome exibido: do usuário vinculado ou do cadastro manual.
        name: lawyer.users?.name || lawyer.name || '',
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

    if (!formData.name.trim()) {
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
      const sessionOrganizationId = getSessionOrganizationId()
      const payload: Record<string, any> = buildLawyerPayload(formData, {
        // Legado sem organização é adotado pela organização da sessão.
        organizationId: editingLawyer && !editingLawyer.organization_id
          ? sessionOrganizationId
          : undefined,
      })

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
        // Nome de advogado vinculado mora em users.name: atualiza lá primeiro,
        // conferindo o retorno — nada de salvar fingindo.
        if (!formData.is_manual && formData.user_id) {
          const { data: updatedUser, error: userError } = await supabase
            .from('users')
            .update({ name: formData.name.trim() })
            .eq('id', formData.user_id)
            .select('id, name')
          if (userError) throw userError
          if (!updatedUser?.length) {
            throw new Error('O nome não foi atualizado: nenhum usuário foi alterado. Verifique sua permissão e tente de novo.')
          }
        }

        // Escopo explícito id + environment + organization, sem depender do
        // filtro automático: registro legado sem organização (null) era
        // filtrado para fora do update, que afetava 0 linhas sem erro e a
        // tela dizia "sucesso" com o nome antigo.
        let query = getSupabase()
          .from('lawyers')
          .update(payload)
          .eq('id', editingLawyer.id)
          .eq('environment', targetEnvironment)
        query = editingLawyer.organization_id
          ? query.eq('organization_id', editingLawyer.organization_id)
          : query.is('organization_id', null)
        const { data: updated, error } = await query.select('id, name, user_id, environment, organization_id')

        if (error) throw error
        if (!updated?.length) {
          throw new Error('Nada foi atualizado: o registro não foi encontrado neste ambiente/organização ou sua permissão não permite alterar. Recarregue a lista e tente de novo.')
        }
        toast.success('Advogado atualizado com sucesso')
      } else {
        if (!formData.is_manual) {
          const isAlreadyLawyer = lawyers.some(l => l.user_id === formData.user_id)
          if (isAlreadyLawyer) {
            toast.error('Este usuário já está cadastrado como advogado')
            return
          }
        }

        if (!formData.is_manual && formData.user_id) {
          const { data: updatedUser, error: userError } = await supabase
            .from('users')
            .update({ name: formData.name.trim() })
            .eq('id', formData.user_id)
            .select('id, name')
          if (userError) throw userError
          if (!updatedUser?.length) {
            throw new Error('O nome não foi atualizado: nenhum usuário foi alterado. Verifique sua permissão e tente de novo.')
          }
        }

        const { data: inserted, error } = await supabase
          .from('lawyers')
          .insert([payload])
          .select('id')

        if (error) throw error
        if (!inserted?.length) {
          throw new Error('O advogado não foi cadastrado: nenhum registro foi criado. Verifique sua permissão e tente de novo.')
        }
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
      const target = lawyers.find(l => l.id === id)
      let query = getSupabase()
        .from('lawyers')
        .delete()
        .eq('id', id)
        .eq('environment', target?.environment || getAppEnv())
      query = target?.organization_id
        ? query.eq('organization_id', target.organization_id)
        : query.is('organization_id', null)
      const { data: deleted, error } = await query.select('id')

      if (error) throw error
      if (!deleted?.length) {
        throw new Error('Nada foi excluído: o registro não foi encontrado neste ambiente/organização ou sua permissão não permite excluir.')
      }
      toast.success('Advogado excluído com sucesso')
      fetchData()
    } catch (error: any) {
      console.error('Error deleting lawyer:', error)
      toast.error(error.message || 'Erro ao excluir advogado')
    }
  }

  const normalizedSearch = normalizeSearchText(searchTerm)
  const filteredLawyers = lawyers.filter(l => {
    if (selectedFilter === 'partners' && !l.is_partner) return false
    if (selectedFilter === 'associates' && l.is_partner) return false
    if (selectedFilter === 'pending' && l.oab_number && l.uf_oab) return false
    if (!normalizedSearch) return true
    return [l.users?.name, l.name, l.oab_number, l.uf_oab, `${l.oab_number}/${l.uf_oab}`, l.specialty]
      .some(v => normalizeSearchText(v).includes(normalizedSearch))
  })

  const partnerCount = lawyers.filter(l => l.is_partner).length
  const associateCount = lawyers.length - partnerCount
  const pendingOabCount = lawyers.filter(l => !l.oab_number || !l.uf_oab).length

  const filterCount = (id: LawyerFilter) => {
    if (id === 'partners') return partnerCount
    if (id === 'associates') return associateCount
    if (id === 'pending') return pendingOabCount
    return lawyers.length
  }

  const hasActiveFilters = selectedFilter !== 'all' || searchTerm.trim().length > 0

  const clearFilters = () => {
    setSelectedFilter('all')
    setSearchTerm('')
  }

  const closeModal = () => setIsModalOpen(false)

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
              className={BTN_PRIMARY}
            >
              <Plus size={18} />
              Novo Advogado
            </button>
          </div>
        </div>

        {/* KPIs no padrão SYNAPSE, clicáveis para filtrar a lista */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <LawyerKpi
            label="Total de Advogados"
            value={lawyers.length}
            hint="cadastrados"
            icon={Scale}
            active={selectedFilter === 'all'}
            onClick={() => setSelectedFilter('all')}
          />
          <LawyerKpi
            label="Sócios"
            value={partnerCount}
            hint="do escritório"
            icon={Shield}
            active={selectedFilter === 'partners'}
            onClick={() => setSelectedFilter(selectedFilter === 'partners' ? 'all' : 'partners')}
          />
          <LawyerKpi
            label="Associados"
            value={associateCount}
            hint="corpo jurídico"
            icon={UserIcon}
            active={selectedFilter === 'associates'}
            onClick={() => setSelectedFilter(selectedFilter === 'associates' ? 'all' : 'associates')}
          />
          <LawyerKpi
            label="OAB Pendente"
            value={pendingOabCount}
            hint="sem número ou UF"
            icon={AlertTriangle}
            active={selectedFilter === 'pending'}
            onClick={() => setSelectedFilter(selectedFilter === 'pending' ? 'all' : 'pending')}
          />
        </div>

        {/* Toolbar SYNAPSE: busca, filtros rápidos e contador */}
        <div className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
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
            <span className="syn-pill shrink-0 self-start border border-slate-200 bg-slate-50 text-slate-500 md:self-auto">
              {filteredLawyers.length} {filteredLawyers.length === 1 ? 'advogado' : 'advogados'}
            </span>
          </div>
          <div className="ij-tabbar flex items-center gap-2 overflow-x-auto border-t border-slate-100 pt-3 pb-0.5">
            {LAWYER_FILTERS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedFilter(id)}
                aria-pressed={selectedFilter === id}
                className={cn(
                  'min-h-[40px] shrink-0',
                  selectedFilter === id ? BTN_CHIP_ACTIVE : BTN_CHIP
                )}
              >
                {label}
                <span className={selectedFilter === id ? BTN_CHIP_COUNT_ACTIVE : BTN_CHIP_COUNT}>
                  {filterCount(id)}
                </span>
              </button>
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className={cn(BTN_CHIP, 'ml-auto min-h-[40px] shrink-0')}
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {/* Grid de advogados */}
        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-[#e3e8f2] bg-white py-16 shadow-[0_10px_30px_rgba(20,35,70,.06)]">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : filteredLawyers.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6 lg:grid-cols-3">
            {filteredLawyers.map((lawyer) => (
              <motion.div
                layout
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                key={lawyer.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedLawyer(lawyer)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedLawyer(lawyer)
                  }
                }}
                className={cn(
                  'group relative cursor-pointer overflow-hidden rounded-2xl border bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] transition-all hover:border-blue-200 hover:bg-[#f6faff] hover:shadow-[0_14px_34px_rgba(20,35,70,.10)] focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                  selectedLawyer?.id === lawyer.id ? 'border-blue-300 ring-2 ring-blue-500/15' : 'border-[#e3e8f2]'
                )}
              >
                <div className="h-[3px] w-full" style={{ backgroundColor: lawyer.color_code }} />
                <div className="p-4 sm:p-5">
                  <div className="mb-4 flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                        <UserIcon size={20} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate font-bold leading-tight text-slate-800">{lawyerDisplayName(lawyer)}</h3>
                        <p className="truncate text-xs text-slate-500">{lawyer.users?.email || 'Sem usuário vinculado'}</p>
                      </div>
                    </div>
                    <span
                      className="mt-1 h-4 w-4 shrink-0 rounded-full border border-white shadow ring-1 ring-[#e3e8f2]"
                      style={{ backgroundColor: lawyer.color_code }}
                      title="Cor de identificação"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="syn-pill border border-blue-200 bg-blue-50 text-blue-700">
                      <Shield size={11} />
                      {oabLabel(lawyer)}
                    </span>
                    <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-600">
                      <Scale size={11} />
                      {lawyer.specialty || 'Geral'}
                    </span>
                    <span className={cn(
                      'syn-pill border',
                      lawyer.is_partner
                        ? 'border-amber-200 bg-amber-50 text-amber-700'
                        : 'border-cyan-200 bg-cyan-50 text-cyan-700'
                    )}>
                      <span
                        aria-hidden="true"
                        className={cn('h-1.5 w-1.5 rounded-full', lawyer.is_partner ? 'bg-amber-500' : 'bg-cyan-500')}
                      />
                      {lawyer.is_partner ? 'Sócio' : 'Associado'}
                    </span>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#eef2f9] pt-3">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      <Shield size={12} className="shrink-0 text-emerald-500" />
                      <span className="truncate">Acesso Ativo</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); handleOpenModal(lawyer) }}
                        className={BTN_ICON}
                        title="Editar advogado"
                        aria-label="Editar advogado"
                      >
                        <Edit2 size={14} />
                      </button>
                      <BtnAcao
                        slug="lawyers.delete"
                        type="button"
                        onClick={(event) => { event.stopPropagation(); handleDelete(lawyer.id) }}
                        className={BTN_ICON_DANGER}
                        title="Excluir advogado"
                        aria-label="Excluir advogado"
                      >
                        <Trash2 size={14} />
                      </BtnAcao>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white p-8 text-center shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-12">
            <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
              <Scale size={30} />
            </div>
            <h3 className="text-lg font-bold text-slate-800">
              {hasActiveFilters ? 'Nenhum advogado encontrado' : 'Nenhum advogado cadastrado'}
            </h3>
            <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
              {hasActiveFilters
                ? 'Ajuste a busca ou os filtros para ver outros profissionais.'
                : 'Comece cadastrando os profissionais do seu escritório para gerenciar seus processos.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              {hasActiveFilters && (
                <button
                  onClick={clearFilters}
                  className={BTN_OUTLINE}
                >
                  Limpar filtros
                </button>
              )}
              <button
                onClick={() => handleOpenModal()}
                className={BTN_PRIMARY}
              >
                <Plus size={18} />
                Cadastrar Advogado
              </button>
            </div>
          </div>
        )}

        {/* Painel de detalhe */}
        {selectedLawyer && (
          <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900">Detalhe do Advogado</h3>
                <p className="truncate text-xs text-slate-500">{lawyerDisplayName(selectedLawyer)}</p>
              </div>
              <span className="shrink-0 rounded-full bg-[#edf5ff] px-2.5 py-1 text-[10px] font-bold text-[#2563eb]">
                {oabLabel(selectedLawyer)}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
              <DetailField label="Nome">{lawyerDisplayName(selectedLawyer)}</DetailField>
              <DetailField label="E-mail">{selectedLawyer.users?.email || 'Não informado'}</DetailField>
              <DetailField label="OAB / UF">{oabLabel(selectedLawyer)}</DetailField>
              <DetailField label="Especialidade">{selectedLawyer.specialty || 'Geral'}</DetailField>
              <DetailField label="Vínculo">
                <span className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold',
                  selectedLawyer.is_partner
                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                    : 'border-cyan-200 bg-cyan-50 text-cyan-700'
                )}>
                  <span className={cn('h-1.5 w-1.5 rounded-full', selectedLawyer.is_partner ? 'bg-amber-500' : 'bg-cyan-500')} />
                  {selectedLawyer.is_partner ? 'Sócio' : 'Associado'}
                </span>
              </DetailField>
              <DetailField label="Cor de Identificação">
                <span className="inline-flex items-center gap-2">
                  <span className="h-4 w-4 rounded-full border border-white shadow ring-1 ring-[#e3e8f2]" style={{ backgroundColor: selectedLawyer.color_code }} />
                  <span className="font-mono text-xs">{selectedLawyer.color_code}</span>
                </span>
              </DetailField>
              <DetailField label="Data de Cadastro">
                {selectedLawyer.created_at ? formatDate(selectedLawyer.created_at) : '-'}
              </DetailField>
              <DetailField label="Identificador">#{selectedLawyer.id}</DetailField>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4">
              <button
                type="button"
                onClick={() => { const lawyer = selectedLawyer; setSelectedLawyer(null); handleOpenModal(lawyer) }}
                className={BTN_OUTLINE}
              >
                <Pencil size={13} /> Alterar
              </button>
              <button
                type="button"
                onClick={() => setSelectedLawyer(null)}
                className={BTN_SECONDARY_SM}
              >
                Fechar
              </button>
              <BtnAcao
                slug="lawyers.delete"
                type="button"
                onClick={() => { const id = selectedLawyer.id; setSelectedLawyer(null); handleDelete(id) }}
                className={BTN_DANGER_SOFT}
              >
                <Trash2 size={13} /> Excluir
              </BtnAcao>
            </div>
          </div>
        )}

        {/* Modal de cadastro/edição */}
        <Modal
          isOpen={isModalOpen}
          onClose={closeModal}
          title={editingLawyer ? 'Editar Advogado' : 'Novo Advogado'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            {editingLawyer && (
              <div className="flex items-center gap-3 rounded-2xl border border-[#e3e8f2] bg-white p-4">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
                  <UserIcon size={18} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-800">{lawyerDisplayName(editingLawyer)}</p>
                  <p className="truncate text-xs text-slate-500">{editingLawyer.users?.email || 'Cadastro manual'}</p>
                </div>
              </div>
            )}

            {(
              <FormSection title={editingLawyer ? 'Dados do advogado' : 'Origem do cadastro'} icon={UserPlus}>
                {!editingLawyer && (
                  <div>
                    <span className={LABEL_CLASS}>Origem do cadastro</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, is_manual: false })}
                        className={cn(
                          'flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition-all',
                          !formData.is_manual
                            ? 'border-blue-200 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                        )}
                      >
                        Vincular Usuário
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, is_manual: true })}
                        className={cn(
                          'flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition-all',
                          formData.is_manual
                            ? 'border-blue-200 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                        )}
                      >
                        Cadastro Manual
                      </button>
                    </div>
                  </div>
                )}

                {!editingLawyer && !formData.is_manual && (
                  <div>
                    <label className={LABEL_CLASS}>Usuário Vinculado</label>
                    <select
                      className={FIELD_CLASS}
                      value={formData.user_id || ''}
                      onChange={(e) => setFormData({
                        ...formData,
                        user_id: e.target.value || undefined,
                        name: users.find(u => u.id === e.target.value)?.name || formData.name,
                      })}
                      required
                    >
                      <option value="">Selecione um usuário...</option>
                      {users.map(u => (
                        <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                      ))}
                    </select>
                    <p className="mt-1 text-[10px] italic text-slate-500">
                      O advogado deve ter um usuário cadastrado para acessar o sistema.
                    </p>
                  </div>
                )}

                <div>
                  <label className={LABEL_CLASS}>Nome do Advogado</label>
                  <input
                    type="text"
                    className={FIELD_CLASS}
                    placeholder="Digite o nome completo..."
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    required
                  />
                  {!formData.is_manual && (
                    <p className="mt-1 text-[10px] italic text-slate-500">
                      Advogado vinculado a um usuário: alterar aqui atualiza o nome desse usuário no sistema.
                    </p>
                  )}
                </div>
              </FormSection>
            )}

            <FormSection title="OAB" icon={Shield}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className={LABEL_CLASS}>UF da OAB</label>
                  <select
                    className={FIELD_CLASS}
                    value={formData.uf_oab}
                    onChange={(e) => setFormData({ ...formData, uf_oab: e.target.value })}
                    required
                  >
                    <option value="">UF</option>
                    {BRAZILIAN_STATES.map(uf => <option key={uf} value={uf}>{uf}</option>)}
                  </select>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Número da OAB</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={10}
                    className={FIELD_CLASS}
                    placeholder="Ex.: 84503"
                    value={formData.oab_number}
                    onChange={(e) => setFormData({ ...formData, oab_number: e.target.value.replace(/\D/g, '') })}
                    required
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Especialidade</label>
                  <input
                    type="text"
                    className={FIELD_CLASS}
                    placeholder="Ex: Cível, Criminal..."
                    value={formData.specialty}
                    onChange={(e) => setFormData({ ...formData, specialty: e.target.value })}
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                UF e número são usados para capturar somente as publicações deste advogado no DJEN.
              </p>
            </FormSection>

            <FormSection title="Identificação" icon={Palette}>
              <div>
                <label className={cn(LABEL_CLASS, 'flex items-center gap-2')}>
                  Cor de Identificação
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-0.5"
                    value={formData.color_code}
                    onChange={(e) => setFormData({ ...formData, color_code: e.target.value })}
                  />
                  <input
                    type="text"
                    className={cn(FIELD_CLASS, 'flex-1 font-mono')}
                    value={formData.color_code}
                    onChange={(e) => setFormData({ ...formData, color_code: e.target.value })}
                  />
                </div>
              </div>
            </FormSection>

            <FormSection title="Informações adicionais" icon={Settings2}>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <label className="flex cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-5 w-5 rounded-lg border-slate-300 text-blue-600 focus:ring-blue-500"
                    checked={formData.is_partner}
                    onChange={(e) => setFormData({ ...formData, is_partner: e.target.checked })}
                  />
                  <div>
                    <span className="block text-sm font-bold text-slate-800">Sócio do Escritório</span>
                    <span className="text-xs text-slate-500">Define privilégios em relatórios financeiros</span>
                  </div>
                </label>
              </div>
            </FormSection>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button
                type="button"
                onClick={closeModal}
                className={BTN_SECONDARY}
              >
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                anyOf={['lawyers.create', 'lawyers.update']}
                type="submit"
                className={BTN_PRIMARY_FOOTER}
              >
                <Check size={16} />
                Salvar
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}
