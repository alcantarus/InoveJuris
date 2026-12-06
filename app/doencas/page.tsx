'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import { Search, Plus, Trash2, Edit2, AlertTriangle, Stethoscope, ArrowLeft, Check, X, type LucideIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { BtnAcao } from '@/components/BtnAcao'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { cn, formatDate, removeAccents } from '@/lib/utils'

interface Disease {
  id: string
  cid_code: string
  description: string
  accessory_cids: string[]
}

const MODAL_FOOTER_CLASS =
  'sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4'
const MODAL_CANCEL_BTN_CLASS =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'
const MODAL_SAVE_BTN_CLASS =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

const FORM_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SECTION_ICON =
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
        <span className={SECTION_ICON}>
          <Icon size={16} />
        </span>
        <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

/** Labeled row shared by all mobile record cards in this page. */
const CardField = ({ label, children }: { label: string, children: React.ReactNode }) => (
  <div className="min-w-0">
    <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-400">{label}</div>
    <div className="mt-1 min-w-0 break-words text-sm font-medium text-slate-800">{children}</div>
  </div>
)

/** KPI SYNAPSE: acento azul → ciano, label uppercase pequena e número em destaque. */
const KpiCard = ({ label, value, icon: Icon }: { label: string, value: number, icon: LucideIcon }) => (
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

const getAccessoryCids = (disease: Disease) => disease.accessory_cids?.join(', ') || '-'

/** Same actions used by the desktop table and the mobile cards. */
const DiseaseActions = ({
  disease, onEdit, onDelete, touchOptimized = false, className = ''
}: {
  disease: Disease
  onEdit: (d: Disease) => void
  onDelete: (e: React.MouseEvent, id: string) => void
  touchOptimized?: boolean
  className?: string
}) => (
  <div className={`flex items-center gap-2 ${className}`}>
    <BtnAcao
      slug="diseases.update"
      type="button"
      onClick={() => onEdit(disease)}
      className={touchOptimized
        ? "inline-flex items-center justify-center min-h-[40px] min-w-[40px] p-2.5 text-slate-400 hover:text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
        : "p-2 text-slate-400 hover:text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"}
      title="Editar Doença"
      aria-label="Editar Doença"
    >
      <Edit2 size={18} />
    </BtnAcao>
    <BtnAcao
      slug="diseases.delete"
      type="button"
      onClick={(e) => onDelete(e, disease.id)}
      className={touchOptimized
        ? "inline-flex items-center justify-center min-h-[40px] min-w-[40px] p-2.5 text-slate-400 hover:text-rose-600 disabled:opacity-40 disabled:cursor-not-allowed"
        : "p-2 text-slate-400 hover:text-rose-600 disabled:opacity-40 disabled:cursor-not-allowed"}
      title="Excluir Doença"
      aria-label="Excluir Doença"
    >
      <Trash2 size={18} />
    </BtnAcao>
  </div>
)

export default function DoencasPage() {
  const { user } = useAuth()
  const [diseases, setDiseases] = useState<Disease[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingDisease, setEditingDisease] = useState<Disease | null>(null)
  const [formData, setFormData] = useState<Partial<Disease>>({
    cid_code: '',
    description: '',
    accessory_cids: []
  })
  const [formError, setFormError] = useState('')
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    const fetchData = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        return
      }

      const { data, error } = await supabase.from('diseases').select('*').order('cid_code')
      if (error) console.error('Error fetching diseases:', error)
      else setDiseases(data || [])
      setMounted(true)
    }
    fetchData()
  }, [])

  // X já fecha pelo Modal; aqui garantimos também o fechamento com Escape.
  useEffect(() => {
    if (!isModalOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsModalOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isModalOpen])

  const handleOpenModal = (disease?: Disease) => {
    setFormError('')
    if (disease) {
      setEditingDisease(disease)
      setFormData(disease)
    } else {
      setEditingDisease(null)
      setFormData({ cid_code: '', description: '', accessory_cids: [] })
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isSupabaseConfigured) return

    const cidCode = formData.cid_code?.trim()
    const description = formData.description?.trim()
    if (!cidCode || !description) {
      setFormError('Informe o CID e a descrição para salvar a doença.')
      return
    }

    const diseaseData = {
      cid_code: cidCode.toUpperCase(),
      description,
      accessory_cids: formData.accessory_cids
    }

    if (editingDisease) {
      const { data, error } = await supabase
        .from('diseases')
        .update(diseaseData)
        .eq('id', editingDisease.id)
        .select()
      
      if (error) {
        console.error('Error updating disease:', error)
        setFormError(error.message || 'Não foi possível atualizar a doença.')
      } else {
        if (data) setDiseases(prev => prev.map(d => d.id === editingDisease.id ? data[0] : d))
        setFormError('')
        setIsModalOpen(false)
      }
    } else {
      const { data, error } = await supabase
        .from('diseases')
        .insert([diseaseData])
        .select()
      
      if (error) {
        console.error('Error creating disease:', error)
        setFormError(error.message || 'Não foi possível criar a doença.')
      } else {
        if (data) setDiseases(prev => [...prev, data[0]].sort((a, b) => a.cid_code.localeCompare(b.cid_code)))
        setFormError('')
        setIsModalOpen(false)
      }
    }
  }

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.preventDefault()
    if (window.confirm('Tem certeza que deseja excluir esta doença?')) {
      const { error } = await supabase.from('diseases').delete().eq('id', id)
      if (error) {
        console.error('Error deleting disease:', error)
        alert('Erro ao excluir doença.')
      } else {
        setDiseases(prev => prev.filter(d => d.id !== id))
      }
    }
  }

  const filteredDiseases = diseases.filter(d => {
    const term = removeAccents(searchTerm).toLowerCase()
    return removeAccents(d.cid_code.toLowerCase()).includes(term) ||
           removeAccents(d.description.toLowerCase()).includes(term)
  })

  if (!mounted) return null

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader 
              icon={Stethoscope}
              title="Doenças (CID)" 
              description="Gerencie o cadastro de doenças e CIDs."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <Link
              href="/produtos"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-600 shadow-sm transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
            >
              <ArrowLeft size={16} className="text-slate-400" />
              Voltar para Produtos
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <KpiCard label="Total de CIDs" value={diseases.length} icon={Stethoscope} />
          <KpiCard label="Exibidos na busca" value={filteredDiseases.length} icon={Search} />
          <KpiCard label="Com CIDs acessórios" value={diseases.filter(d => (d.accessory_cids?.length || 0) > 0).length} icon={Plus} />
        </div>

        <div className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                placeholder="Buscar por CID ou descrição..." 
                className="w-full rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <BtnAcao
              slug="diseases.create"
              type="button"
              onClick={() => handleOpenModal()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Nova Doença
            </BtnAcao>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Visão</span>
            <span className="syn-pill border border-slate-200 bg-slate-100 text-slate-500">{diseases.length} cadastradas</span>
            <span className="syn-pill border border-blue-200 bg-[#edf5ff] text-blue-700">{filteredDiseases.length} exibidas</span>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="syn-scroll overflow-x-auto">
            <table className="hidden w-full min-w-[720px] border-collapse text-left md:table">
              <thead className="border-b border-[#dfe8f3] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb]">
                <tr>
                  <th className="p-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">CID</th>
                  <th className="p-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Descrição</th>
                  <th className="p-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">CIDs Acessórios</th>
                  <th className="p-4 text-right text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eef5]">
                {filteredDiseases.map((disease) => (
                  <tr key={disease.id} className="transition-colors hover:bg-[#f6faff]">
                    <td className="p-4 font-mono text-xs font-bold text-blue-700">{disease.cid_code}</td>
                    <td className="p-4 font-medium text-slate-700">{disease.description}</td>
                    <td className="p-4 text-slate-500">{getAccessoryCids(disease)}</td>
                    <td className="p-4 text-right">
                      <DiseaseActions
                        disease={disease}
                        onEdit={handleOpenModal}
                        onDelete={handleDelete}
                        className="justify-end"
                      />
                    </td>
                  </tr>
                ))}
                {filteredDiseases.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-12 text-center text-sm text-slate-500">Nenhuma doença encontrada.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="space-y-3 bg-[#f8fbff] p-3 md:hidden">
            {filteredDiseases.map((disease) => (
              <div key={disease.id} className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_4px_14px_rgba(20,35,70,.04)] transition-colors hover:bg-[#f6faff]">
                <CardField label="CID">
                  <span className="font-mono text-xs font-bold text-blue-700">{disease.cid_code}</span>
                </CardField>
                <CardField label="Descrição">
                  <span className="text-slate-700">{disease.description}</span>
                </CardField>
                <CardField label="CIDs Acessórios">
                  <span className="text-slate-500">{getAccessoryCids(disease)}</span>
                </CardField>
                <CardField label="Ações">
                  <DiseaseActions
                    disease={disease}
                    onEdit={handleOpenModal}
                    onDelete={handleDelete}
                    touchOptimized
                  />
                </CardField>
              </div>
            ))}
            {filteredDiseases.length === 0 && (
              <div className="rounded-2xl border border-[#e3e8f2] bg-white p-12 text-center text-sm text-slate-500">Nenhuma doença encontrada.</div>
            )}
          </div>
        </div>

        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingDisease ? 'Editar Doença' : 'Nova Doença'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-blue-700"
            >
              <ArrowLeft size={14} /> Voltar para Produtos
            </button>
            <FormSection title="Dados da doença" icon={Stethoscope}>
              <div>
                <label className={FORM_LABEL}>CID</label>
                <input
                  required
                  autoFocus
                  type="text"
                  className={cn(
                    'w-full rounded-xl border px-4 py-2.5 text-sm outline-none transition-all focus:ring-4',
                    formError ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/20' : 'border-[#e3e8f2] bg-white focus:border-blue-400 focus:ring-blue-500/10'
                  )}
                  value={formData.cid_code || ''}
                  onChange={e => { setFormData({ ...formData, cid_code: e.target.value }); if (formError) setFormError('') }}
                  placeholder="Ex: M54.5"
                />
              </div>
              <div>
                <label className={FORM_LABEL}>Descrição</label>
                <input
                  required
                  type="text"
                  className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                  value={formData.description || ''}
                  onChange={e => { setFormData({ ...formData, description: e.target.value }); if (formError) setFormError('') }}
                  placeholder="Ex: Dor lombar baixa"
                />
              </div>
              <div>
                <label className={FORM_LABEL}>CIDs Acessórios (separados por vírgula)</label>
                <input
                  type="text"
                  className="w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm outline-none transition-all focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
                  value={formData.accessory_cids?.join(', ') || ''}
                  onChange={e => setFormData({ ...formData, accessory_cids: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                  placeholder="Ex: M54.4, M51.2"
                />
                <p className="mt-1 text-[11px] text-slate-500">Opcional. Use vírgula para separar mais de um CID.</p>
              </div>
            </FormSection>

            {formError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                {formError}
              </div>
            )}

            <div className={MODAL_FOOTER_CLASS}>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className={MODAL_CANCEL_BTN_CLASS}
              >
                <X size={16} /> Cancelar
              </button>
              <BtnAcao
                slug={editingDisease ? 'diseases.update' : 'diseases.create'}
                type="submit"
                className={MODAL_SAVE_BTN_CLASS}
              >
                <Check size={16} /> Salvar
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}
