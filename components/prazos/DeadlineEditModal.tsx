'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CalendarClock, Check, CheckCircle2, FileText, Info, StickyNote, UserRound, X, type LucideIcon } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { BtnAcao } from '@/components/BtnAcao'
import { cn, formatDate } from '@/lib/utils'
import {
  combineDeadlineDateTime,
  splitDeadlineDateTime,
  updateDeadlineRecord,
  type DeadlineEditTarget,
} from '@/lib/deadline-mutations'

interface DeadlineEditModalProps {
  deadline: DeadlineEditTarget | null
  lawyers: any[]
  userId: number | null
  source: 'prazos' | 'processo' | 'calendario'
  onClose: () => void
  onSaved: () => void | Promise<void>
}

// Padrão visual SYNAPSE das telas cadastrais: labels pequenas em caixa alta,
// inputs com foco azul suave e seções com ícone em gradiente azul → ciano.
const SYNAPSE_LABEL = 'mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const SYNAPSE_INPUT =
  'w-full rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:bg-slate-50'
const SYNAPSE_SECTION_ICON =
  'grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
const SYNAPSE_FOOTER =
  'sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-nowrap items-center justify-end gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4'
const SYNAPSE_SECONDARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'
const SYNAPSE_PRIMARY =
  'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 text-sm font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)] transition-all hover:from-blue-700 hover:to-cyan-600 disabled:cursor-not-allowed disabled:opacity-40 sm:min-w-[140px] sm:flex-none'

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

