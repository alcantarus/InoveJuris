'use client'

import React, { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { BtnAcao } from '@/components/BtnAcao'
import { deleteDeadlineRecord } from '@/lib/deadline-mutations'
import { formatDate } from '@/lib/utils'

export interface DeleteDeadlineTarget {
  id: string | number
  description?: string | null
  deadlineDate?: string | null
  processNumber?: string | null
  clientName?: string | null
}

interface DeleteDeadlineModalProps {
  target: DeleteDeadlineTarget | null
  userId?: number | null
  source?: string
  onDeleted: () => void | Promise<void>
  onClose: () => void
}

/** Confirmação e exclusão de prazos (prazo, perícia, cumprimento, etc.). */
export function DeleteDeadlineModal({
  target,
  userId,
  source = 'prazos',
  onDeleted,
  onClose,
}: DeleteDeadlineModalProps) {
  const [reason, setReason] = useState('')
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (target) {
      setReason('')
      setDeleting(false)
    }
  }, [target])

  const handleDelete = async () => {
    if (!target || deleting) return
    setDeleting(true)

    const result = await deleteDeadlineRecord(target.id, reason.trim(), userId ?? null, source)
    if (result.error) {
      setDeleting(false)
      toast.error('Não foi possível excluir o prazo.', { description: result.error })
      return
    }

    toast.success('Prazo excluído. A exclusão foi registrada na auditoria.')
    try {
      await onDeleted()
    } finally {
      setDeleting(false)
      onClose()
    }
  }

  return (
    <Modal
      isOpen={Boolean(target)}
      onClose={() => { if (!deleting) onClose() }}
      title="Excluir prazo"
    >
      {target && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-rose-100 bg-gradient-to-br from-rose-50 to-white p-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-white text-rose-600 shadow-sm">
              <AlertTriangle size={18} />
            </div>
            <p className="text-sm leading-relaxed text-rose-900">
              O prazo será removido de Processos, Prazos e Calendário. A exclusão fica registrada na trilha de
              auditoria e não pode ser desfeita.
            </p>
          </div>

          <div className="min-w-0 space-y-1 rounded-xl border border-[#e3e8f2] bg-[#f8fbff] p-3">
            <p className="text-sm font-bold text-slate-900 break-words">{target.description || 'Prazo processual'}</p>
            {target.deadlineDate && (
              <p className="text-xs text-slate-600">Vencimento: {formatDate(target.deadlineDate)}</p>
            )}
            {target.clientName && <p className="text-xs text-slate-600 break-words">{target.clientName}</p>}
            {target.processNumber && <p className="text-xs font-mono text-slate-500 break-all">{target.processNumber}</p>}
          </div>

          <div>
            <label htmlFor="delete-deadline-reason" className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">
              Motivo da exclusão <span className="font-normal text-slate-400">(opcional)</span>
            </label>
            <textarea
              id="delete-deadline-reason"
              rows={3}
              value={reason}
              onChange={event => setReason(event.target.value)}
              placeholder="Ex.: prazo cancelado pelo tribunal, lançamento duplicado..."
              className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition-all focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={deleting}
              className="min-h-[40px] rounded-xl border border-[#e3e8f2] px-4 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-[#f6faff] hover:text-blue-700 disabled:opacity-60"
            >
              Cancelar
            </button>
            <BtnAcao
              slug="prazos.delete"
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
              {deleting ? 'Excluindo...' : 'Excluir prazo'}
            </BtnAcao>
          </div>
        </div>
      )}
    </Modal>
  )
}
