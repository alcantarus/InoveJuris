'use client'

import React, { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Paperclip, ReceiptText, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { getTodayBR } from '@/lib/utils'
import { newIdempotencyKey } from '@/lib/receber-parcela'
import {
  receivableDespesa, type ContractRow,
} from '@/lib/contratos-synapse'
import {
  ADVANCED_BY_LABEL, buildLancarDespesaArgs, DESPESAS_SQL_MISSING_MESSAGE,
  EXPENSE_TYPES, expenseTypeLabel, parseDespesaRpc, uploadReceiptToAcervo,
  validateExpense, type AdvancedBy, type ExpenseInput, type ExpenseType,
} from '@/lib/despesas-financiadas'
import { isMissingRelation } from '@/lib/gps-plus'
import { BTN_GHOST, BTN_GRAD, CurrencyField, fmt, fmtDate, INPUT, LABEL, Note } from './ui'

export interface ExpenseDraft {
  type: ExpenseType
  description: string
  amount: number
  advancedDate: string
  dueDate: string
  advancedBy: AdvancedBy
  advancedByName: string
  receiptName: string
  receiptFile: File | null
  notes: string
}

export const emptyExpenseDraft = (): ExpenseDraft => ({
  type: 'autenticacao',
  description: '',
  amount: 0,
  advancedDate: getTodayBR(),
  dueDate: getTodayBR(),
  advancedBy: 'escritorio',
  advancedByName: '',
  receiptName: '',
  receiptFile: null,
  notes: '',
})

export const draftToInput = (contractId: number, d: ExpenseDraft): ExpenseInput => ({
  contractId,
  type: d.type,
  description: d.description,
  amount: d.amount,
  advancedDate: d.advancedDate,
  dueDate: d.dueDate,
  advancedBy: d.advancedBy,
  advancedByName: d.advancedByName,
  receiptFile: d.receiptName,
  notes: d.notes,
})

/**
 * Campos da despesa financiada (modal do detalhe e passo 2 do wizard).
 * Comprovante: arquivo sobe para o Acervo na pasta do cliente ao gravar;
 * sem arquivo, dá para registrar só o nome do comprovante já guardado.
 */
export function DespesaFields({
  draft, onChange, idPrefix,
}: {
  draft: ExpenseDraft
  onChange: (d: ExpenseDraft) => void
  idPrefix: string
}) {
  const set = (patch: Partial<ExpenseDraft>) => onChange({ ...draft, ...patch })
  return (
    <div className="space-y-4">
      <div className="ij-tabbar -mx-1 flex gap-2 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="tablist" aria-label="Tipo da despesa">
        {EXPENSE_TYPES.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={draft.type === t.key}
            onClick={() => set({ type: t.key })}
            className={draft.type === t.key
              ? 'min-h-11 lg:min-h-10 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-[13px] font-bold text-white'
              : 'min-h-11 lg:min-h-10 rounded-full border border-[#e3e8f2] bg-white px-4 py-2 text-[13px] font-bold text-[#6f83a0]'}>
            {t.label}
          </button>
        ))}
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-desc`}>Descrição</label>
        <input id={`${idPrefix}-desc`} className={INPUT} value={draft.description}
          placeholder="Ex.: autenticação de documentos no cartório"
          onChange={(e) => set({ description: e.target.value })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={LABEL}>Valor adiantado</label>
          <CurrencyField value={draft.amount} onChange={(v) => set({ amount: v })} />
        </div>
        <div>
          <label className={LABEL} htmlFor={`${idPrefix}-adiantamento`}>Data do adiantamento</label>
          <input id={`${idPrefix}-adiantamento`} type="date" className={INPUT}
            value={draft.advancedDate} onChange={(e) => set({ advancedDate: e.target.value })} />
        </div>
        <div>
          <label className={LABEL} htmlFor={`${idPrefix}-vencimento`}>Vencimento do reembolso</label>
          <input id={`${idPrefix}-vencimento`} type="date" className={INPUT}
            value={draft.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor={`${idPrefix}-quem`}>Quem adiantou</label>
          <select id={`${idPrefix}-quem`} className={INPUT} value={draft.advancedBy}
            onChange={(e) => set({ advancedBy: e.target.value as AdvancedBy })}>
            {(Object.keys(ADVANCED_BY_LABEL) as AdvancedBy[]).map((k) => (
              <option key={k} value={k}>{ADVANCED_BY_LABEL[k]}</option>
            ))}
          </select>
        </div>
        {draft.advancedBy === 'outro' && (
          <div>
            <label className={LABEL} htmlFor={`${idPrefix}-quem-nome`}>Nome de quem adiantou</label>
            <input id={`${idPrefix}-quem-nome`} className={INPUT} value={draft.advancedByName}
              placeholder="Ex.: correspondente no interior"
              onChange={(e) => set({ advancedByName: e.target.value })} />
          </div>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor={`${idPrefix}-comprovante`}>
            Comprovante no Acervo (pasta do cliente)
          </label>
          {draft.receiptFile ? (
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
              <span className="inline-flex min-w-0 items-center gap-2 text-sm font-bold text-[#16263f]">
                <Paperclip size={15} className="shrink-0" />
                <span className="break-all">{draft.receiptFile.name}</span>
              </span>
              <button type="button" aria-label="Remover comprovante"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] text-[#6f83a0] hover:bg-white sm:h-9 sm:w-9"
                onClick={() => set({ receiptFile: null })}>
                <X size={16} />
              </button>
            </div>
          ) : (
            <input id={`${idPrefix}-comprovante`} type="file" className={`${INPUT} py-2`}
              accept="application/pdf,image/png,image/jpeg,image/webp"
              onChange={(e) => set({ receiptFile: e.target.files?.[0] || null })} />
          )}
          <p className="mt-1 text-[11.5px] text-[#6f83a0]">
            PDF ou foto do comprovante. Sobe para o Acervo ao gravar; sem arquivo, a despesa
            nasce do mesmo jeito e o comprovante pode ser anexado depois.
          </p>
        </div>
        <div>
          <label className={LABEL} htmlFor={`${idPrefix}-comp-nome`}>
            Ou nome do comprovante já no Acervo
          </label>
          <input id={`${idPrefix}-comp-nome`} className={INPUT} value={draft.receiptName}
            placeholder="Ex.: Comprovante autenticação.pdf"
            onChange={(e) => set({ receiptName: e.target.value })} />
        </div>
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-obs`}>Observação</label>
        <input id={`${idPrefix}-obs`} className={INPUT} value={draft.notes}
          onChange={(e) => set({ notes: e.target.value })} />
      </div>
    </div>
  )
}

