'use client'

import React, { useState } from 'react'
import { Check, History, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { toast } from 'react-hot-toast'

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
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'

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
  const [accountId, setAccountId] = useState('')
  const [processing, setProcessing] = useState(false)

  const handleClose = () => {
    setReason('')
    setAccountId('')
    setProcessing(false)
    onClose()
  }

  const handleConfirm = async () => {
    if (processing || !reason || !accountId) return
    setProcessing(true)
    try {
      const { error } = await supabase.rpc(
        collapseMode ? 'process_installment_estorno_colapso' : 'process_installment_estorno',
        {
          p_installment_id: installmentId,
          p_reason: reason,
          p_account_id: Number(accountId),
          p_user_id: userId || null,
        }
      )
      if (error) {
        toast.error(error.message || 'Erro ao estornar parcela')
        console.error(error)
        return
      }
      toast.success(
        collapseMode
          ? 'Desdobramento desfeito e subparcelas reabsorvidas!'
          : 'Parcela estornada com sucesso!'
      )
      setReason('')
      setAccountId('')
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
      <div className="space-y-5">
        <div className="rounded-2xl border border-[#e3e8f2] bg-slate-50/60 p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Parcela</p>
          <p className="mt-1 text-sm font-bold text-slate-900">{installmentLabel}</p>
          <p className="mt-0.5 truncate text-sm text-slate-500">{clientName}</p>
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
            <label className={LABEL}>
              Conta Bancária (para onde o valor volta) *
            </label>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className={INPUT}
            >
              <option value="">Selecione uma conta...</option>
              {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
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
            className="inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none"
            disabled={!reason || !accountId || processing}
            onClick={handleConfirm}
          >
            <Check size={16} />
            {processing ? 'Processando...' : 'Salvar'}
          </button>
        </div>
      </div>
    </Modal>
  )
})