export function DeadlineEditModal({
  deadline,
  lawyers,
  userId,
  source,
  onClose,
  onSaved,
}: DeadlineEditModalProps) {
  const initial = useMemo(() => splitDeadlineDateTime(deadline?.deadlineDate), [deadline])
  const [date, setDate] = useState(initial.date)
  const [time, setTime] = useState(initial.time)
  const [description, setDescription] = useState(deadline?.description || '')
  const [status, setStatus] = useState(deadline?.status || 'Pendente')
  const [responsibleId, setResponsibleId] = useState<string>(
    deadline?.responsibleId != null ? String(deadline.responsibleId) : ''
  )
  const [justification, setJustification] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const next = splitDeadlineDateTime(deadline?.deadlineDate)
    setDate(next.date)
    setTime(next.time)
    setDescription(deadline?.description || '')
    setStatus(deadline?.status || 'Pendente')
    setResponsibleId(deadline?.responsibleId != null ? String(deadline.responsibleId) : '')
    setJustification('')
  }, [deadline])

  const dateChanged = Boolean(deadline) && combineDeadlineDateTime(date, time) !== combineDeadlineDateTime(initial.date, initial.time)

  const statusOptions = useMemo(() => {
    const options = ['Pendente', 'Em andamento', 'Concluído', 'Cancelado']
    if (deadline?.status && !options.includes(deadline.status)) options.unshift(deadline.status)
    return options
  }, [deadline?.status])

  const save = async () => {
    if (!deadline) return
    if (!date || !description.trim()) {
      toast.error('Informe a data e a descrição do prazo.')
      return
    }
    if (dateChanged && !justification.trim()) {
      toast.error('Informe a justificativa da nova data.', {
        description: 'O reagendamento precisa ficar registrado no histórico do prazo.',
      })
      return
    }

    setSaving(true)
    const result = await updateDeadlineRecord({
      deadline,
      deadlineDate: combineDeadlineDateTime(date, time),
      description,
      status,
      responsibleId: responsibleId ? Number(responsibleId) : null,
      justification: justification.trim() || undefined,
      userId,
      source,
    })
    setSaving(false)

    if (result.error) {
      toast.error('Não foi possível salvar as alterações.', { description: result.error })
      return
    }

    toast.success(
      dateChanged
        ? 'Data alterada. O prazo foi reaberto para confirmação.'
        : 'Prazo atualizado com sucesso.',
      { description: dateChanged ? 'A alteração foi registrada no histórico.' : undefined }
    )
    onClose()
    await onSaved()
  }

  return (
    <Modal
      isOpen={Boolean(deadline)}
      onClose={onClose}
      title="Editar prazo"
      className="sm:max-w-2xl"
    >
      {deadline && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#e3e8f2] bg-gradient-to-br from-[#f8fbff] to-white p-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Processo</p>
            <p className="text-sm font-semibold text-slate-800 mt-0.5">
              {deadline.processNumber || 'Sem número'}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">{deadline.clientName || 'Cliente não informado'}</p>
          </div>

          {dateChanged && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
              <p className="text-xs text-amber-900">
                Ao alterar a data, a confirmação anterior é reaberta e o prazo volta para <strong>Pendente</strong>.
                O calendário e a listagem de processos refletirão a nova data.
              </p>
            </div>
          )}

          <FormSection title="Datas" icon={CalendarClock}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={SYNAPSE_LABEL}>Nova data <span className="text-rose-500">*</span></label>
                <input
                  type="date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  className={SYNAPSE_INPUT}
                />
              </div>
              <div>
                <label className={SYNAPSE_LABEL}>Hora <span className="font-medium normal-case tracking-normal text-slate-400">(opcional)</span></label>
                <input
                  type="time"
                  value={time}
                  onChange={e => setTime(e.target.value)}
                  className={SYNAPSE_INPUT}
                />
              </div>
            </div>
          </FormSection>

          <FormSection title="Dados do prazo" icon={FileText}>
            <div>
              <label className={SYNAPSE_LABEL}>Descrição <span className="text-rose-500">*</span></label>
              <input
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Ex.: Perícia médica judicial"
                className={SYNAPSE_INPUT}
              />
            </div>
            <div>
              <label className={SYNAPSE_LABEL}>Situação</label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value)}
                className={SYNAPSE_INPUT}
              >
                {statusOptions.map(option => <option key={option} value={option}>{option}</option>)}
              </select>
            </div>
          </FormSection>

          <FormSection title="Responsável" icon={UserRound}>
            <div>
              <label className={SYNAPSE_LABEL}>Advogado responsável</label>
              <select
                value={responsibleId}
                onChange={e => setResponsibleId(e.target.value)}
                className={SYNAPSE_INPUT}
              >
                <option value="">Manter responsável atual</option>
                {lawyers.map((lawyer: any) => (
                  <option key={lawyer.id} value={lawyer.id}>
                    {lawyer.name || lawyer.users?.name || `Advogado #${lawyer.id}`}
                  </option>
                ))}
              </select>
            </div>
          </FormSection>

          <FormSection title="Observações" icon={StickyNote}>
            <div>
              <label className={SYNAPSE_LABEL}>
                Justificativa {dateChanged && <span className="text-rose-600">*</span>}
              </label>
              <textarea
                value={justification}
                onChange={e => setJustification(e.target.value)}
                rows={3}
                placeholder="Ex.: Perícia médica antecipada pela decisão de fl. 120"
                className={`${SYNAPSE_INPUT} resize-none`}
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Obrigatória quando a data muda. Fica registrada no histórico do prazo.
              </p>
            </div>

            {deadline.calculationMemory && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-blue-600">
                  <Info size={12} /> Memória de cálculo original
                </p>
                <p className="mt-1 whitespace-pre-wrap text-xs text-blue-900">{deadline.calculationMemory}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              {deadline.businessDays != null && (
                <span className="inline-flex items-center gap-1"><CalendarClock size={12} /> {deadline.businessDays} dias úteis</span>
              )}
              {deadline.confirmedAt && (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 size={12} /> Confirmado em {formatDate(deadline.confirmedAt)}
                </span>
              )}
            </div>
          </FormSection>

          <div className={SYNAPSE_FOOTER}>
            <button
              type="button"
              onClick={onClose}
              className={SYNAPSE_SECONDARY}
            >
              <X size={16} />
              Cancelar
            </button>
            <BtnAcao
              slug="prazos.update"
              type="button"
              onClick={save}
              disabled={saving}
              className={cn(
                SYNAPSE_PRIMARY,
                saving && 'cursor-wait opacity-60'
              )}
            >
              {saving ? 'Salvando...' : (<><Check size={16} /> Salvar alterações</>)}
            </BtnAcao>
          </div>
        </div>
      )}
    </Modal>
  )
}