/** Prévia/conferência: a parcela de reembolso que vai nascer. */
export function DespesaPreview({
  draft, currentReceivable,
}: {
  draft: ExpenseDraft
  currentReceivable?: number
}) {
  return (
    <Note>
      Antes de gravar, confira: nasce uma <strong>parcela de reembolso de despesa</strong> de{' '}
      <strong>{fmt(draft.amount)}</strong> ({expenseTypeLabel(draft.type).toLowerCase()}
      {draft.description.trim() ? <> — {draft.description.trim()}</> : null}), vencimento{' '}
      {fmtDate(draft.dueDate)}, <strong>sem comissão</strong>, ao lado das parcelas de honorários.
      O contrato passa a <strong>Financiado</strong> automaticamente.
      {currentReceivable != null && (
        <> O total de despesas a receber neste contrato passa a{' '}
          <strong>{fmt(currentReceivable + draft.amount)}</strong>.</>
      )}{' '}
      Nenhuma parcela já recebida é tocada. Sem saída automática no Fluxo de Caixa: a saída do
      adiantamento você lança manualmente, como na GPS.
    </Note>
  )
}

/**
 * Lança a despesa: comprovante (se houver arquivo) sobe primeiro para o
 * Acervo; só então a RPC grava despesa + parcela numa transação só,
 * idempotente pela chave. Falha em qualquer etapa = nada da despesa gravado.
 */
