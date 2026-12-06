'use client'

import React, { useState } from 'react'
import { Modal } from '@/components/Modal'
import { ArrowRightLeft, Calendar, Check, Landmark, TrendingDown, TrendingUp, X } from 'lucide-react'
import { formatCurrencyEditable, getTodayBR } from '@/lib/utils'

export interface NewTransactionData {
  date: string
  amount: number
  type: 'income' | 'expense' | 'transfer'
  account_id: string
  category_id: string
  description: string
  destination_account_id: string
}

const emptyForm = (): NewTransactionData => ({
  date: getTodayBR(),
  amount: 0,
  type: 'expense',
  account_id: '',
  category_id: '',
  description: '',
  destination_account_id: ''
})

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ')
}

/** SYNAPSE form tokens: tiny uppercase labels and inputs with a soft blue focus ring. */
const LABEL = 'mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

const SECTION_ICON =
  'grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

const FormSection = ({
  title,
  icon,
  children,
  compact,
}: {
  title: string
  icon: React.ReactNode
  children: React.ReactNode
  compact?: boolean
}) => (
  <section className="rounded-2xl border border-[#e3e8f2] bg-white p-3 sm:p-3.5">
    <div className={cn('flex items-center gap-2 border-b border-slate-100', compact ? 'mb-2 pb-2' : 'mb-2.5 pb-2')}>
      <span className={SECTION_ICON}>{icon}</span>
      <h4 className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
    </div>
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>{children}</div>
  </section>
)

type Props = {
  isOpen: boolean
  onClose: () => void
  accounts: any[]
  categories: any[]
  onSubmit: (data: NewTransactionData) => void
}

/**
 * Formulário de novo lançamento financeiro.
 *
 * O estado vive aqui (e não na página) para que a digitação não provoque
 * re-render dos gráficos e da tabela de movimentações. A página só recebe
 * os dados no submit e continua responsável pela gravação.
 */
export const NewTransactionModal = React.memo(function NewTransactionModal({
  isOpen,
  onClose,
  accounts,
  categories,
  onSubmit
}: Props) {
  const [formData, setFormData] = useState<NewTransactionData>(emptyForm)
  const [displayAmount, setDisplayAmount] = useState('R$ 0,00')

  const handleClose = () => {
    setFormData(emptyForm())
    setDisplayAmount('R$ 0,00')
    onClose()
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.account_id) {
      alert('Selecione uma conta bancária.')
      return
    }
    onSubmit({ ...formData })
  }

  const typeButton = (type: NewTransactionData['type'], label: string, icon: React.ReactNode, activeClass: string) => (
    <button
      type="button"
      onClick={() => setFormData({ ...formData, type })}
      className={cn(
        'flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-all',
        formData.type === type
          ? activeClass
          : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  )

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Novo Lançamento Financeiro" className="max-w-2xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-3">
        <FormSection title="Tipo de lançamento" icon={<ArrowRightLeft size={14} />} compact>
          <div className="grid grid-cols-3 gap-2">
            {typeButton('income', 'Receita', <TrendingUp size={16} />, 'border-emerald-400 bg-emerald-50 text-emerald-700 shadow-[0_8px_18px_-10px_rgba(16,185,129,.55)]')}
            {typeButton('expense', 'Despesa', <TrendingDown size={16} />, 'border-rose-400 bg-rose-50 text-rose-700 shadow-[0_8px_18px_-10px_rgba(244,63,94,.55)]')}
            {typeButton('transfer', 'Transferência', <ArrowRightLeft size={16} />, 'border-blue-400 bg-blue-50 text-blue-700 shadow-[0_8px_18px_-10px_rgba(37,99,235,.55)]')}
          </div>
        </FormSection>

        <FormSection title="Identificação" icon={<Calendar size={14} />} compact>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
              <label className={LABEL}>Descrição</label>
              <input
                required
                type="text"
                className={INPUT}
                value={formData.description}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                placeholder="Ex: Pagamento Aluguel, Honorários Cliente X"
              />
            </div>
            <div className="min-w-0">
              <label className={LABEL}>Valor</label>
              <input
                required
                type="text"
                inputMode="numeric"
                className={INPUT}
                value={displayAmount}
                onChange={(e) => {
                  const value = e.target.value.replace(/\D/g, '')
                  const numberValue = Number(value) / 100
                  setDisplayAmount(formatCurrencyEditable(numberValue))
                  setFormData({ ...formData, amount: numberValue })
                }}
              />
            </div>
            <div className="min-w-0">
              <label className={LABEL}>Vencimento / Data</label>
              <input
                required
                type="date"
                className={INPUT}
                value={formData.date}
                onChange={e => setFormData({ ...formData, date: e.target.value })}
              />
            </div>
          </div>
        </FormSection>

        <FormSection title="Pagamento" icon={<Landmark size={14} />} compact>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className={LABEL}>
                {formData.type === 'transfer' ? 'Conta de Origem' : 'Conta Bancária'}
              </label>
              <select
                required
                className={INPUT}
                value={formData.account_id}
                onChange={e => setFormData({ ...formData, account_id: e.target.value })}
              >
                <option value="">Selecione...</option>
                {accounts.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>

            {formData.type === 'transfer' ? (
              <div className="min-w-0">
                <label className={LABEL}>Conta de Destino</label>
                <select
                  required
                  className={INPUT}
                  value={formData.destination_account_id}
                  onChange={e => setFormData({ ...formData, destination_account_id: e.target.value })}
                >
                  <option value="">Selecione...</option>
                  {accounts.filter(a => a.id.toString() !== formData.account_id).map(acc => (
                    <option key={acc.id} value={acc.id}>{acc.name}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="min-w-0">
                <label className={LABEL}>Categoria</label>
                <select
                  className={INPUT}
                  value={formData.category_id}
                  onChange={e => setFormData({ ...formData, category_id: e.target.value })}
                >
                  <option value="">Sem categoria</option>
                  {categories.filter(c => c.type === formData.type).map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </FormSection>

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
          >
            <X size={16} />
            Cancelar
          </button>
          <button
            type="submit"
            className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
          >
            <Check size={16} />
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  )
})
