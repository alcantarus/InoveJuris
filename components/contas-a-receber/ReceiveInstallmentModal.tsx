'use client'

import React, { useEffect, useRef, useState } from 'react'
import { BtnAcao } from '@/components/BtnAcao'
import { Modal } from '@/components/Modal'
import { CurrencyInput } from '@/components/CurrencyInput'
import { supabase } from '@/lib/supabase'
import { formatCurrency, formatDate, getTodayBR } from '@/lib/utils'
import { toast } from 'react-hot-toast'
import { Check, History, Wallet, X } from 'lucide-react'
import { BTN_PRIMARY_FOOTER, BTN_SECONDARY } from '@/lib/button-styles'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { isMissingRpcSignature } from '@/lib/rpc-scope'
import {
  buildReceberParcelaArgs,
  newIdempotencyKey,
  parseReceberParcelaResult,
  RECEBER_V2_MISSING_MESSAGE,
} from '@/lib/receber-parcela'
import { nextChildPathLabel } from '@/lib/contratos-synapse'

const PAYMENT_METHODS = [
  'Dinheiro',
  'PIX',
  'Cartão de Crédito',
  'Cartão de Débito',
  'Transferência',
  'Boleto',
  'Cheque',
  'Outro',
] as const

export interface LastPaymentSelection {
  account: string
  category: string
  method: string
  /** Valor e data recém-recebidos (para sugerir o recibo da parcela). */
  amount?: number
  date?: string
}

interface Props {
  isOpen: boolean
  onClose: () => void
  installment: any
  installmentLabel: string
  clientName?: string
  bankAccounts: any[]
  financialCategories: any[]
  userId?: string | number | null
  isVisible: (key: string) => boolean
  onSuccess: (selection: LastPaymentSelection) => void
}

const LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT =
  'min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

const SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'

const FormSection = ({
  title,
  icon,
  children,
}: {
  title: string
  icon: React.ReactNode
  children: React.ReactNode
}) => (
  <section className="rounded-2xl border border-[#e3e8f2] bg-white p-4">
    <div className="mb-3 flex items-center gap-2.5 border-b border-slate-100 pb-2.5">
      <span className={SECTION_ICON}>{icon}</span>
      <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">{title}</h4>
    </div>
    <div className="space-y-4">{children}</div>
  </section>
)

