'use client'

import React, { useState, useEffect } from 'react'
import DashboardLayout from '../../dashboard-layout'
import { 
  Plus, 
  Tag, 
  Trash2, 
  Edit2, 
  TrendingUp,
  TrendingDown,
  Search,
  FileText,
  Eye,
  EyeOff,
  Check,
  X,
  type LucideIcon
} from 'lucide-react'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatCurrency } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import Link from 'next/link'
import { BtnAcao } from '@/components/BtnAcao'
import { SynapseSubpageHeader } from '../_components/SynapseSubpageHeader'

interface Category {
  id: number
  name: string
  type: 'income' | 'expense'
}

// Padrão visual SYNAPSE dos formulários de cadastro: labels em caixa alta,
// seções em card com ícone em chip gradiente e rodapé fixo de ações.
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

export default function CategoriasFinanceirasPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    type: 'expense' as 'income' | 'expense'
  })

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [categoryTotals, setCategoryTotals] = useState<Record<number, number>>({})

  useEffect(() => {
    const fetchCategoriesAndTotals = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        return
      }

      // 1. Fetch Categories
      const { data: categoriesData, error: catError } = await supabase
        .from('financial_categories')
        .select('*')
        .order('name')
      
      if (catError) {
        console.error('Error fetching categories:', catError)
      } else {
        setCategories(categoriesData || [])
      }

      // 2. Fetch Transactions for Totals
      let query = supabase.from('financial_transactions').select('category_id, amount, type')
      
      if (startDate) query = query.gte('date', startDate)
      if (endDate) query = query.lte('date', endDate)
      
      const { data: transactions, error: transError } = await query

      if (!transError && transactions) {
        const totals: Record<number, number> = {}
        transactions.forEach((t: any) => {
          if (t.category_id) {
            totals[t.category_id] = (totals[t.category_id] || 0) + t.amount
          }
        })
        setCategoryTotals(totals)
      }

      setMounted(true)
    }

    fetchCategoriesAndTotals()
  }, [startDate, endDate])

  if (!mounted) return null

  const handleOpenModal = (category?: Category) => {
    if (category) {
      setEditingCategory(category)
      setFormData({
        name: category.name,
        type: category.type
      })
    } else {
      setEditingCategory(null)
      setFormData({
        name: '',
        type: 'expense'
      })
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (editingCategory) {
      const { error } = await supabase
        .from('financial_categories')
        .update({ ...formData, updated_by: user?.id || null })
        .eq('id', editingCategory.id)
      
      if (error) {
        console.error('Error updating category:', error)
        alert('Erro ao atualizar categoria.')
      } else {
        setCategories(prev => prev.map(c => c.id === editingCategory.id ? { ...c, ...formData } : c))
        setIsModalOpen(false)
      }
    } else {
      const { data, error } = await supabase
        .from('financial_categories')
        .insert([{ ...formData, created_by: user?.id || null }])
        .select()
      
      if (error) {
        console.error('Error creating category:', error)
        alert(`Erro ao criar categoria: ${error.message}. Verifique se a tabela 'financial_categories' existe no seu Supabase.`)
      } else {
        if (data) setCategories(prev => [...prev, data[0]])
        setIsModalOpen(false)
      }
    }
  }

  const handleDelete = async (id: number) => {
    if (window.confirm('Tem certeza que deseja excluir esta categoria?')) {
      const { error } = await supabase
        .from('financial_categories')
        .delete()
        .eq('id', id)
      
      if (error) {
        console.error('Error deleting category:', error)
        alert('Erro ao excluir categoria.')
      } else {
        setCategories(prev => prev.filter(c => c.id !== id))
      }
    }
  }

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <SynapseSubpageHeader
          page="Categorias"
          title="Categorias Financeiras"
          description="Classifique suas receitas e despesas para relatórios precisos."
          icon={Tag}
          action={
            <button
              onClick={() => toggleVisibility('cashflow_all')}
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              title={isVisible('cashflow_all') ? "Ocultar valores" : "Mostrar valores"}
            >
              {isVisible('cashflow_all') ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
          }
          actions={
            <BtnAcao
              slug="cashflow.create"
              type="button"
              onClick={() => handleOpenModal()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={18} />
              Nova Categoria
            </BtnAcao>
          }
        />

        <div className="flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
              <span className="text-xs text-slate-500 font-medium">De:</span>
              <input 
                type="date"
                className="bg-transparent text-sm outline-none text-slate-700"
                value={startDate}
                onChange={e => setStartDate(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
              <span className="text-xs text-slate-500 font-medium">Até:</span>
              <input 
                type="date"
                className="bg-transparent text-sm outline-none text-slate-700"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Income Categories */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-slate-100 p-5">
              <div className="grid h-9 w-9 place-items-center rounded-[10px] bg-emerald-50 text-emerald-600">
                <TrendingUp size={18} />
              </div>
              <h3 className="text-base font-bold text-slate-900">Categorias de Receita</h3>
              <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
                {categories.filter(c => c.type === 'income').length}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {categories.filter(c => c.type === 'income').map(category => (
                <div key={category.id} className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors group">
                  <div className="flex min-w-0 items-center gap-3">
                    <Tag size={16} className="shrink-0 text-slate-400" />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-semibold text-slate-700">{category.name}</span>
                      {(startDate || endDate) && (
                        <span className="text-xs text-emerald-600 font-medium">
                          {formatCurrency(categoryTotals[category.id] || 0, isVisible('cashflow_all'))}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                    <Link 
                      href={`/fluxo-caixa/movimentacoes?categoryId=${category.id}&startDate=${startDate}&endDate=${endDate}`}
                      className="p-2 text-slate-600 md:text-slate-400 hover:text-emerald-600 bg-slate-50 md:bg-transparent rounded-lg"
                      title="Ver Extrato"
                    >
                      <FileText size={16} />
                    </Link>
                    <BtnAcao slug="cashflow.update" type="button" onClick={() => handleOpenModal(category)} className="p-2 text-slate-600 md:text-slate-400 hover:text-blue-600 bg-slate-50 md:bg-transparent rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"><Edit2 size={16} /></BtnAcao>
                    <BtnAcao slug="cashflow.delete" type="button" onClick={() => handleDelete(category.id)} className="p-2 text-slate-600 md:text-slate-400 hover:text-rose-600 bg-slate-50 md:bg-transparent rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"><Trash2 size={16} /></BtnAcao>
                  </div>
                </div>
              ))}
              {categories.filter(c => c.type === 'income').length === 0 && (
                <div className="p-8 text-center text-slate-400 italic text-sm">Nenhuma categoria de receita.</div>
              )}
            </div>
          </div>

          {/* Expense Categories */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-slate-100 p-5">
              <div className="grid h-9 w-9 place-items-center rounded-[10px] bg-rose-50 text-rose-600">
                <TrendingDown size={18} />
              </div>
              <h3 className="text-base font-bold text-slate-900">Categorias de Despesa</h3>
              <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
                {categories.filter(c => c.type === 'expense').length}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {categories.filter(c => c.type === 'expense').map(category => (
                <div key={category.id} className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors group">
                  <div className="flex min-w-0 items-center gap-3">
                    <Tag size={16} className="shrink-0 text-slate-400" />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-semibold text-slate-700">{category.name}</span>
                      {(startDate || endDate) && (
                        <span className="text-xs text-rose-600 font-medium">
                          {formatCurrency(categoryTotals[category.id] || 0, isVisible('cashflow_all'))}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                    <Link 
                      href={`/fluxo-caixa/movimentacoes?categoryId=${category.id}&startDate=${startDate}&endDate=${endDate}`}
                      className="p-2 text-slate-600 md:text-slate-400 hover:text-emerald-600 bg-slate-50 md:bg-transparent rounded-lg"
                      title="Ver Extrato"
                    >
                      <FileText size={16} />
                    </Link>
                    <BtnAcao slug="cashflow.update" type="button" onClick={() => handleOpenModal(category)} className="p-2 text-slate-600 md:text-slate-400 hover:text-blue-600 bg-slate-50 md:bg-transparent rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"><Edit2 size={16} /></BtnAcao>
                    <BtnAcao slug="cashflow.delete" type="button" onClick={() => handleDelete(category.id)} className="p-2 text-slate-600 md:text-slate-400 hover:text-rose-600 bg-slate-50 md:bg-transparent rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"><Trash2 size={16} /></BtnAcao>
                  </div>
                </div>
              ))}
              {categories.filter(c => c.type === 'expense').length === 0 && (
                <div className="p-8 text-center text-slate-400 italic text-sm">Nenhuma categoria de despesa.</div>
              )}
            </div>
          </div>
        </div>

        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingCategory ? 'Editar Categoria' : 'Nova Categoria'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <FormSection title="Dados da categoria" icon={Tag}>
              <div>
                <label className={SYNAPSE_LABEL}>Nome da Categoria</label>
                <input 
                  required
                  type="text" 
                  className={SYNAPSE_INPUT}
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ex: Aluguel, Honorários, Marketing"
                />
              </div>

              <div>
                <label className={SYNAPSE_LABEL}>Tipo</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, type: 'income' })}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition-all",
                      formData.type === 'income' 
                        ? "border-emerald-400 bg-emerald-50 text-emerald-700 shadow-[0_8px_18px_-10px_rgba(16,185,129,.55)]" 
                        : "border-[#e3e8f2] bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50"
                    )}
                  >
                    <TrendingUp size={18} />
                    Receita
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, type: 'expense' })}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition-all",
                      formData.type === 'expense' 
                        ? "border-rose-400 bg-rose-50 text-rose-700 shadow-[0_8px_18px_-10px_rgba(244,63,94,.55)]" 
                        : "border-[#e3e8f2] bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50"
                    )}
                  >
                    <TrendingDown size={18} />
                    Despesa
                  </button>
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
                slug={editingCategory ? 'cashflow.update' : 'cashflow.create'}
                type="submit"
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                {editingCategory ? 'Salvar' : 'Criar Categoria'}
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ')
}
