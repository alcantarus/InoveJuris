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
  Stethoscope
} from 'lucide-react'
import { DiseaseSelector } from '@/components/diseases/DiseaseSelector'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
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

/** Labeled row shared by all mobile record cards in this page. */
const CardField = ({ label, children }: { label: string, children: React.ReactNode }) => (
  <div className="min-w-0">
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="min-w-0 mt-1 break-words text-sm text-slate-900">{children}</div>
  </div>
)

const getProductAreaName = (product: Product) => product.law_areas?.name || 'Não definida'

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
      onClick={() => onEdit(product)}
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
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isAreaModalOpen, setIsAreaModalOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [mounted, setMounted] = useState(false)

  const [formData, setFormData] = useState<Partial<Product>>({
    name: '',
    law_area_id: null
  })

  const [areaName, setAreaName] = useState('')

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

    const { data, error } = await supabase
      .from('law_areas')
      .insert([{ name: areaName, created_by: user?.id || null, updated_by: user?.id || null }])
      .select()
    
    if (error) {
      console.error('Error creating law area:', error)
      alert(`Erro ao criar área do direito: ${error.message || error.details || JSON.stringify(error)}`)
    } else {
      if (data) {
        setLawAreas(prev => [...prev, data[0]].sort((a, b) => a.name.localeCompare(b.name)))
        setFormData(prev => ({ ...prev, law_area_id: data[0].id }))
      }
      setIsAreaModalOpen(false)
      setAreaName('')
    }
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
      }
    }
  }

  const filteredProducts = products.filter(p => {
    const term = removeAccents(searchTerm).toLowerCase()
    return removeAccents(p.name?.toLowerCase() || '').includes(term) ||
           removeAccents(p.law_areas?.name?.toLowerCase() || '').includes(term)
  })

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
              onClick={() => window.location.href = '/doencas'}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-600 shadow-sm transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700"
            >
              <Stethoscope size={16} className="text-slate-400" />
              Nova Doença
            </button>
            <BtnAcao
              slug="products.create"
              type="button"
              onClick={() => setIsAreaModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-600 shadow-sm transition-colors hover:border-blue-200 hover:bg-[#f6faff] hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={16} />
              Nova Área
            </BtnAcao>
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
          {[
            { label: 'Total de Produtos', value: products.length, hint: 'cadastrados' },
            { label: 'Áreas do Direito', value: lawAreas.length, hint: 'categorias' },
            { label: 'Resultados da Busca', value: filteredProducts.length, hint: 'filtrados' },
            {
              label: 'Novos (30 dias)',
              value: products.filter(p => p.created_at && (Date.now() - new Date(p.created_at).getTime()) < 30 * 24 * 60 * 60 * 1000).length,
              hint: 'período',
            },
          ].map((kpi) => (
            <div key={kpi.label} className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{kpi.label}</p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">{kpi.value}</p>
              <p className="mt-1 text-[11px] text-slate-400">{kpi.hint}</p>
            </div>
          ))}
        </div>

        {!isSupabaseConfigured && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-800">
            <AlertTriangle className="text-amber-500 shrink-0" size={20} />
            <p className="text-sm">
              <strong>Supabase não configurado:</strong> Configure as variáveis de ambiente no painel do AI Studio para que os dados sejam salvos.
            </p>
          </div>
        )}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
          <input 
            type="text" 
            placeholder="Buscar por nome ou área..." 
            className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all shadow-sm"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/50 border-b border-slate-200 text-sm text-slate-500">
                  <th className="p-4 font-medium">Produto</th>
                  <th className="p-4 font-medium">Área do Direito</th>
                  <th className="p-4 font-medium">Data de Cadastro</th>
                  <th className="p-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((product, index) => (
                  <motion.tr 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    key={product.id} 
                    className={cn("cursor-pointer transition-colors group", selectedProduct?.id === product.id ? "bg-[#eef5ff]" : "hover:bg-slate-50/50")}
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
              <div key={product.id} className="p-4 space-y-3">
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
          </div>

          {filteredProducts.length === 0 && (
            <div className="p-12 text-center">
              <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                <Briefcase className="text-slate-400" size={24} />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">Nenhum produto encontrado</h3>
              <p className="text-slate-500 mt-1">Crie um novo produto ou serviço para começar.</p>
            </div>
          )}
        </div>

        {selectedProduct && (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-5">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900">Detalhe</h3>
                <p className="truncate text-xs text-slate-500">{selectedProduct.name}</p>
              </div>
              <span className="shrink-0 rounded-full bg-[#edf5ff] px-2.5 py-1 text-[10px] font-bold text-[#2563eb]">
                {getProductAreaName(selectedProduct)}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
              <div>
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Produto</p>
                <p className="mt-1 text-[13px] text-slate-800">{selectedProduct.name}</p>
              </div>
              <div>
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Área do Direito</p>
                <p className="mt-1 text-[13px] text-slate-800">{getProductAreaName(selectedProduct)}</p>
              </div>
              <div>
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Data de Cadastro</p>
                <p className="mt-1 text-[13px] text-slate-800">{formatDate(selectedProduct.created_at)}</p>
              </div>
              <div>
                <p className="text-[9.5px] font-bold uppercase tracking-[0.1em] text-slate-400">Identificador</p>
                <p className="mt-1 text-[13px] text-slate-800">#{selectedProduct.id}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-slate-100 p-4">
              <button
                type="button"
                onClick={() => handleOpenModal(selectedProduct)}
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
              <button
                type="button"
                onClick={(e) => { handleDelete(e, selectedProduct.id); setSelectedProduct(null) }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[12px] font-bold text-rose-600 transition-colors hover:bg-rose-100"
              >
                <Trash2 size={13} /> Excluir
              </button>
            </div>
          </div>
        )}

        {/* Modal de Produto */}
        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingProduct ? 'Editar Produto' : 'Novo Produto'}
          className="max-w-xl"
        >
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Nome do Produto</label>
              <input 
                required
                type="text" 
                className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                value={formData.name || ''}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                placeholder="Ex: Salário-Maternidade, Divórcio, etc."
              />
            </div>
            
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Área do Direito</label>
              <select 
                required
                className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                value={formData.law_area_id || ''}
                onChange={e => setFormData({ ...formData, law_area_id: Number(e.target.value) })}
              >
                <option value="">Selecione uma área...</option>
                {lawAreas.map(area => (
                  <option key={area.id} value={area.id}>{area.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Doenças (CIDs)</label>
              <DiseaseSelector 
                selectedDiseases={selectedDiseases}
                onDiseaseSelect={(d) => setSelectedDiseases(prev => [...prev, d])}
                onDiseaseRemove={(id) => setSelectedDiseases(prev => prev.filter(d => d.id !== id))}
              />
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
              <button 
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-medium transition-colors"
              >
                Cancelar
              </button>
              <BtnAcao
                slug={editingProduct ? 'products.update' : 'products.create'}
                type="submit"
                className="px-6 py-2 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {editingProduct ? 'Salvar Alterações' : 'Cadastrar Produto'}
              </BtnAcao>
            </div>
          </form>
        </Modal>

        {/* Modal de Área do Direito */}
        <Modal 
          isOpen={isAreaModalOpen} 
          onClose={() => setIsAreaModalOpen(false)} 
          title="Nova Área do Direito"
          className="max-w-md"
        >
          <form onSubmit={handleCreateArea} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Nome da Área</label>
              <input 
                required
                type="text" 
                className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                value={areaName}
                onChange={e => setAreaName(e.target.value)}
                placeholder="Ex: Previdenciário, Trabalhista..."
              />
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
              <button 
                type="button"
                onClick={() => setIsAreaModalOpen(false)}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-medium transition-colors"
              >
                Cancelar
              </button>
              <BtnAcao
                slug="products.create"
                type="submit"
                className="px-6 py-2 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Cadastrar Área
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}
