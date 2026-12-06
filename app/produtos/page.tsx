'use client'

import React, { useState, useEffect } from 'react'
import DashboardLayout from '../dashboard-layout'
import { ModuleHeader } from '@/components/ModuleHeader'
import {
  Search,
  Plus,
  Trash2,
  Edit2,
  Pencil,
  AlertTriangle,
  Briefcase,
  Stethoscope,
  Scale,
  ArrowLeft,
  Check,
  X,
  type LucideIcon
} from 'lucide-react'
import { DiseaseSelector } from '@/components/diseases/DiseaseSelector'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { toast } from 'sonner'
import { cn, formatDate, removeAccents } from '@/lib/utils'
import { getAppEnv } from '@/lib/env'
import { BtnAcao } from '@/components/BtnAcao'

interface LawArea {
  id: number
  name: string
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
  created_at: string
}

const FIELD_CLASS =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const LABEL_CLASS = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const MODAL_FOOTER_CLASS =
  'sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4'
const MODAL_CANCEL_BTN_CLASS =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'
const MODAL_SAVE_BTN_CLASS =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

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
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="min-w-0 mt-1 break-words text-sm text-slate-900">{children}</div>
  </div>
)

const getProductAreaName = (product: Product) => product.law_areas?.name || 'Não definida'

function ProductKpi({ label, value, hint, icon: Icon }: { label: string, value: number, hint: string, icon: LucideIcon }) {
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
          <p className="truncate text-[10px] font-medium text-slate-400">{hint}</p>
        </div>
      </div>
    </div>
  )
}

