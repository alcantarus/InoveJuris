'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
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
  AlertTriangle,
  Scale,
  type LucideIcon,
} from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import { checkFinancialDelete } from '@/lib/financial-delete'
import { parseCategoryTotals } from '@/lib/cashflow-home'
import { useAuth } from '@/lib/auth'
import { formatCurrency, formatDate, getTodayBR, removeAccents } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { BtnAcao } from '@/components/BtnAcao'
import { BTN_ICON, BTN_ICON_DANGER, BTN_PRIMARY, BTN_PRIMARY_FOOTER, BTN_SECONDARY } from '@/lib/button-styles'
import { SynapseSubpageHeader } from '../_components/SynapseSubpageHeader'

interface Category {
  id: number
  name: string
  type: 'income' | 'expense'
}

const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'min-h-[44px] w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
const CARD =
  'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_-18px_rgba(20,35,70,.18)]'
const TOUCH_ICON = 'grid min-h-[44px] lg:min-h-[40px] min-w-[44px] lg:min-w-[40px] place-items-center'

const MODULE_TABS = [
  { href: '/fluxo-caixa', label: 'Visão geral' },
  { href: '/fluxo-caixa/movimentacoes', label: 'Movimentações' },
  { href: '/fluxo-caixa/contas', label: 'Contas' },
  { href: '/fluxo-caixa/categorias', label: 'Categorias' },
]

function ModuleTabs({ active }: { active: string }) {
  return (
    <nav aria-label="Seções do Fluxo de Caixa" className="ij-tabbar -mx-1 overflow-x-auto px-1 pb-1">
      <div className="flex w-max gap-2">
        {MODULE_TABS.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.href === active ? 'page' : undefined}
            className={
              tab.href === active
                ? 'inline-flex min-h-[44px] lg:min-h-[40px] items-center rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
                : 'inline-flex min-h-[44px] lg:min-h-[40px] items-center rounded-full border border-[#e3e8f2] bg-white px-4 text-sm font-semibold text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700'
            }
          >
            {tab.label}
          </Link>
        ))}
      </div>
    </nav>
  )
}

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

function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="p-8 text-center sm:p-10">
      <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-[14px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
        <Tag size={26} />
      </span>
      <h3 className="text-base font-bold text-slate-900">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{description}</p>
      {action}
    </div>
  )
}

/** Primeiro dia do mês atual (AAAA-MM-01), no fuso de Brasília. */
function currentMonthStart(): string {
  return `${getTodayBR().slice(0, 8)}01`
}