export async function lancarDespesaFinanciada(input: {
  contract: ContractRow
  draft: ExpenseDraft
  userId?: number | null
  idempotencyKey: string
}): Promise<{ expenseId: number | null; installmentId: number | null; replayed: boolean }> {
  const organizationId = getSessionOrganizationId()
  if (!organizationId) {
    throw new Error('Organização ativa não identificada na sessão. Nada foi gravado.')
  }
  const expenseInput = draftToInput(input.contract.id, input.draft)
  const err = validateExpense(expenseInput)
  if (err) throw new Error(err)

  if (input.draft.receiptFile) {
    const uploaded = await uploadReceiptToAcervo({
      file: input.draft.receiptFile,
      clientId: input.contract.client_id ?? null,
    })
    expenseInput.receiptFile = uploaded.fileName
    expenseInput.receiptFileId = uploaded.fileId
  }

  const { data, error } = await supabase.rpc('app_lancar_despesa_financiada', buildLancarDespesaArgs({
    ...expenseInput,
    environment: getAppEnv(),
    organizationId,
    userId: input.userId,
    idempotencyKey: input.idempotencyKey,
  }))
  if (error) {
    throw new Error(isMissingRelation(error) ? DESPESAS_SQL_MISSING_MESSAGE : error.message)
  }
  const parsed = parseDespesaRpc(data, 'Lançamento de despesa recusado pelo banco.')
  if (!parsed.ok) throw new Error(parsed.error)
  return {
    expenseId: parsed.result.expense_id != null ? Number(parsed.result.expense_id) : null,
    installmentId: parsed.result.installment_id != null
      ? Number(parsed.result.installment_id) : null,
    replayed: parsed.result.replayed,
  }
}

/**
 * Operação separada "Lançar despesa financiada": permitida mesmo com
 * parcela já recebida e com o contrato quitado — só insere a despesa e a
 * parcela nova de reembolso (número livre), sem tocar em parcela paga.
 * Modal vira bottom sheet no celular (Modal Synapse).
 */
export function LancarDespesaModal({
  isOpen, onClose, contracts, fixedContract, userId, onDone,
}: {
  isOpen: boolean
  onClose: () => void
  contracts: ContractRow[]
  fixedContract?: ContractRow | null
  userId?: number | null
  onDone: () => void
}) {
  const [contractId, setContractId] = useState<number>(fixedContract?.id || 0)
  const [draft, setDraft] = useState<ExpenseDraft>(emptyExpenseDraft())
  const [saving, setSaving] = useState(false)
  const keyRef = useRef('')

  React.useEffect(() => {
    if (isOpen) {
      setContractId(fixedContract?.id || 0)
      setDraft(emptyExpenseDraft())
      keyRef.current = newIdempotencyKey()
    }
  }, [isOpen, fixedContract])

  const contract = contracts.find((c) => c.id === contractId) || fixedContract || null

  const save = async () => {
    if (!contract || saving) {
      if (!contract) toast.error('Selecione o contrato da despesa.')
      return
    }
    const err = validateExpense(draftToInput(contract.id, draft))
    if (err) { toast.error(err); return }
    setSaving(true)
    try {
      await lancarDespesaFinanciada({
        contract, draft, userId,
        idempotencyKey: keyRef.current || newIdempotencyKey(),
      })
      toast.success('Despesa financiada lançada: nasceu a parcela de reembolso neste contrato.')
      onDone()
      onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao lançar a despesa. Nada foi confirmado.')
    } finally { setSaving(false) }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Lançar despesa financiada" className="max-w-2xl z-[60]">
      <div className="space-y-4">
        <p className="flex items-start gap-2 text-sm text-[#6f83a0]">
          <ReceiptText size={18} className="mt-0.5 shrink-0 text-blue-600" />
          <span>
            Adiantou GPS, autenticação, xerox, deslocamento, combustível ou despesa extrajudicial pelo cliente? Lance
            aqui: cada despesa vira uma <strong>parcela própria de reembolso</strong> no contrato,
            sem comissão, numa gravação só e sem duplicar — mesmo se já houver parcela recebida
            ou o contrato estiver quitado.
          </span>
        </p>
        {!fixedContract && (
          <div>
            <label className={LABEL} htmlFor="despesa-contrato">Contrato</label>
            <select id="despesa-contrato" className={INPUT} value={contractId || ''}
              onChange={(e) => setContractId(Number(e.target.value))}>
              <option value="">Selecione o contrato</option>
              {contracts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.clients?.name || 'Cliente'} · #{c.contractNumber || c.id} · {c.product || ''}
                </option>
              ))}
            </select>
          </div>
        )}
        <DespesaFields draft={draft} onChange={setDraft} idPrefix="despesa" />
        <DespesaPreview draft={draft}
          currentReceivable={contract ? receivableDespesa(contract) : undefined} />
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
          <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
            {saving ? 'Gravando…' : 'Lançar despesa financiada'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
