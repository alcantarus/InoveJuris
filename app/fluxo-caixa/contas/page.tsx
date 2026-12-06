'use client'

import React, { useState, useEffect } from 'react'
import DashboardLayout from '../../dashboard-layout'
import { 
  Plus, 
  CreditCard, 
  Trash2, 
  Edit2, 
  Search,
  AlertTriangle,
  Wallet,
  Eye,
  EyeOff,
  Check,
  X,
  Landmark,
  type LucideIcon
} from 'lucide-react'
import { motion } from 'motion/react'
import { Modal } from '@/components/Modal'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatCurrency, formatDate, getTodayBR } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { BtnAcao } from '@/components/BtnAcao'
import { SynapseSubpageHeader } from '../_components/SynapseSubpageHeader'

interface BankAccount {
  id: number
  name: string
  type: string
  initial_balance: number
  current_balance: number
  created_at: string
  previous_balance?: number
  period_income?: number
  period_expense?: number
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

export default function ContasBancariasPage() {
  const { isVisible, toggleVisibility } = usePrivacy()
  const { user } = useAuth()
  const [mounted, setMounted] = useState(false)
  const [accounts, setAccounts] = useState<BankAccount[]>([])
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    type: 'Corrente',
    initial_balance: 0
  })

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchAccounts = async () => {
      if (!isSupabaseConfigured) {
        setMounted(true)
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        // 1. Fetch Accounts
        const { data: accountsData, error: accError } = await supabase
          .from('bank_accounts')
          .select('*')
          .order('name')
        
        if (accError) throw accError

        // 2. If date filter is applied, calculate balance based on transactions
        if (startDate || endDate) {
          const effectiveEndDate = endDate || getTodayBR()
          
          const { data: allHistory, error: histError } = await supabase
            .from('financial_transactions')
            .select('account_id, amount, type, destination_account_id, date')
            .lte('date', effectiveEndDate)
            
          if (histError) throw histError

          const accountsWithHistory = (accountsData || []).map((acc: BankAccount) => {
            let balance = acc.initial_balance || 0
            let previousBalance = acc.initial_balance || 0
            let periodIncome = 0
            let periodExpense = 0
            
            allHistory?.forEach((t: any) => {
              const isBeforeStart = startDate ? t.date < startDate : false
              const isInPeriod = (!startDate || t.date >= startDate) && t.date <= effectiveEndDate

              // Calculate logic for this transaction
              let amountChange = 0
              let isIncome = false
              
              if (t.account_id === acc.id) {
                if (t.type === 'income') { amountChange += t.amount; isIncome = true; }
                if (t.type === 'expense') { amountChange -= t.amount; }
                if (t.type === 'transfer') { amountChange -= t.amount; }
              }
              if (t.destination_account_id === acc.id && t.type === 'transfer') {
                amountChange += t.amount; isIncome = true;
              }

              // Apply to balances
              balance += amountChange
              
              if (isBeforeStart) {
                previousBalance += amountChange
              }
              
              if (isInPeriod) {
                if (amountChange > 0) periodIncome += amountChange
                if (amountChange < 0) periodExpense += Math.abs(amountChange)
              }
            })
            
            return { 
              ...acc, 
              current_balance: balance,
              previous_balance: previousBalance,
              period_income: periodIncome,
              period_expense: periodExpense
            }
          })
          
          setAccounts(accountsWithHistory)
        } else {
          setAccounts(accountsData || [])
        }
      } catch (error) {
        console.error('Error fetching accounts:', error)
      } finally {
        setLoading(false)
        setMounted(true)
      }
    }

    fetchAccounts()
  }, [startDate, endDate])

  if (!mounted) return null

  const handleOpenModal = (account?: BankAccount) => {
    if (account) {
      setEditingAccount(account)
      setFormData({
        name: account.name,
        type: account.type,
        initial_balance: account.initial_balance
      })
    } else {
      setEditingAccount(null)
      setFormData({
        name: '',
        type: 'Corrente',
        initial_balance: 0
      })
    }
    setIsModalOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (editingAccount) {
      const { error } = await supabase
        .from('bank_accounts')
        .update({ 
          name: formData.name, 
          type: formData.type,
          // Note: initial_balance usually shouldn't be changed after creation if it affects current_balance logic
          // but for simplicity here we just update it
        })
        .eq('id', editingAccount.id)
      
      if (error) {
        console.error('Error updating account:', error)
        alert('Erro ao atualizar conta.')
      } else {
        setAccounts(prev => prev.map(a => a.id === editingAccount.id ? { ...a, ...formData } : a))
        setIsModalOpen(false)
      }
    } else {
      const { data, error } = await supabase
        .from('bank_accounts')
        .insert([{ 
          ...formData, 
          current_balance: formData.initial_balance,
          created_by: user?.id || null 
        }])
        .select()
      
      if (error) {
        console.error('Error creating account:', error)
        alert(`Erro ao criar conta: ${error.message || error.details || JSON.stringify(error)}`)
      } else {
        if (data) setAccounts(prev => [...prev, data[0]])
        setIsModalOpen(false)
      }
    }
  }

  const handleDelete = async (id: number) => {
    if (window.confirm('Tem certeza que deseja excluir esta conta? Todas as movimentações vinculadas serão afetadas.')) {
      const { error } = await supabase
        .from('bank_accounts')
        .delete()
        .eq('id', id)
      
      if (error) {
        console.error('Error deleting account:', error)
        alert('Erro ao excluir conta.')
      } else {
        setAccounts(prev => prev.filter(a => a.id !== id))
      }
    }
  }

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <SynapseSubpageHeader
          page="Contas"
          title="Contas Bancárias"
          description="Gerencie suas contas, caixas e carteiras."
          icon={Wallet}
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
              Nova Conta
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

        {(startDate || endDate) ? (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-center gap-3 text-blue-800 text-sm">
            <AlertTriangle size={18} className="text-blue-600" />
            <p>
              Visualizando extrato {startDate ? `de ${formatDate(startDate)}` : ''} {endDate ? `até ${formatDate(endDate)}` : ''}. 
              Movimentações fora deste período não estão incluídas no cálculo de entradas/saídas.
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {accounts.map((account) => (
            <motion.div 
              key={account.id}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:shadow-md"
            >
              <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
              <div className="flex items-start justify-between mb-4">
                <div className="grid h-11 w-11 place-items-center rounded-[10px] bg-blue-50 text-blue-600">
                  <Wallet size={22} />
                </div>
                <div className="flex items-center gap-1 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                  <BtnAcao
                    slug="cashflow.update"
                    type="button"
                    onClick={() => handleOpenModal(account)}
                    className="p-2 text-slate-600 md:text-slate-400 hover:text-blue-600 hover:bg-blue-50 bg-slate-50 md:bg-transparent rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Editar Conta"
                  >
                    <Edit2 size={16} />
                  </BtnAcao>
                  <BtnAcao
                    slug="cashflow.delete"
                    type="button"
                    onClick={() => handleDelete(account.id)}
                    className="p-2 text-slate-600 md:text-slate-400 hover:text-rose-600 hover:bg-rose-50 bg-slate-50 md:bg-transparent rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Excluir Conta"
                  >
                    <Trash2 size={16} />
                  </BtnAcao>
                </div>
              </div>
              
              <div>
                <h3 className="text-lg font-bold text-slate-900">{account.name}</h3>
                <p className="text-sm text-slate-500 uppercase font-medium tracking-wider">{account.type}</p>
              </div>

              <div className="mt-6 pt-6 border-t border-slate-100 space-y-2">
                {(startDate && endDate) ? (
                   <>
                     <div className="flex justify-between text-xs">
                        <span className="text-slate-500">Saldo Anterior:</span>
                        <span className="font-medium">{formatCurrency(account.previous_balance || 0, isVisible('cashflow_all'))}</span>
                     </div>
                     <div className="flex justify-between text-xs">
                        <span className="text-emerald-600">Entradas:</span>
                        <span className="font-medium text-emerald-600">+{formatCurrency(account.period_income || 0, isVisible('cashflow_all'))}</span>
                     </div>
                     <div className="flex justify-between text-xs">
                        <span className="text-rose-600">Saídas:</span>
                        <span className="font-medium text-rose-600">-{formatCurrency(account.period_expense || 0, isVisible('cashflow_all'))}</span>
                     </div>
                     <div className="pt-2 border-t border-slate-50 flex justify-between items-end">
                        <span className="text-xs text-slate-400 font-medium uppercase">Saldo Final</span>
                        <span className="text-xl font-bold text-slate-900">{formatCurrency(account.current_balance, isVisible('cashflow_all'))}</span>
                     </div>
                   </>
                ) : (
                    <>
                        <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">Saldo Atual</p>
                        <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
                        {formatCurrency(account.current_balance, isVisible('cashflow_all'))}
                        </p>
                    </>
                )}
              </div>
            </motion.div>
          ))}

          {accounts.length === 0 && (
            <div className="md:col-span-2 lg:col-span-3 p-12 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl text-center">
              <CreditCard className="mx-auto text-slate-300 mb-4" size={48} />
              <h3 className="text-lg font-semibold text-slate-900">Nenhuma conta cadastrada</h3>
              <p className="text-slate-500 mt-1">Cadastre sua primeira conta bancária ou caixa para começar.</p>
              <button 
                onClick={() => handleOpenModal()}
                className="mt-6 inline-flex items-center gap-2 text-blue-600 font-semibold hover:text-blue-700"
              >
                <Plus size={20} />
                Cadastrar agora
              </button>
            </div>
          )}
        </div>

        <Modal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          title={editingAccount ? 'Editar Conta' : 'Nova Conta Bancária'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <FormSection title="Dados da conta" icon={Landmark}>
              <div>
                <label className={SYNAPSE_LABEL}>Nome da Conta / Banco</label>
                <input 
                  required
                  type="text" 
                  className={SYNAPSE_INPUT}
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Ex: Itaú, Caixa, Pix, Dinheiro"
                />
              </div>

              <div>
                <label className={SYNAPSE_LABEL}>Tipo de Conta</label>
                <select 
                  className={SYNAPSE_INPUT}
                  value={formData.type}
                  onChange={e => setFormData({ ...formData, type: e.target.value })}
                >
                  <option>Corrente</option>
                  <option>Poupança</option>
                  <option>Investimento</option>
                  <option>Caixa Interno</option>
                  <option>Outros</option>
                </select>
              </div>

              {!editingAccount && (
                <div>
                  <label className={SYNAPSE_LABEL}>Saldo Inicial</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-medium">R$</span>
                    <input 
                      required
                      type="number" 
                      step="0.01"
                      className={`${SYNAPSE_INPUT} pl-12`}
                      value={formData.initial_balance}
                      onChange={e => setFormData({ ...formData, initial_balance: Number(e.target.value) })}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-400">Este valor será o saldo de abertura da conta.</p>
                </div>
              )}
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
                slug={editingAccount ? 'cashflow.update' : 'cashflow.create'}
                type="submit"
                className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
              >
                <Check size={16} />
                {editingAccount ? 'Salvar' : 'Criar Conta'}
              </BtnAcao>
            </div>
          </form>
        </Modal>
      </div>
    </DashboardLayout>
  )
}
