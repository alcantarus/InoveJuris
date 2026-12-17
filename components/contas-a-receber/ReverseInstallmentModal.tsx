'use client'

import React, { useEffect, useRef, useState } from 'react'
import { BtnAcao } from '@/components/BtnAcao'
import { Check, History, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { toast } from 'react-hot-toast'
import { BTN_DANGER, BTN_SECONDARY } from '@/lib/button-styles'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { isMissingRpcSignature } from '@/lib/rpc-scope'
import { formatCurrency, formatDate } from '@/lib/utils'
import { newIdempotencyKey } from '@/lib/receber-parcela'
import {
  buildEstornarPagamentoArgs,
  parseEstornarPagamentoResult,
  selectablePaymentsForReversal,
  ESTORNAR_V2_MISSING_MESSAGE,
} from '@/lib/estornar-pagamento'

interface Props {
  isOpen: boolean
  onClose: () => void
  installmentId: number
  installmentLabel: string
  clientName?: string
  bankAccounts: any[]
  collapseMode: boolean
  collapseCount: number
  userId?: string | number | null
  onSuccess: () => void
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

export const ReverseInstallmentModal = React.memo(function ReverseInstallmentModal({
  isOpen,
  onClose,
  installmentId,
  installmentLabel,
  clientName,
  bankAccounts,
  collapseMode,
  collapseCount,
  userId,
  onSuccess,
}: Props) {
  // O estado fica dentro do modal: digitar não re-renderiza a página de
  // contratos/parcelas, que é pesada. A página só é avisada no sucesso.
  const [reason, setReason] = useState('')
  const [payments, setPayments] = useState<any[]>([])
  const [paymentId, setPaymentId] = useState('')
  const [loadingPayments, setLoadingPayments] = useState(false)
  const [processing, setProcessing] = useState(false)
  // Chave da operação: nasce ao abrir o modal; repetir o envio devolve o
  // mesmo resultado, sem estornar de novo.
  const idempotencyKeyRef = useRef('')

  useEffect(() => {
    if (!isOpen || !installmentId) return
    idempotencyKeyRef.current = newIdempotencyKey()
    let cancelled = false
    setLoadingPayments(true)
    ;(async () => {
      const organizationId = getSessionOrganizationId()
      let query = supabase
        .from('payments')
        .select('id, amount, payment_date, description, type, account_id, reverses_payment_id, bank_accounts(name)')
        .eq('installment_id', installmentId)
        .eq('environment', getAppEnv())
        .order('payment_date', { ascending: false })
      if (organizationId) query = query.eq('organization_id', organizationId)
      const { data, error } = await query
      if (cancelled) return
      setLoadingPayments(false)
      if (error) {
        toast.error('Erro ao buscar os pagamentos desta parcela.')
        console.error(error)
        return
      }
      const selectable = selectablePaymentsForReversal(data || [])
      setPayments(selectable)
      setPaymentId(selectable[0] ? String(selectable[0].id) : '')
    })()
    return () => { cancelled = true }
  }, [isOpen, installmentId])

  const selectedPayment = payments.find((p) => String(p.id) === paymentId)
  const originalAccountName =
    selectedPayment?.bank_accounts?.name ||
    bankAccounts.find((a) => Number(a.id) === Number(selectedPayment?.account_id))?.name

  const handleClose = () => {
    setReason('')
    setPaymentId('')
    setPayments([])
    setProcessing(false)
    onClose()
  }

  const handleConfirm = async () => {
    if (processing || !reason || !paymentId) return
    const organizationId = getSessionOrganizationId()
    if (!organizationId) {
      toast.error('Organização ativa não identificada na sessão. Nada foi gravado.')
      return
    }
    if (!idempotencyKeyRef.current) idempotencyKeyRef.current = newIdempotencyKey()
    setProcessing(true)
    try {
      const { data, error } = await supabase.rpc(
        'app_estornar_pagamento_v2',
        buildEstornarPagamentoArgs({
          paymentId, reason, collapse: collapseMode, userId,
          idempotencyKey: idempotencyKeyRef.current,
          environment: getAppEnv(), organizationId,
        })
      )
      if (error) {
        toast.error(isMissingRpcSignature(error) ? ESTORNAR_V2_MISSING_MESSAGE : (error.message || 'Erro ao estornar parcela'))
        console.error(error)
        return
      }
      const parsed = parseEstornarPagamentoResult(data)
      if (!parsed.ok) {
        toast.error(parsed.error)
        return
      }
      toast.success(
        collapseMode
          ? 'Desdobramento desfeito e subparcelas reabsorvidas!'
          : 'Pagamento estornado para a conta original!'
      )
      setReason('')
      setPaymentId('')
      onSuccess()
      handleClose()
    } finally {
      setProcessing(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={collapseMode ? 'Desfazer Desdobramento' : 'Estornar Parcela'}
      className="max-w-2xl"
    >
      <div className="space-y-4 sm:space-y-5">
        <div className="rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Parcela</p>
          <p className="mt-1 text-sm font-bold text-slate-900">{installmentLabel}</p>
          <p className="mt-0.5 break-words text-sm text-slate-500">{clientName}</p>
        </div>

        {collapseMode && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
            Esta ação desfaz o desdobramento: estorna o valor recebido nesta parcela e
            <b> reabsorve {collapseCount} subparcela(s)</b>. As linhas serão marcadas como
            <b> Reabsorvida</b>, desvinculadas da árvore e ocultas da tela; a parcela volta a
            dever o valor original.
          </div>
        )}

        <FormSection title="Dados do estorno" icon={<History size={16} />}>
          <div>
            <label className={LABEL}>Motivo do Estorno *</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={INPUT}
              placeholder="Ex: Pagamento devolvido"
            />
          </div>

          <div>
            <label className={LABEL}>Pagamento a estornar *</label>
            <select
              value={paymentId}
              onChange={(e) => setPaymentId(e.target.value)}
              className={INPUT}
              disabled={loadingPayments || payments.length === 0}
            >
              <option value="">
                {loadingPayments ? 'Buscando pagamentos...' : 'Selecione o pagamento...'}
              </option>
              {payments.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatDate(p.payment_date)} — {formatCurrency(Number(p.amount || 0))}
                  {p.description ? ` — ${p.description}` : ''}
                </option>
              ))}
            </select>
            {!loadingPayments && payments.length === 0 && (
              <p className="mt-1.5 text-xs text-slate-500">
                Nenhum pagamento estornável nesta parcela.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[#e3e8f2] bg-slate-50/60 p-3 text-xs leading-relaxed text-slate-600">
            O valor volta para a <b>conta do recebimento original</b>
            {originalAccountName ? <>: <b>{originalAccountName}</b></> : ''}.
            Não é possível escolher outra conta.
          </div>
        </FormSection>

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={handleClose}
            className={`${BTN_SECONDARY} min-h-[44px] sm:min-h-0`}
          >
            <X size={16} />
            Cancelar
          </button>
          <BtnAcao slug="receivables.update"
            className={`${BTN_DANGER} min-h-[44px] sm:min-h-0`}
            disabled={!reason || !paymentId || processing}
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