export default function CategoriasFinanceirasPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  /** Totais do período por categoria; null quando a RPC não respondeu. */
  const [categoryTotals, setCategoryTotals] = useState<Record<number, number> | null>(null)
  const [totalsError, setTotalsError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [formData, setFormData] = useState({ name: '', type: 'expense' as 'income' | 'expense' })
  const [search, setSearch] = useState('')
  // Totais do mês atual por padrão; o período pode ser ajustado nas datas.
  const [startDate, setStartDate] = useState(currentMonthStart)
  const [endDate, setEndDate] = useState(getTodayBR)

  const visible = isVisible('cashflow_all')
  const isCurrentMonth = startDate === currentMonthStart() && endDate === getTodayBR()

  useEffect(() => {
    const fetchCategoriesAndTotals = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        setLoading(false)
        return
      }
      await awaitSessionReady()
      const organizationId = getSessionOrganizationId()
      if (!organizationId) {
        setLoadError('Organização ativa não identificada na sessão. Saia e entre novamente para ver as categorias.')
        setLoading(false)
        setMounted(true)
        return
      }
      setLoading(true)
      try {
        const { data: categoriesData, error: catError } = await supabase
          .from('financial_categories')
          .select('id, name, type')
          .eq('environment', getAppEnv())
          .eq('organization_id', organizationId)
          .order('name')
        if (catError) throw catError
        setCategories((categoriesData || []) as Category[])
        setLoadError(null)

        // Totais agregados no banco (app_cashflow_category_totals),
        // sem baixar as transações. Sem resposta, mostra "—" em vez
        // de zero fingido.
        const res = await supabase.rpc('app_cashflow_category_totals', {
          p_environment: getAppEnv(),
          p_organization_id: organizationId,
          p_start: startDate || null,
          p_end: endDate || null,
        })
        const totals = res.error ? null : parseCategoryTotals(res.data)
        if (totals) {
          setCategoryTotals(totals)
          setTotalsError(null)
        } else {
          console.error('app_cashflow_category_totals indisponível:', res.error)
          setCategoryTotals(null)
          setTotalsError('Os totais do período não carregaram; as categorias aparecem sem valor até a consulta voltar.')
        }
      } catch (error: any) {
        console.error('Error fetching categories:', error)
        setLoadError(`Não foi possível carregar as categorias: ${error?.message || 'tente novamente.'}`)
      } finally {
        setLoading(false)
        setMounted(true)
      }
    }
    fetchCategoriesAndTotals()
  }, [startDate, endDate])

  const filtered = useMemo(() => {
    const term = removeAccents(search.trim().toLowerCase())
    if (!term) return categories
    return categories.filter((c) => removeAccents(c.name.toLowerCase()).includes(term))
  }, [categories, search])

  const incomeCategories = filtered.filter((c) => c.type === 'income')
  const expenseCategories = filtered.filter((c) => c.type === 'expense')

  const groupTotal = (list: Category[]) =>
    categoryTotals ? list.reduce((sum, c) => sum + (categoryTotals[c.id] || 0), 0) : null
  const incomeTotal = groupTotal(categories.filter((c) => c.type === 'income'))
  const expenseTotal = groupTotal(categories.filter((c) => c.type === 'expense'))

  if (!mounted) return null

  const handleOpenModal = (category?: Category) => {
    if (category) {
      setEditingCategory(category)
      setFormData({ name: category.name, type: category.type })
    } else {
      setEditingCategory(null)
      setFormData({ name: '', type: 'expense' })
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      alert('Não foi possível salvar a categoria: organização ativa não identificada na sessão. Nada foi alterado.')
      return
    }
    setSaving(true)
    try {
      if (editingCategory) {
        const { data, error } = await supabase
          .from('financial_categories')
          .update({ name: formData.name.trim(), type: formData.type, updated_by: user?.id || null })
          .eq('id', editingCategory.id)
          .eq('environment', getAppEnv())
          .eq('organization_id', organizationId)
          .select('id, name, type')
        if (error) throw error
        if (!data || data.length !== 1) {
          alert('Não foi possível atualizar a categoria: o registro não foi encontrado neste ambiente e organização. Nada foi alterado.')
          return
        }
        setCategories((prev) =>
          prev
            .map((c) => (c.id === editingCategory.id ? (data[0] as Category) : c))
            .sort((a, b) => a.name.localeCompare(b.name)),
        )
        setIsModalOpen(false)
      } else {
        const { data, error } = await supabase
          .from('financial_categories')
          .insert([
            {
              name: formData.name.trim(),
              type: formData.type,
              environment: getAppEnv(),
              organization_id: organizationId,
              created_by: user?.id || null,
            },
          ])
          .select('id, name, type')
        if (error) throw error
        if (!data || data.length !== 1) {
          alert('A categoria não foi criada: o banco não confirmou o registro. Nada foi alterado.')
          return
        }
        setCategories((prev) => [...prev, data[0] as Category].sort((a, b) => a.name.localeCompare(b.name)))
        setIsModalOpen(false)
      }
    } catch (error: any) {
      console.error('Error saving category:', error)
      alert(`Erro ao salvar a categoria: ${error?.message || 'tente novamente.'}`)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (category: Category) => {
    if (!window.confirm(`Tem certeza que deseja excluir a categoria "${category.name}"?`)) return
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      alert('Não foi possível excluir a categoria: organização ativa não identificada na sessão. Nada foi alterado.')
      return
    }
    const result = await supabase
      .from('financial_categories')
      .delete()
      .eq('id', category.id)
      .eq('environment', getAppEnv())
      .eq('organization_id', organizationId)
      .select('id')
    const check = checkFinancialDelete(result, 'a categoria')
    if (!check.ok) {
      console.error('Error deleting category:', result.error)
      alert(check.error)
    } else {
      setCategories((prev) => prev.filter((c) => c.id !== category.id))
    }
  }

  const renderGroup = (
    title: string,
    list: Category[],
    allOfType: number,
    tone: 'income' | 'expense',
  ) => {
    const Icon = tone === 'income' ? TrendingUp : TrendingDown
    const total = groupTotal(list)
    return (
      <section className={CARD}>
        <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4 sm:p-5">
          <div
            className={`grid h-10 w-10 place-items-center rounded-[10px] ${
              tone === 'income' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
            }`}
          >
            <Icon size={19} />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold tracking-tight text-[#16263f]">{title}</h3>
            <p className="text-[11px] text-slate-400">
              {search.trim() ? `${list.length} de ${allOfType} categorias` : `${allOfType} categorias`}
            </p>
          </div>
          <div className="ml-auto min-w-0 text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              {isCurrentMonth ? 'Total do mês' : 'Total do período'}
            </p>
            <p className={`break-words text-base font-extrabold sm:text-lg ${tone === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>
              {total === null ? '—' : formatCurrency(total, visible)}
            </p>
          </div>
        </div>

        {list.length === 0 ? (
          search.trim() ? (
            <EmptyState
              title="Nada encontrado nesta lista"
              description={`Nenhuma categoria ${tone === 'income' ? 'de receita' : 'de despesa'} combina com "${search.trim()}".`}
              action={
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="mt-5 inline-flex min-h-[44px] lg:min-h-[40px] items-center rounded-xl border border-blue-200 bg-[#f6faff] px-4 text-sm font-bold text-blue-700 transition-colors hover:bg-[#edf5ff]"
                >
                  Limpar busca
                </button>
              }
            />
          ) : (
            <EmptyState
              title={tone === 'income' ? 'Nenhuma categoria de receita' : 'Nenhuma categoria de despesa'}
              description={
                tone === 'income'
                  ? 'Crie categorias como honorários e reembolsos para saber de onde vem o dinheiro.'
                  : 'Crie categorias como aluguel e folha para saber para onde vai o dinheiro.'
              }
              action={
                <BtnAcao
                  slug="cashflow.create"
                  type="button"
                  onClick={() => {
                    setEditingCategory(null)
                    setFormData({ name: '', type: tone })
                    setIsModalOpen(true)
                  }}
                  className={`mt-5 ${BTN_PRIMARY} min-h-[44px] w-full justify-center sm:w-auto lg:min-h-0`}
                >
                  <Plus size={18} />
                  Nova categoria
                </BtnAcao>
              }
            />
          )
        ) : (
          <div className="divide-y divide-slate-100">
            {list.map((category) => {
              const value = categoryTotals ? categoryTotals[category.id] || 0 : null
              const share = value !== null && total && total > 0 ? Math.min(100, (value / total) * 100) : 0
              return (
                <div key={category.id} className="p-4 transition-colors hover:bg-[#f9fbfe] sm:px-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag size={16} className="shrink-0 text-slate-400" />
                    <span className="min-w-0 flex-1 break-words font-semibold text-slate-700">{category.name}</span>
                    <span
                      className={`shrink-0 text-sm font-bold ${tone === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}
                    >
                      {value === null ? '—' : formatCurrency(value, visible)}
                    </span>
                    <div className="ml-auto flex shrink-0 items-center sm:ml-0">
                      <Link
                        href={`/fluxo-caixa/movimentacoes?categoryId=${category.id}&startDate=${startDate}&endDate=${endDate}`}
                        className={`${BTN_ICON} ${TOUCH_ICON}`}
                        title="Ver movimentações da categoria"
                        aria-label={`Ver movimentações de ${category.name}`}
                      >
                        <FileText size={16} />
                      </Link>
                      <BtnAcao
                        slug="cashflow.update"
                        type="button"
                        onClick={() => handleOpenModal(category)}
                        className={`${BTN_ICON} ${TOUCH_ICON}`}
                        title="Editar categoria"
                        aria-label={`Editar categoria ${category.name}`}
                      >
                        <Edit2 size={16} />
                      </BtnAcao>
                      <BtnAcao
                        slug="cashflow.delete"
                        type="button"
                        onClick={() => handleDelete(category)}
                        className={`${BTN_ICON_DANGER} ${TOUCH_ICON}`}
                        title="Excluir categoria"
                        aria-label={`Excluir categoria ${category.name}`}
                      >
                        <Trash2 size={16} />
                      </BtnAcao>
                    </div>
                  </div>
                  {value !== null && total !== null && total > 0 && (
                    <div className="mt-2 flex items-center gap-2 pl-6">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${tone === 'income' ? 'bg-emerald-500' : 'bg-rose-500'}`}
                          style={{ width: `${share}%` }}
                        />
                      </div>
                      <span className="shrink-0 text-[11px] font-medium text-slate-400">
                        {share.toFixed(1).replace('.', ',')}% do grupo
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    )
  }

  const periodLabel = isCurrentMonth
    ? 'mês atual'
    : `${startDate ? formatDate(startDate) : 'início'} a ${endDate ? formatDate(endDate) : 'hoje'}`

  return (
    <DashboardLayout>
      <div className="space-y-5">
        <SynapseSubpageHeader
          page="Categorias"
          title="Categorias Financeiras"
          description="Classifique suas receitas e despesas para relatórios precisos."
          icon={Tag}
          action={
            <button
              onClick={() => toggleVisibility('cashflow_all')}
              className={`${BTN_ICON} ${TOUCH_ICON}`}
              title={visible ? 'Ocultar valores' : 'Mostrar valores'}
              aria-label={visible ? 'Ocultar valores' : 'Mostrar valores'}
            >
              {visible ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
          }
          actions={
            <BtnAcao slug="cashflow.create" type="button" onClick={() => handleOpenModal()} className={`${BTN_PRIMARY} min-h-[44px] w-full justify-center sm:w-auto lg:min-h-0`}>
              <Plus size={18} />
              Nova Categoria
            </BtnAcao>
          }
        />

        <ModuleTabs active="/fluxo-caixa/categorias" />

        {/* Resumo do período (totais da RPC, somados por tipo) */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3 min-[560px]:grid-cols-3">
          {[
            {
              label: `Receitas · ${periodLabel}`,
              value: incomeTotal,
              icon: TrendingUp,
              tile: 'bg-emerald-50 text-emerald-600',
              text: 'text-emerald-600',
            },
            {
              label: `Despesas · ${periodLabel}`,
              value: expenseTotal,
              icon: TrendingDown,
              tile: 'bg-rose-50 text-rose-600',
              text: 'text-rose-600',
            },
            {
              label: `Resultado · ${periodLabel}`,
              value: incomeTotal === null || expenseTotal === null ? null : incomeTotal - expenseTotal,
              icon: Scale,
              tile: 'bg-[#edf5ff] text-blue-600',
              text: 'text-[#16263f]',
            },
          ].map((card) => (
            <section key={card.label} className={`${CARD} p-3 sm:p-4 ${card.label.startsWith('Resultado') ? 'col-span-2 min-[560px]:col-span-1' : ''}`}>
              <span className="absolute left-5 right-5 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
              <div className="flex items-center gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] ${card.tile}`}>
                  <card.icon size={19} />
                </span>
                <p className="min-w-0 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{card.label}</p>
              </div>
              <p className={`mt-2 break-words text-[15px] font-extrabold sm:mt-3 sm:text-2xl tracking-tight sm:text-2xl ${card.text}`}>
                {loading || card.value === null ? '—' : formatCurrency(card.value, visible)}
              </p>
            </section>
          ))}
        </div>

        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <label className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 focus-within:border-blue-400 focus-within:ring-4 focus-within:ring-blue-500/10">
            <Search size={17} className="shrink-0 text-slate-400" />
            <input
              type="search"
              className="w-full min-w-0 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
              placeholder="Buscar categoria pelo nome"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Buscar categoria pelo nome"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className={`${BTN_ICON} grid min-h-[44px] lg:min-h-[40px] min-w-[44px] lg:min-w-[40px] shrink-0 place-items-center`}
                aria-label="Limpar busca"
              >
                <X size={16} />
              </button>
            )}
          </label>
          <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:w-auto">
            <label className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2">
              <span className="text-xs font-medium text-slate-500">De:</span>
              <input
                type="date"
                className="w-full min-w-0 bg-transparent text-sm text-slate-700 outline-none"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
            <label className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2">
              <span className="text-xs font-medium text-slate-500">Até:</span>
              <input
                type="date"
                className="w-full min-w-0 bg-transparent text-sm text-slate-700 outline-none"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </label>
          </div>
          {!isCurrentMonth && (
            <button
              type="button"
              onClick={() => {
                setStartDate(currentMonthStart())
                setEndDate(getTodayBR())
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-[#f6faff] px-4 text-sm font-bold text-blue-700 transition-colors hover:bg-[#edf5ff]"
            >
              Voltar ao mês atual
            </button>
          )}
        </div>

        {totalsError && (
          <div className="flex items-center gap-3 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertTriangle size={18} className="shrink-0 text-amber-600" />
            <p>{totalsError}</p>
          </div>
        )}

        {loadError ? (
          <section className={CARD}>
            <EmptyState title="As categorias não carregaram" description={loadError} />
          </section>
        ) : loading ? (
          <p className="py-10 text-center text-sm text-slate-500">Carregando categorias…</p>
        ) : categories.length === 0 ? (
          <section className={CARD}>
            <EmptyState
              title="Nenhuma categoria cadastrada"
              description="Crie categorias de receita e despesa para classificar as movimentações e enxergar os totais do mês."
              action={
                <BtnAcao slug="cashflow.create" type="button" onClick={() => handleOpenModal()} className={`mt-5 ${BTN_PRIMARY} min-h-[44px] w-full justify-center sm:w-auto lg:min-h-0`}>
                  <Plus size={18} />
                  Criar primeira categoria
                </BtnAcao>
              }
            />
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {renderGroup(
              'Categorias de Receita',
              incomeCategories,
              categories.filter((c) => c.type === 'income').length,
              'income',
            )}
            {renderGroup(
              'Categorias de Despesa',
              expenseCategories,
              categories.filter((c) => c.type === 'expense').length,
              'expense',
            )}
          </div>
        )}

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
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ex: Aluguel, Honorários, Marketing"
                />
              </div>

              <div>
                <label className={SYNAPSE_LABEL}>Tipo</label>
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, type: 'income' })}
                    aria-pressed={formData.type === 'income'}
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition-all ${
                      formData.type === 'income'
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                        : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <TrendingUp size={18} />
                    Receita
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, type: 'expense' })}
                    aria-pressed={formData.type === 'expense'}
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold transition-all ${
                      formData.type === 'expense'
                        ? 'border-rose-400 bg-rose-50 text-rose-700'
                        : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <TrendingDown size={18} />
                    Despesa
                  </button>
                </div>
              </div>
            </FormSection>

            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
              <button type="button" onClick={() => setIsModalOpen(false)} className={`${BTN_SECONDARY} min-h-[44px] sm:min-h-0`}>
                <X size={16} />
                Cancelar
              </button>
              <BtnAcao
                slug={editingCategory ? 'cashflow.update' : 'cashflow.create'}
                type="submit"
                disabled={saving}
                className={`${BTN_PRIMARY_FOOTER} min-h-[44px] sm:min-h-0`}
              >
                <Check size={16} />
                {saving ? 'Salvando…' : 'Salvar'}
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}