/** Same actions used by the desktop table and the mobile cards. */
const ProductActions = ({
  product, onEdit, onDelete, touchOptimized = false, className = ''
}: {
  product: Product
  onEdit: (p: Product) => void
  onDelete: (e: React.MouseEvent, id: number) => void
  touchOptimized?: boolean
  className?: string
}) => (
  <div className={`flex items-center gap-2 ${className}`}>
    <BtnAcao
      slug="products.update"
      type="button"
      onClick={(event) => { event.stopPropagation(); onEdit(product) }}
      className={touchOptimized
        ? "inline-flex items-center justify-center min-h-[40px] min-w-[40px] p-2.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 bg-slate-50 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        : "p-2 text-slate-600 md:text-slate-400 hover:text-blue-600 hover:bg-blue-50 bg-slate-50 md:bg-transparent rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"}
      title="Editar Produto"
      aria-label="Editar Produto"
    >
      <Edit2 size={18} />
    </BtnAcao>
    <BtnAcao
      slug="products.delete"
      type="button"
      onClick={(e) => onDelete(e, product.id)}
      className={touchOptimized
        ? "inline-flex items-center justify-center min-h-[40px] min-w-[40px] p-2.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        : "p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"}
      title="Excluir Produto"
      aria-label="Excluir Produto"
    >
      <Trash2 size={18} />
    </BtnAcao>
  </div>
)

export default function ProdutosPage() {
  const { user } = useAuth()
  const [products, setProducts] = useState<Product[]>([])
  const [lawAreas, setLawAreas] = useState<LawArea[]>([])
  const [selectedDiseases, setSelectedDiseases] = useState<Disease[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [areaFilter, setAreaFilter] = useState<'all' | 'none' | number>('all')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isAreaModalOpen, setIsAreaModalOpen] = useState(false)
  const [isDiseaseModalOpen, setIsDiseaseModalOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [mounted, setMounted] = useState(false)

  const [formData, setFormData] = useState<Partial<Product>>({
    name: '',
    law_area_id: null
  })

  const [areaName, setAreaName] = useState('')
  const [areaError, setAreaError] = useState('')
  const [areaSearch, setAreaSearch] = useState('')
  const [areaListError, setAreaListError] = useState('')
  const [editingAreaId, setEditingAreaId] = useState<number | null>(null)
  const [editingAreaName, setEditingAreaName] = useState('')

  const [diseaseForm, setDiseaseForm] = useState({
    cid_code: '',
    description: '',
    accessory_cids: ''
  })
  const [diseaseError, setDiseaseError] = useState('')

  useEffect(() => {
    const fetchData = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        return
      }

      const [productsRes, areasRes] = await Promise.all([
        supabase.from('products').select('*, law_areas(name)').order('name'),
        supabase.from('law_areas').select('*').order('name')
      ])
      
      if (productsRes.error) console.error('Error fetching products:', productsRes.error)
      else setProducts(productsRes.data || [])

      if (areasRes.error) console.error('Error fetching law areas:', areasRes.error)
      else setLawAreas(areasRes.data || [])

      setMounted(true)
    }

    fetchData()
  }, [])

  // X já fecha pelo Modal; aqui garantimos também o fechamento com Escape.
  useEffect(() => {
    if (!isModalOpen && !isAreaModalOpen && !isDiseaseModalOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (isDiseaseModalOpen) setIsDiseaseModalOpen(false)
      else if (isAreaModalOpen) setIsAreaModalOpen(false)
      else if (isModalOpen) setIsModalOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isModalOpen, isAreaModalOpen, isDiseaseModalOpen])

  const handleOpenModal = async (product?: Product) => {
    if (product) {
      setEditingProduct(product)
      setFormData(product)
      
      // Fetch associated diseases
      const { data } = await supabase
        .from('product_diseases')
        .select('disease_id, diseases(*)')
        .eq('product_id', product.id)
      
      setSelectedDiseases(data?.map((d: any) => d.diseases) || [])
    } else {
      setEditingProduct(null)
      setFormData({
        name: '',
        law_area_id: lawAreas.length > 0 ? lawAreas[0].id : null
      })
      setSelectedDiseases([])
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!isSupabaseConfigured) {
      alert('Supabase não configurado. Não é possível salvar.')
      return
    }

    const productData = {
      name: formData.name,
      law_area_id: formData.law_area_id,
      updated_by: user?.id || null
    }

    if (editingProduct) {
      const { data, error } = await supabase
        .from('products')
        .update(productData)
        .eq('id', editingProduct.id)
        .select('*, law_areas(name)')
      
      if (error) {
        console.error('Error updating product:', error)
        alert('Erro ao atualizar produto.')
      } else {
        // Update diseases
        console.log('Updating diseases for product:', editingProduct.id, selectedDiseases);
        const currentEnv = getAppEnv();
        const { error: deleteError } = await supabase.from('product_diseases')
          .delete()
          .eq('product_id', editingProduct.id)
          .eq('environment', currentEnv)
        if (deleteError) {
          console.error('Error deleting old diseases:', deleteError);
          alert('Erro ao atualizar doenças (exclusão).');
        } else {
          if (selectedDiseases.length > 0) {
            const { error: insertError } = await supabase.from('product_diseases').insert(selectedDiseases.map(d => ({ 
              product_id: editingProduct.id, 
              disease_id: d.id,
              environment: currentEnv // Respeitando o ambiente atual
            })))
            if (insertError) {
              console.error('Error inserting new diseases:', insertError);
              alert(`Erro ao atualizar doenças (inserção): ${insertError.message}`);
            }
          }
        }
        
        if (data) {
          setProducts(prev => prev.map(p => p.id === editingProduct.id ? data[0] : p))
        }
        setIsModalOpen(false)
      }
    } else {
      (productData as any).created_by = user?.id || null
      const { data, error } = await supabase
        .from('products')
        .insert([productData])
        .select('*, law_areas(name)')
      
      if (error) {
        console.error('Error creating product:', error)
        alert(`Erro ao criar produto: ${error.message || error.details || JSON.stringify(error)}`)
      } else {
        // Save diseases
        if (data && selectedDiseases.length > 0) {
          const currentEnv = getAppEnv();
          const { error: insertError } = await supabase.from('product_diseases').insert(selectedDiseases.map(d => ({ 
            product_id: data[0].id, 
            disease_id: d.id,
            environment: currentEnv // Respeitando o ambiente atual
          })))
          if (insertError) {
            console.error('Error inserting diseases:', insertError);
            alert(`Erro ao salvar doenças: ${insertError.message}`);
          }
        }
        
        if (data) {
          setProducts(prev => [...prev, data[0]])
        }
        setIsModalOpen(false)
      }
    }
  }

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isSupabaseConfigured) return

    const trimmedName = areaName.trim()
    if (!trimmedName) {
      setAreaError('Informe o nome da área do direito.')
      return
    }
    if (lawAreas.some(area => area.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      setAreaError('Já existe uma área do direito com este nome.')
      return
    }

    const { data, error } = await supabase
      .from('law_areas')
      .insert([{ name: trimmedName, created_by: user?.id || null, updated_by: user?.id || null }])
      .select()
    
    if (error) {
      console.error('Error creating law area:', error)
      setAreaError(error.message || 'Não foi possível salvar a área do direito.')
    } else {
      if (data) {
        setLawAreas(prev => [...prev, data[0]].sort((a, b) => a.name.localeCompare(b.name)))
      }
      setAreaName('')
      setAreaError('')
      toast.success('Área do direito cadastrada com sucesso')
    }
  }

  const startEditArea = (area: LawArea) => {
    setEditingAreaId(area.id)
    setEditingAreaName(area.name)
    setAreaListError('')
  }

  const cancelEditArea = () => {
    setEditingAreaId(null)
    setEditingAreaName('')
  }

  const handleUpdateArea = async (area: LawArea) => {
    if (!isSupabaseConfigured) return

    const trimmedName = editingAreaName.trim()
    if (!trimmedName) {
      setAreaListError('Informe o nome da área do direito.')
      return
    }
    if (lawAreas.some(item => item.id !== area.id && item.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      setAreaListError('Já existe uma área do direito com este nome.')
      return
    }

    const { data, error } = await supabase
      .from('law_areas')
      .update({ name: trimmedName, updated_by: user?.id || null })
      .eq('id', area.id)
      .select()

    if (error) {
      console.error('Error updating law area:', error)
      setAreaListError(error.message || 'Não foi possível atualizar a área do direito.')
      return
    }

    const savedName = data?.[0]?.name || trimmedName
    setLawAreas(prev => prev
      .map(item => item.id === area.id ? { ...item, name: savedName } : item)
      .sort((a, b) => a.name.localeCompare(b.name)))
    setProducts(prev => prev.map(product =>
      product.law_area_id === area.id ? { ...product, law_areas: { name: savedName } } : product
    ))
    cancelEditArea()
    setAreaListError('')
    toast.success('Área do direito atualizada com sucesso')
  }

  const handleDeleteArea = async (area: LawArea) => {
    if (!isSupabaseConfigured) return

    const linkedProducts = products.filter(product => product.law_area_id === area.id).length
    if (linkedProducts > 0) {
      setAreaListError(`Não é possível excluir "${area.name}": ${linkedProducts} ${linkedProducts === 1 ? 'produto está vinculado' : 'produtos estão vinculados'}. Altere a área desses produtos antes de excluir.`)
      return
    }

    if (!window.confirm(`Tem certeza que deseja excluir a área "${area.name}"?`)) return

    const { error } = await supabase.from('law_areas').delete().eq('id', area.id)
    if (error) {
      console.error('Error deleting law area:', error)
      setAreaListError(error.message || 'Não foi possível excluir a área do direito.')
      return
    }

    setLawAreas(prev => prev.filter(item => item.id !== area.id))
    setAreaFilter(prev => (prev === area.id ? 'all' : prev))
    setFormData(prev => (prev.law_area_id === area.id ? { ...prev, law_area_id: null } : prev))
    if (editingAreaId === area.id) cancelEditArea()
    setAreaListError('')
    toast.success('Área do direito excluída com sucesso')
  }

  const handleCreateDisease = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isSupabaseConfigured) return

    const cidCode = diseaseForm.cid_code.trim().toUpperCase()
    const description = diseaseForm.description.trim()
    if (!cidCode || !description) {
      setDiseaseError('Informe o CID e a descrição para cadastrar a doença.')
      return
    }

    const accessoryCids = diseaseForm.accessory_cids
      .split(',')
      .map(item => item.trim())
      .filter(Boolean)

    const { error } = await supabase
      .from('diseases')
      .insert([{ cid_code: cidCode, description, accessory_cids: accessoryCids }])

    if (error) {
      console.error('Error creating disease:', error)
      setDiseaseError(error.message || 'Não foi possível salvar a doença.')
      return
    }

    setIsDiseaseModalOpen(false)
    setDiseaseForm({ cid_code: '', description: '', accessory_cids: '' })
    setDiseaseError('')
    toast.success('Doença cadastrada com sucesso')
  }

  const openDiseaseModal = () => {
    setDiseaseForm({ cid_code: '', description: '', accessory_cids: '' })
    setDiseaseError('')
    setIsDiseaseModalOpen(true)
  }

  const openAreaModal = () => {
    setAreaName('')
    setAreaError('')
    setAreaSearch('')
    setAreaListError('')
    cancelEditArea()
    setIsAreaModalOpen(true)
  }

  const handleDelete = async (e: React.MouseEvent, id: number) => {
    e.preventDefault()
    e.stopPropagation()
    if (window.confirm('Tem certeza que deseja excluir este produto?')) {
      const { error } = await supabase
        .from('products')
        .delete()
        .eq('id', id)
      
      if (error) {
        console.error('Error deleting product:', error)
        alert('Erro ao excluir produto.')
      } else {
        setProducts(prev => prev.filter(p => p.id !== id))
        setSelectedProduct(prev => (prev && prev.id === id ? null : prev))
        toast.success('Produto excluído com sucesso')
      }
    }
  }

  const normalizedSearch = removeAccents(searchTerm).toLowerCase()
  const filteredProducts = products.filter(p => {
    if (areaFilter === 'none' && p.law_area_id) return false
    if (typeof areaFilter === 'number' && p.law_area_id !== areaFilter) return false
    return removeAccents(p.name?.toLowerCase() || '').includes(normalizedSearch) ||
           removeAccents(p.law_areas?.name?.toLowerCase() || '').includes(normalizedSearch)
  })

  const hasActiveFilters = areaFilter !== 'all' || searchTerm.trim().length > 0
  const clearFilters = () => {
    setAreaFilter('all')
    setSearchTerm('')
  }

  const normalizedAreaSearch = removeAccents(areaSearch).toLowerCase()
  const filteredLawAreas = lawAreas.filter(area => removeAccents(area.name).toLowerCase().includes(normalizedAreaSearch))

  const areaChips: { id: 'all' | 'none' | number; label: string }[] = [
    { id: 'all', label: 'Todas' },
    { id: 'none', label: 'Sem área' },
    ...lawAreas.map(area => ({ id: area.id, label: area.name })),
  ]

  if (!mounted) return null

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <ModuleHeader 
              icon={Briefcase}
              title="Produtos" 
              description="Gerencie os tipos de ações e requerimentos."
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:justify-end md:self-auto">
            <button 
              onClick={openDiseaseModal}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-600 shadow-sm transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
            >
              <Stethoscope size={16} className="text-slate-400" />
              Nova Doença
            </button>
            <button
              type="button"
              onClick={openAreaModal}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-600 shadow-sm transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
            >
              <Scale size={16} className="text-slate-400" />
              Áreas
            </button>
            <BtnAcao
              slug="products.create"
              type="button"
              onClick={() => handleOpenModal()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Novo Produto
            </BtnAcao>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <ProductKpi label="Total de Produtos" value={products.length} hint="cadastrados" icon={Briefcase} />
          <ProductKpi label="Áreas do Direito" value={lawAreas.length} hint="categorias" icon={Scale} />
          <ProductKpi label="Resultados da Busca" value={filteredProducts.length} hint="filtrados" icon={Search} />
          <ProductKpi
            label="Novos (30 dias)"
            value={products.filter(p => p.created_at && (Date.now() - new Date(p.created_at).getTime()) < 30 * 24 * 60 * 60 * 1000).length}
            hint="período"
            icon={Plus}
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

        {/* Toolbar SYNAPSE: busca, filtros por área e contador */}
        <div className="space-y-3 rounded-2xl border border-[#e3e8f2] bg-white p-4 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input 
                type="text" 
                placeholder="Buscar por nome ou área..." 
                className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <span className="syn-pill shrink-0 self-start border border-slate-200 bg-slate-50 text-slate-500 md:self-auto">
              {filteredProducts.length} {filteredProducts.length === 1 ? 'produto' : 'produtos'}
            </span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto border-t border-slate-100 pt-3 pb-0.5">
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Área</span>
            {areaChips.map(chip => (
              <button
                key={String(chip.id)}
                type="button"
                onClick={() => setAreaFilter(chip.id)}
                aria-pressed={areaFilter === chip.id}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-bold transition-colors',
                  areaFilter === chip.id
                    ? 'border-blue-200 bg-[#edf5ff] text-blue-700'
                    : 'border-slate-200 bg-white text-slate-500 hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700'
                )}
              >
                {chip.label}
              </button>
            ))}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-auto shrink-0 whitespace-nowrap rounded-full px-2 py-1.5 text-[11px] font-bold text-slate-400 transition-colors hover:text-rose-600"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#e3e8f2] shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] overflow-hidden">
          <div className="syn-scroll hidden overflow-x-auto md:block">
            <table className="w-full min-w-[640px] text-left border-collapse">
              <thead className="border-b border-[#dfe8f3] bg-gradient-to-b from-[#f9fbfe] to-[#f3f7fb]">
                <tr>
                  <th className="p-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Produto</th>
                  <th className="p-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Área do Direito</th>
                  <th className="p-4 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Data de Cadastro</th>
                  <th className="p-4 text-right text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#6f83a0]">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eef5]">
                {filteredProducts.map((product, index) => (
                  <motion.tr 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    key={product.id} 
                    className={cn("cursor-pointer transition-colors group", selectedProduct?.id === product.id ? "bg-[#eef5ff]" : "hover:bg-[#f6faff]")}
                    onClick={() => setSelectedProduct(product)}
                  >
                    <td className="p-4">
                      <div className="font-medium text-slate-900">{product.name}</div>
                    </td>
                    <td className="p-4">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                        {getProductAreaName(product)}
                      </span>
                    </td>
                    <td className="p-4">
                      <div className="text-sm text-slate-600">
                        {formatDate(product.created_at)}
                      </div>
                    </td>
                    <td className="p-4">
                      <ProductActions
                        product={product}
                        onEdit={handleOpenModal}
                        onDelete={handleDelete}
                        className="justify-end md:opacity-0 md:group-hover:opacity-100 transition-opacity"
                      />
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredProducts.map((product) => (
              <div
                key={product.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedProduct(product)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedProduct(product)
                  }
                }}
                className={cn(
                  "p-4 space-y-3 cursor-pointer transition-colors focus:outline-none focus-visible:bg-[#f6faff]",
                  selectedProduct?.id === product.id ? "bg-[#eef5ff]" : "hover:bg-[#f6faff]"
                )}
              >
                <CardField label="Produto">
                  <span className="font-medium">{product.name}</span>
                </CardField>
                <CardField label="Área do Direito">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                    {getProductAreaName(product)}
                  </span>
                </CardField>
                <CardField label="Data de Cadastro">
                  <span className="text-slate-600">{formatDate(product.created_at)}</span>
                </CardField>
                <CardField label="Ações">
                  <ProductActions
                    product={product}
                    onEdit={handleOpenModal}
                    onDelete={handleDelete}
                    touchOptimized
                  />
                </CardField>
              </div>
            ))}
            {filteredProducts.length === 0 && (
              <div className="p-12 text-center text-sm text-slate-500">Nenhum produto encontrado para os filtros atuais.</div>
            )}
          </div>

          {filteredProducts.length === 0 && (
            <div className="hidden md:block p-12 text-center">
              <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                <Briefcase className="text-slate-400" size={24} />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">Nenhum produto encontrado</h3>
              <p className="text-slate-500 mt-1">
                {hasActiveFilters ? 'Ajuste a busca ou os filtros para ver outros produtos.' : 'Crie um novo produto ou serviço para começar.'}
              </p>
              {hasActiveFilters && (
                <button
                  onClick={clearFilters}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}
        </div>

        {selectedProduct && (
          <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900">Detalhe do Produto</h3>
                <p className="truncate text-xs text-slate-500">{selectedProduct.name}</p>
              </div>
              <span className="shrink-0 rounded-full bg-[#edf5ff] px-2.5 py-1 text-[10px] font-bold text-[#2563eb]">
                {getProductAreaName(selectedProduct)}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Produto</p>
                <p className="mt-1 break-words text-[13px] text-slate-800">{selectedProduct.name}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Área do Direito</p>
                <p className="mt-1 break-words text-[13px] text-slate-800">{getProductAreaName(selectedProduct)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Data de Cadastro</p>
                <p className="mt-1 break-words text-[13px] text-slate-800">{formatDate(selectedProduct.created_at)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Identificador</p>
                <p className="mt-1 break-words text-[13px] text-slate-800">#{selectedProduct.id}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4">
              <button
                type="button"
                onClick={() => { const product = selectedProduct; setSelectedProduct(null); handleOpenModal(product) }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d7e0ff] bg-[#eef2ff] px-3 py-1.5 text-[12px] font-bold text-[#4f6af5] transition-colors hover:bg-[#e3e9ff]"
              >
                <Pencil size={13} /> Alterar
              </button>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-600 transition-colors hover:bg-slate-50"
              >
                Fechar
              </button>
              <BtnAcao
                slug="products.delete"
                type="button"
                onClick={(e) => { const id = selectedProduct.id; setSelectedProduct(null); handleDelete(e, id) }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[12px] font-bold text-rose-600 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 size={13} /> Excluir
              </BtnAcao>
            </div>
          </div>
        )}

        {/* Modal de Produto */}
        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingProduct ? 'Editar Produto' : 'Novo Produto'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <FormSection title="Dados do produto" icon={Briefcase}>
              <div>
                <label className={LABEL_CLASS}>Nome do Produto</label>
                <input 
                  required
                  type="text" 
                  className={FIELD_CLASS}
                  value={formData.name || ''}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ex: Salário-Maternidade, Divórcio, etc."
                />
              </div>
              
              <div>
                <label className={LABEL_CLASS}>Área do Direito</label>
                <select 
                  required
                  className={FIELD_CLASS}
                  value={formData.law_area_id || ''}
                  onChange={e => setFormData({ ...formData, law_area_id: Number(e.target.value) })}
                >
                  <option value="">Selecione uma área...</option>
                  {lawAreas.map(area => (
                    <option key={area.id} value={area.id}>{area.name}</option>
                  ))}
                </select>
                {lawAreas.length === 0 && (
                  <p className="mt-1 text-[11px] text-amber-600">
                    Nenhuma área cadastrada. Cadastre uma área antes de salvar o produto.
                  </p>
                )}
              </div>
            </FormSection>

            <FormSection title="Doenças (CIDs)" icon={Stethoscope}>
              <DiseaseSelector 
                selectedDiseases={selectedDiseases}
                onDiseaseSelect={(d) => setSelectedDiseases(prev => [...prev, d])}
                onDiseaseRemove={(id) => setSelectedDiseases(prev => prev.filter(d => d.id !== id))}
              />
            </FormSection>

            <div className={MODAL_FOOTER_CLASS}>
              <button 
                type="button"
                onClick={() => setIsModalOpen(false)}
                className={MODAL_CANCEL_BTN_CLASS}
              >
                <X size={16} /> Cancelar
              </button>
              <BtnAcao
                slug={editingProduct ? 'products.update' : 'products.create'}
                type="submit"
                className={MODAL_SAVE_BTN_CLASS}
              >
                <Check size={16} /> Salvar
              </BtnAcao>
            </div>
          </form>
        </Modal>

        {/* Modal de Áreas do Direito */}
        <Modal 
          isOpen={isAreaModalOpen} 
          onClose={() => setIsAreaModalOpen(false)} 
          title="Áreas do Direito"
          className="max-w-2xl"
        >
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setIsAreaModalOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-blue-700"
            >
              <ArrowLeft size={14} /> Voltar para Produtos
            </button>

            <FormSection title="Cadastrar área" icon={Scale}>
              <form id="area-create-form" onSubmit={handleCreateArea} className="space-y-1.5">
                <label className={LABEL_CLASS}>Nova Área</label>
                <input 
                  required
                  autoFocus
                  type="text" 
                  className={cn(FIELD_CLASS, areaError && 'border-rose-400 focus:border-rose-400 focus:ring-rose-500/20')}
                  value={areaName}
                  onChange={e => { setAreaName(e.target.value); if (areaError) setAreaError('') }}
                  placeholder="Ex: Previdenciário, Trabalhista..."
                />
                {areaError && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-rose-600">
                    <AlertTriangle size={13} /> {areaError}
                  </p>
                )}
              </form>
            </FormSection>

            <FormSection title="Áreas cadastradas" icon={Briefcase}>
              <div className="space-y-2">
              <div className="flex items-center justify-end gap-2">
                <span className="syn-pill border border-slate-200 bg-slate-50 text-slate-500">
                  {filteredLawAreas.length} de {lawAreas.length}
                </span>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Buscar área..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                  value={areaSearch}
                  onChange={e => setAreaSearch(e.target.value)}
                />
              </div>

              <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                {filteredLawAreas.map(area => {
                  const linkedProducts = products.filter(product => product.law_area_id === area.id).length
                  const isEditingArea = editingAreaId === area.id
                  return (
                    <div key={area.id} className="flex items-center gap-2 p-2.5">
                      {isEditingArea ? (
                        <>
                          <input
                            autoFocus
                            type="text"
                            value={editingAreaName}
                            onChange={e => { setEditingAreaName(e.target.value); if (areaListError) setAreaListError('') }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') { e.preventDefault(); handleUpdateArea(area) }
                              if (e.key === 'Escape') { e.preventDefault(); cancelEditArea() }
                            }}
                            className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 text-sm outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateArea(area)}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-emerald-600 transition-colors hover:bg-emerald-50"
                            title="Salvar"
                            aria-label="Salvar"
                          >
                            <Check size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={cancelEditArea}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                            title="Cancelar edição"
                            aria-label="Cancelar edição"
                          >
                            <X size={16} />
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-slate-800">{area.name}</p>
                            <p className="text-[11px] text-slate-400">
                              {linkedProducts} {linkedProducts === 1 ? 'produto vinculado' : 'produtos vinculados'}
                            </p>
                          </div>
                          <span className={cn(
                            'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                            linkedProducts > 0 ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-400'
                          )}>
                            {linkedProducts}
                          </span>
                          <BtnAcao
                            slug="products.update"
                            type="button"
                            onClick={() => startEditArea(area)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
                            title="Editar Área"
                            aria-label="Editar Área"
                          >
                            <Pencil size={15} />
                          </BtnAcao>
                          <BtnAcao
                            slug="products.delete"
                            type="button"
                            onClick={() => handleDeleteArea(area)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                            title="Excluir Área"
                            aria-label="Excluir Área"
                          >
                            <Trash2 size={15} />
                          </BtnAcao>
                        </>
                      )}
                    </div>
                  )
                })}
                {filteredLawAreas.length === 0 && (
                  <p className="p-6 text-center text-xs text-slate-500">Nenhuma área encontrada.</p>
                )}
              </div>
              </div>
            </FormSection>

            {areaListError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                {areaListError}
              </div>
            )}

            <div className={MODAL_FOOTER_CLASS}>
              <button 
                type="button"
                onClick={() => setIsAreaModalOpen(false)}
                className={MODAL_CANCEL_BTN_CLASS}
              >
                <X size={16} /> Cancelar
              </button>
              <BtnAcao
                slug="products.create"
                type="submit"
                form="area-create-form"
                disabled={!areaName.trim()}
                className={MODAL_SAVE_BTN_CLASS}
              >
                <Check size={16} /> Salvar
              </BtnAcao>
            </div>
          </div>
        </Modal>

        {/* Modal de Doença */}
        <Modal 
          isOpen={isDiseaseModalOpen} 
          onClose={() => setIsDiseaseModalOpen(false)} 
          title="Nova Doença"
          className="max-w-2xl"
        >
          <form onSubmit={handleCreateDisease} className="space-y-4">
            <button
              type="button"
              onClick={() => setIsDiseaseModalOpen(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-blue-700"
            >
              <ArrowLeft size={14} /> Voltar para Produtos
            </button>

            <FormSection title="Dados da doença" icon={Stethoscope}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label className={LABEL_CLASS}>CID</label>
                  <input 
                    required
                    autoFocus
                    type="text" 
                    className={FIELD_CLASS}
                    value={diseaseForm.cid_code}
                    onChange={e => { setDiseaseForm({ ...diseaseForm, cid_code: e.target.value.toUpperCase() }); if (diseaseError) setDiseaseError('') }}
                    placeholder="Ex: M54.5"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={LABEL_CLASS}>Descrição</label>
                  <input 
                    required
                    type="text" 
                    className={FIELD_CLASS}
                    value={diseaseForm.description}
                    onChange={e => { setDiseaseForm({ ...diseaseForm, description: e.target.value }); if (diseaseError) setDiseaseError('') }}
                    placeholder="Ex: Dor lombar baixa"
                  />
                </div>
              </div>

              <div>
                <label className={LABEL_CLASS}>CIDs Acessórios (separados por vírgula)</label>
                <input 
                  type="text" 
                  className={FIELD_CLASS}
                  value={diseaseForm.accessory_cids}
                  onChange={e => setDiseaseForm({ ...diseaseForm, accessory_cids: e.target.value })}
                  placeholder="Ex: M54.4, M51.2"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Opcional. Use vírgula para separar mais de um CID.
                </p>
              </div>
            </FormSection>

            {diseaseError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                {diseaseError}
              </div>
            )}

            <div className={MODAL_FOOTER_CLASS}>
              <button 
                type="button"
                onClick={() => setIsDiseaseModalOpen(false)}
                className={MODAL_CANCEL_BTN_CLASS}
              >
                <X size={16} /> Cancelar
              </button>
              <BtnAcao
                slug="diseases.create"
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
