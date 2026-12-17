'use client'

import React, { useEffect, useState } from 'react'
import { BtnAcao } from '@/components/BtnAcao'
import { Modal } from '@/components/Modal'
import { ArrowRightLeft, Calendar, CalendarClock, Check, Landmark, TrendingDown, TrendingUp, X } from 'lucide-react'
import { formatCurrencyEditable, formatDate, getTodayBR } from '@/lib/utils'
import { BTN_PRIMARY_FOOTER, BTN_SECONDARY } from '@/lib/button-styles'

export interface NewTransactionData {
  date: string
  amount: number
  type: 'income' | 'expense' | 'transfer'
  account_id: string
  category_id: string
  description: string
  destination_account_id: string
}

const emptyForm = (type: NewTransactionData['type']): NewTransactionData => ({
  date: getTodayBR(),
  amount: 0,
  type,
  account_id: '',
  category_id: '',
  description: '',
  destination_account_id: ''
})

/** Soma dias a uma data ISO (yyyy-mm-dd) sem depender do fuso do navegador. */
function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return date.toISOString().slice(0, 10)
}

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ')
}

/** SYNAPSE form tokens: tiny uppercase labels and inputs with a soft blue focus ring. */
const LABEL = 'mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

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
  <section className="rounded-[18px] border border-[#e3e8f2] bg-white p-3 sm:p-3.5">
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
  /** Tipo já escolhido ao abrir (botões Nova entrada/Nova saída e ?novo=entrada|saida). */
  initialType?: NewTransactionData['type']
  /** Verdadeiro enquanto a página grava: trava o submit para não lançar duas vezes. */
  isSubmitting?: boolean
}

/**
 * Formulário de novo lançamento financeiro.
 *
 * O estado vive aqui (e não na página) para que a digitação não provoque
 * re-render dos gráficos e da tabela de movimentações. A página só recebe
 * os dados no submit e continua responsável pela gravação.
 *
 * Poucos toques: abre já no tipo escolhido, com a data de hoje e, quando só
 * existe uma conta, com ela selecionada. Data futura = lançamento agendado
 * (atalhos Hoje/Amanhã/Em 7 dias); a gravação é a mesma, com aquela data.
 */