export const ReceiveInstallmentModal = React.memo(function ReceiveInstallmentModal({
  isOpen,
  onClose,
  installment,
  installmentLabel,
  clientName,
  bankAccounts,
  financialCategories,
  userId,
  isVisible,
  onSuccess,
}: Props) {
  // Estado local: digitar não re-renderiza a página pesada de parcelas.
  const [amount, setAmount] = useState(0)
  const [account, setAccount] = useState('')
  const [method, setMethod] = useState('')
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [history, setHistory] = useState<any[]>([])
  const [processing, setProcessing] = useState(false)
  // Chave da operação: nasce ao abrir o modal e acompanha o recebimento.
  // Repetir o envio devolve o mesmo resultado, sem duplicar lançamento.
  const idempotencyKeyRef = useRef('')
  useEffect(() => {
    if (isOpen) idempotencyKeyRef.current = newIdempotencyKey()
  }, [isOpen, installment?.id])

  useEffect(() => {
    if (!isOpen || !installment?.id) return
    let cancelled = false
    ;(async () => {
      const organizationId = getSessionOrganizationId()
      let q = supabase
        .from('payments')
        .select('*, bank_accounts(name), financial_categories(name)')
        .eq('installment_id', installment.id)
        .eq('environment', getAppEnv())
        .order('payment_date', { ascending: false })
      if (organizationId) q = q.eq('organization_id', organizationId)
      const { data } = await q
      if (!cancelled) setHistory(data || [])
    })()
    return () => { cancelled = true }
  }, [isOpen, installment?.id])

  const handleConfirm = async () => {
    if (processing) return
    if (!account || !category || !method) {
      toast.error('Selecione a conta, a categoria e a forma de pagamento.')
      return
    }

    const valor = Number(amount)
    const saldo = Number(installment?.amount || 0) - Number(installment?.amountPaid || 0)
    if (valor <= 0) {
      toast.error('Informe um valor maior que zero.')
      return
    }

    const isPartial = valor < saldo - 0.01
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      toast.error('Organização ativa não identificada na sessão. Nada foi gravado.')
      return
    }
    if (!idempotencyKeyRef.current) idempotencyKeyRef.current = newIdempotencyKey()
    setProcessing(true)
    try {
      const { data, error } = await supabase.rpc('app_receber_parcela_v2',
        buildReceberParcelaArgs({
          installmentId: installment.id, amount: valor, date: getTodayBR(),
          description, accountId: account, categoryId: category,
          paymentMethod: method, userId,
          idempotencyKey: idempotencyKeyRef.current,
          environment: getAppEnv(), organizationId,
        }))
      if (error) {
        toast.error(isMissingRpcSignature(error) ? RECEBER_V2_MISSING_MESSAGE : (error.message || 'Erro ao processar pagamento'))
        console.error(error)
        return
      }
      const parsed = parseReceberParcelaResult(data)
      if (!parsed.ok) {
        toast.error(parsed.error)
        return
      }
      toast.success(
        parsed.result.excessAmount > 0
          ? 'Pagamento processado! Excedente registrado como parcela quitada vinculada.'
          : isPartial
            ? `Recebido parcial com desdobramento: saldo de ${formatCurrency(parsed.result.balanceAfter ?? (saldo - valor))} na parcela ${parsed.result.childInstallmentPath || nextChildPathLabel(installment)}.`
            : 'Pagamento processado com sucesso!'
      )
      onSuccess({ account, category, method, amount: valor, date: getTodayBR() })
      onClose()
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao processar pagamento. Nada foi gravado.')
      console.error(err)
    } finally {
      setProcessing(false)
    }
  }

  const saldo = Number(installment?.amount || 0) - Number(installment?.amountPaid || 0)

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Receber Parcela" className="max-w-2xl">
      <div className="space-y-4 sm:space-y-6">
        <div className="relative overflow-hidden rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
          <span className="absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Parcela {installmentLabel}
          </p>
          <p className="mt-1 break-words text-base font-extrabold tracking-tight text-slate-900">{clientName}</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-slate-500">
              Valor Original: <strong className="text-slate-700">{formatCurrency(installment?.amount, isVisible('receivable_installment_value'))}</strong>
            </span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-600">
              Saldo: {formatCurrency(saldo, isVisible('receivable_installment_balance'))}
            </span>
          </div>
        </div>

        {history.length > 0 && (
          <FormSection title="Histórico de Pagamentos" icon={<History size={16} />}>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-[#e3e8f2] bg-white">
              {history.map((p) => (
                <div key={p.id} className="flex justify-between gap-3 p-3 text-sm">
                  <span className="min-w-0 truncate text-slate-600">
                    {formatDate(p.payment_date)}
                    {p.payment_method ? ` · ${p.payment_method}` : ''} - {p.description || 'Pagamento'}
                  </span>
                  <span className="shrink-0 font-semibold text-slate-800">{formatCurrency(p.amount, isVisible('receivable_installment_paid'))}</span>
                </div>
              ))}
            </div>
          </FormSection>
        )}

        {Number(amount) > 0 && Number(amount) < saldo - 0.005 && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-800">
            Recebimento parcial: esta parcela fecha como <b>Desdobrada</b> e o saldo de{' '}
            <b>{formatCurrency(saldo - Number(amount))}</b> nasce na parcela{' '}
            <b>{nextChildPathLabel(installment)}</b> (folha), que passa a receber e prorrogar.
          </div>
        )}
        {Number(amount) > saldo + 0.005 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
            Valor acima do saldo: o excedente de{' '}
            <b>{formatCurrency(Number(amount) - saldo)}</b> fica registrado como parcela
            quitada vinculada, sem comissão.
          </div>
        )}

        <FormSection title="Dados do recebimento" icon={<Wallet size={16} />}>
          <div>
            <label className={LABEL}>Valor a Receber</label>
            <CurrencyInput value={amount} onChange={setAmount} className={INPUT} />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={LABEL}>Conta</label>
              <select value={account} onChange={(e) => setAccount(e.target.value)} className={INPUT}>
                <option value="">Selecione uma conta</option>
                {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL}>Forma de Pagamento</label>
              <select value={method} onChange={(e) => setMethod(e.target.value)} className={INPUT}>
                <option value="">Selecione a forma</option>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL}>Categoria</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={INPUT}>
                <option value="">Selecione uma categoria</option>
                {financialCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL}>Descrição</label>
              <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} className={INPUT} />
            </div>
          </div>
        </FormSection>

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className={`${BTN_SECONDARY} min-h-[44px] sm:min-h-0`}
          >
            <X size={16} />
            Cancelar
          </button>
          <BtnAcao slug="receivables.update"
            className={`${BTN_PRIMARY_FOOTER} min-h-[44px] sm:min-h-0`}
            disabled={!account || !category || !method || processing}
            onClick={handleConfirm}
          >
            <Check size={16} />
            {processing ? 'Processando...' : 'Salvar'}
          </BtnAcao>
        </div>
      </div>
    </Modal>
  )
})