export const NewTransactionModal = React.memo(function NewTransactionModal({
  isOpen,
  onClose,
  accounts,
  categories,
  onSubmit,
  initialType,
  isSubmitting = false
}: Props) {
  const [formData, setFormData] = useState<NewTransactionData>(() => emptyForm(initialType ?? 'expense'))
  const [displayAmount, setDisplayAmount] = useState('R$ 0,00')

  // Cada abertura começa limpa, no tipo pedido por quem abriu.
  useEffect(() => {
    if (!isOpen) return
    setFormData({
      ...emptyForm(initialType ?? 'expense'),
      account_id: accounts.length === 1 ? String(accounts[0].id) : ''
    })
    setDisplayAmount('R$ 0,00')
    // accounts entra só para a pré-seleção de conta única na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialType])

  // Conta única que chega depois da abertura (ex.: ?novo=entrada na URL,
  // antes de a lista de contas carregar) também vem selecionada.
  useEffect(() => {
    if (isOpen && !formData.account_id && accounts.length === 1) {
      setFormData(prev => (prev.account_id ? prev : { ...prev, account_id: String(accounts[0].id) }))
    }
  }, [isOpen, accounts, formData.account_id])

  const handleClose = () => {
    if (isSubmitting) return
    setFormData(emptyForm(initialType ?? 'expense'))
    setDisplayAmount('R$ 0,00')
    onClose()
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    if (!formData.description.trim()) {
      alert('Informe a descrição do lançamento.')
      return
    }
    if (!(formData.amount > 0)) {
      alert('Informe um valor maior que zero.')
      return
    }
    if (!formData.account_id) {
      alert('Selecione uma conta bancária.')
      return
    }
    if (formData.type === 'transfer') {
      if (!formData.destination_account_id) {
        alert('Selecione a conta de destino da transferência.')
        return
      }
      if (formData.destination_account_id === formData.account_id) {
        alert('A conta de destino precisa ser diferente da conta de origem.')
        return
      }
    }
    onSubmit({ ...formData, description: formData.description.trim() })
  }

  const today = getTodayBR()
  const isScheduled = formData.date > today
  const typeLabel = formData.type === 'income' ? 'entrada' : formData.type === 'expense' ? 'saída' : 'transferência'
  const title = formData.type === 'income' ? 'Nova entrada' : formData.type === 'expense' ? 'Nova saída' : 'Nova transferência'

  const typeButton = (type: NewTransactionData['type'], label: string, icon: React.ReactNode, activeClass: string) => (
    <button
      type="button"
      aria-pressed={formData.type === type}
      onClick={() => setFormData({ ...formData, type, category_id: '' })}
      className={cn(
        'flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-0.5 py-2 text-[10.5px] font-bold leading-tight transition-all min-[420px]:text-[11px] sm:min-h-[44px] sm:flex-row sm:gap-2 sm:px-3 sm:text-xs',
        formData.type === type
          ? activeClass
          : 'border-[#e3e8f2] bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
      )}
    >
      {icon}
      <span className="break-words text-center leading-tight">{label}</span>
    </button>
  )

  const dateChip = (label: string, iso: string) => (
    <button
      type="button"
      aria-pressed={formData.date === iso}
      onClick={() => setFormData({ ...formData, date: iso })}
      className={cn(
        'inline-flex min-h-[44px] lg:min-h-[40px] items-center rounded-full border px-3 py-1.5 text-xs font-bold transition-colors',
        formData.date === iso
          ? 'border-transparent bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
          : 'border-[#e3e8f2] bg-white text-slate-600 hover:bg-[#f6faff] hover:text-blue-700'
      )}
    >
      {label}
    </button>
  )

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={title} className="max-w-2xl">
      <form onSubmit={handleSubmit} className="min-w-0 space-y-3">
        <FormSection title="Tipo de lançamento" icon={<ArrowRightLeft size={14} />} compact>
          <div className="grid grid-cols-3 gap-2">
            {typeButton('income', 'Entrada', <TrendingUp size={16} />, 'border-emerald-400 bg-emerald-50 text-emerald-700 shadow-[0_8px_18px_-10px_rgba(16,185,129,.55)]')}
            {typeButton('expense', 'Saída', <TrendingDown size={16} />, 'border-rose-400 bg-rose-50 text-rose-700 shadow-[0_8px_18px_-10px_rgba(244,63,94,.55)]')}
            {typeButton('transfer', 'Transferência', <ArrowRightLeft size={16} />, 'border-blue-400 bg-blue-50 text-blue-700 shadow-[0_8px_18px_-10px_rgba(37,99,235,.55)]')}
          </div>
        </FormSection>

        <FormSection title="Identificação" icon={<Calendar size={14} />} compact>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
              <label className={LABEL}>Descrição</label>
              <input
                required
                autoFocus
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
              <label className={LABEL}>Data</label>
              <input
                required
                type="date"
                className={INPUT}
                value={formData.date}
                onChange={e => setFormData({ ...formData, date: e.target.value })}
              />
            </div>
            <div className="min-w-0 sm:col-span-2">
              <div className="flex flex-wrap items-center gap-2">
                {dateChip('Hoje', today)}
                {dateChip('Amanhã', addDaysISO(today, 1))}
                {dateChip('Em 7 dias', addDaysISO(today, 7))}
              </div>
              {isScheduled && (
                <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-700">
                  <CalendarClock size={14} className="mt-0.5 shrink-0" />
                  Data futura: a {typeLabel} fica agendada para {formatDate(formData.date)} e aparece no extrato com essa data.
                </p>
              )}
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
                <label className={LABEL}>Categoria (opcional)</label>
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

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className={cn(BTN_SECONDARY, 'min-h-[44px]')}
          >
            <X size={16} />
            Cancelar
          </button>
          <BtnAcao slug="cashflow.create"
            type="submit"
            disabled={isSubmitting}
            className={cn(BTN_PRIMARY_FOOTER, 'min-h-[44px]')}
          >
            <Check size={16} />
            {isSubmitting ? 'Salvando...' : isScheduled ? `Agendar ${typeLabel}` : `Salvar ${typeLabel}`}
          </BtnAcao>
        </div>
      </form>
    </Modal>
  )
})
