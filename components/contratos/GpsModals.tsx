'use client'

import React, { useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Wallet, X } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { getTodayBR } from '@/lib/utils'
import { newIdempotencyKey } from '@/lib/receber-parcela'
import {
  receivableGps, type ContractRow, type GpsGuideRow,
} from '@/lib/contratos-synapse'
import {
  buildLancarGpsArgs, buildPagarGuiaArgs, CARTEIRA_FILTERS, GPS_SQL_MISSING_MESSAGE,
  GPS_STATUS_LABEL, guideDisplayStatus, guideOpenBalance, isMissingRelation,
  matchesCarteira, parseGpsRpc, validateGpsGuide, type CarteiraFilter,
} from '@/lib/gps-plus'
import { BTN_GHOST, BTN_GRAD, BTN_SOFT, CurrencyField, EmptyState, fmt, fmtDate, INPUT, LABEL, Note, Pill, SumBox } from './ui'

interface Scope { userId?: number | null; onDone: () => void }

function scopeOrToast() {
  const organizationId = getSessionOrganizationId()
  if (!organizationId) {
    toast.error('Organização ativa não identificada na sessão. Nada foi gravado.')
    return null
  }
  return { environment: getAppEnv(), organizationId }
}

/** Lançar GPS: guia a pagar, paga pelo cliente ou adiantada pelo escritório. */
export function LancarGpsModal({
  isOpen, onClose, contracts, fixedContract, userId, onDone,
}: {
  isOpen: boolean; onClose: () => void; contracts: ContractRow[]
  fixedContract?: ContractRow | null
} & Scope) {
  const today = getTodayBR()
  const [contractId, setContractId] = useState<number>(fixedContract?.id || 0)
  const [competence, setCompetence] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [amount, setAmount] = useState(0)
  const [mode, setMode] = useState<'adiantada' | 'a_pagar' | 'cliente'>('adiantada')
  const [paidDate, setPaidDate] = useState(today)
  const [awaiting, setAwaiting] = useState(true)
  const [guideFile, setGuideFile] = useState('')
  const [receiptFile, setReceiptFile] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const keyRef = useRef('')

  React.useEffect(() => {
    if (isOpen) {
      setContractId(fixedContract?.id || 0)
      keyRef.current = newIdempotencyKey()
    }
  }, [isOpen, fixedContract])

  const contract = contracts.find((c) => c.id === contractId) || fixedContract || null
  const newReceivable = (contract ? receivableGps(contract) : 0) + (mode === 'adiantada' ? amount : 0)

  const save = async () => {
    const scope = scopeOrToast()
    if (!scope || saving) return
    const input = {
      contractId, competence, dueDate, amount,
      paidBy: (mode === 'cliente' ? 'cliente' : 'escritorio') as 'escritorio' | 'cliente',
      paidDate: mode === 'a_pagar' ? undefined : paidDate,
      paidAmount: mode === 'a_pagar' ? undefined : amount,
      guideFile, receiptFile, notes, awaitingBenefit: mode === 'adiantada' && awaiting,
    }
    const err = validateGpsGuide(input)
    if (err) { toast.error(err); return }
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('app_lancar_gps_v1', buildLancarGpsArgs({
        ...input, ...scope, userId, idempotencyKey: keyRef.current || newIdempotencyKey(),
      }))
      if (error) throw new Error(isMissingRelation(error) ? GPS_SQL_MISSING_MESSAGE : error.message)
      const parsed = parseGpsRpc(data, 'Lançamento de GPS recusado pelo banco.')
      if (!parsed.ok) throw new Error(parsed.error)
      toast.success(mode === 'adiantada'
        ? 'GPS adiantada lançada: nasceu a parcela de reembolso GPS neste contrato.'
        : 'Guia de GPS cadastrada.')
      onDone()
      onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao lançar a GPS. Nada foi confirmado.')
    } finally { setSaving(false) }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Lançar GPS adiantada pelo escritório" className="max-w-2xl">
      <div className="space-y-4">
        <p className="text-sm text-[#6f83a0]">
          Pagou uma guia pela cliente? Lance o valor que o escritório adiantou — normalmente GPS de
          salário-maternidade. Vira uma <strong>parcela de reembolso GPS</strong> no contrato, numa
          gravação só e sem duplicar. Sem integração com o Fluxo de Caixa: a saída do pagamento da
          GPS você lança manualmente no Fluxo de Caixa.
        </p>
        {!fixedContract && (
          <div>
            <label className={LABEL} htmlFor="gps-contrato">Contrato</label>
            <select id="gps-contrato" className={INPUT} value={contractId || ''}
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
        <div className="ij-tabbar -mx-1 flex gap-2 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="tablist" aria-label="Situação da guia">
          {([
            ['adiantada', 'Escritório já adiantou'],
            ['a_pagar', 'Guia a pagar'],
            ['cliente', 'Cliente pagou'],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={mode === key}
              onClick={() => setMode(key)}
              className={mode === key
                ? 'min-h-11 lg:min-h-10 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-[13px] font-bold text-white'
                : 'min-h-11 lg:min-h-10 rounded-full border border-[#e3e8f2] bg-white px-4 py-2 text-[13px] font-bold text-[#6f83a0]'}>
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={LABEL} htmlFor="gps-comp">Competência (MM/AAAA)</label>
            <input id="gps-comp" className={INPUT} value={competence} placeholder="01/2027"
              onChange={(e) => setCompetence(e.target.value)} />
          </div>
          <div>
            <label className={LABEL} htmlFor="gps-venc">Vencimento da guia</label>
            <input id="gps-venc" type="date" className={INPUT} value={dueDate}
              onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div>
            <label className={LABEL}>Valor da guia</label>
            <CurrencyField value={amount} onChange={setAmount} />
          </div>
        </div>
        {mode !== 'a_pagar' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={LABEL} htmlFor="gps-pago-em">Data do pagamento</label>
              <input id="gps-pago-em" type="date" className={INPUT} value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)} />
            </div>
            <div>
              <label className={LABEL} htmlFor="gps-comp-arq">Comprovante (nome no Acervo)</label>
              <input id="gps-comp-arq" className={INPUT} value={receiptFile}
                placeholder="Ex.: Comprovante GPS 01-2027.pdf"
                onChange={(e) => setReceiptFile(e.target.value)} />
            </div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={LABEL} htmlFor="gps-guia-arq">Guia (nome no Acervo)</label>
            <input id="gps-guia-arq" className={INPUT} value={guideFile}
              placeholder="Ex.: Guia GPS 01-2027.pdf"
              onChange={(e) => setGuideFile(e.target.value)} />
          </div>
          <div>
            <label className={LABEL} htmlFor="gps-obs">Observação</label>
            <input id="gps-obs" className={INPUT} value={notes}
              onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        {mode === 'adiantada' && (
          <>
            <label className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3">
              <span>
                <span className="block text-sm font-extrabold text-[#16263f]">Aguardando o benefício</span>
                <span className="block text-[12px] text-[#6f83a0]">
                  A parcela de reembolso fica aguardando e não conta como atrasada até o INSS deferir.
                </span>
              </span>
              <input type="checkbox" className="h-5 w-5 accent-blue-600" checked={awaiting}
                onChange={(e) => setAwaiting(e.target.checked)} aria-label="Aguardando o benefício" />
            </label>
            <Note>
              Antes de gravar, confira: nasce uma parcela de reembolso GPS de <strong>{fmt(amount)}</strong>
              {competence ? <> (competência {competence})</> : null}, sem comissão. O total de GPS a
              receber neste contrato passa a <strong>{fmt(newReceivable)}</strong>.
            </Note>
          </>
        )}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
          <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
            {saving ? 'Gravando…' : mode === 'adiantada' ? 'Lançar GPS adiantada' : 'Cadastrar guia'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function PagarGuiaModal({
  guide, contract, onClose, userId, onDone,
}: {
  guide: GpsGuideRow | null; contract?: ContractRow | null; onClose: () => void
} & Scope) {
  const [paidBy, setPaidBy] = useState<'escritorio' | 'cliente'>('escritorio')
  const [paidDate, setPaidDate] = useState(getTodayBR())
  const [paidAmount, setPaidAmount] = useState(0)
  const [receiptFile, setReceiptFile] = useState('')
  const [saving, setSaving] = useState(false)
  const keyRef = useRef('')

  React.useEffect(() => {
    if (guide) {
      setPaidAmount(Number(guide.amount || 0))
      setPaidDate(getTodayBR())
      keyRef.current = newIdempotencyKey()
    }
  }, [guide])

  const save = async () => {
    if (!guide?.id || saving) return
    const scope = scopeOrToast()
    if (!scope) return
    if (!(paidAmount > 0) || !paidDate) { toast.error('Informe valor e data do pagamento.'); return }
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('app_pagar_guia_gps_v1', buildPagarGuiaArgs({
        guideId: guide.id, paidBy, paidDate, paidAmount, receiptFile,
        ...scope, userId, idempotencyKey: keyRef.current || newIdempotencyKey(),
      }))
      if (error) throw new Error(isMissingRelation(error) ? GPS_SQL_MISSING_MESSAGE : error.message)
      const parsed = parseGpsRpc(data, 'Pagamento da guia recusado pelo banco.')
      if (!parsed.ok) throw new Error(parsed.error)
      toast.success(paidBy === 'escritorio'
        ? 'Guia paga pelo escritório: nasceu a parcela de reembolso GPS.'
        : 'Guia marcada como paga pelo cliente.')
      onDone()
      onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao pagar a guia. Nada foi confirmado.')
    } finally { setSaving(false) }
  }

  return (
    <Modal isOpen={Boolean(guide)} onClose={onClose} title="Pagar guia de GPS" className="max-w-lg">
      {guide && (
        <div className="space-y-4">
          <p className="text-sm text-[#6f83a0]">
            {contract?.clients?.name || 'Cliente'} · competência {guide.competence || '—'} · vencimento{' '}
            {fmtDate(guide.due_date)} · {fmt(Number(guide.amount || 0))}. Se quem paga é o escritório,
            nasce a parcela de reembolso GPS no contrato (sem comissão, sem saída automática no Fluxo
            de Caixa — lance a saída manualmente).
          </p>
          <div>
            <label className={LABEL} htmlFor="pagar-quem">Quem pagou</label>
            <select id="pagar-quem" className={INPUT} value={paidBy}
              onChange={(e) => setPaidBy(e.target.value as 'escritorio' | 'cliente')}>
              <option value="escritorio">Escritório adiantou</option>
              <option value="cliente">Cliente pagou</option>
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={LABEL} htmlFor="pagar-data">Data do pagamento</label>
              <input id="pagar-data" type="date" className={INPUT} value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)} />
            </div>
            <div>
              <label className={LABEL}>Valor pago</label>
              <CurrencyField value={paidAmount} onChange={setPaidAmount} />
            </div>
          </div>
          <div>
            <label className={LABEL} htmlFor="pagar-comp">Comprovante (nome no Acervo)</label>
            <input id="pagar-comp" className={INPUT} value={receiptFile}
              onChange={(e) => setReceiptFile(e.target.value)} />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
            <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
              {saving ? 'Gravando…' : 'Registrar pagamento'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

/** Carteira de GPS: todas as guias dos contratos ativos, com filtros. */
export function CarteiraGpsModal({
  isOpen, onClose, contracts, today, canEdit, onOpenContract, onLancar, onPagar,
}: {
  isOpen: boolean; onClose: () => void; contracts: ContractRow[]; today: string
  canEdit: boolean; onOpenContract: (c: ContractRow) => void
  onLancar: () => void; onPagar: (g: GpsGuideRow, c: ContractRow) => void
}) {
  const [filter, setFilter] = useState<CarteiraFilter>('todas')
  const all = useMemo(() => {
    const rows: { c: ContractRow; g: GpsGuideRow }[] = []
    for (const c of contracts) for (const g of c.gps_guides || []) rows.push({ c, g })
    return rows.sort((a, b) => String(a.g.due_date || '').localeCompare(String(b.g.due_date || '')))
  }, [contracts])
  const open = all.filter(({ g }) => guideOpenBalance(g) > 0.005)
  const toPay = all.filter(({ g }) => String(g.status || '') === 'a_pagar')
  const reimbursed = all.reduce((s, { g }) => s + Number(g.reimbursed_amount || 0), 0)
  const list = all.filter(({ g }) => matchesCarteira(g, filter, today))
  const byClient = contracts
    .filter((c) => receivableGps(c) > 0.005)
    .sort((a, b) => receivableGps(b) - receivableGps(a))

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Carteira de GPS" className="max-w-4xl">
      <div className="space-y-4">
        <p className="text-sm text-[#6f83a0]">
          O controle de GPS de sempre, com o plus: o que o escritório adiantou, o que está a pagar e o
          que volta quando o benefício sair.
        </p>
        <div className="rounded-2xl border border-[#e3e8f2] bg-[#f6faff] p-4">
          <div className="text-sm font-extrabold text-[#16263f]">Pagou uma guia pela cliente?</div>
          <p className="mt-1 text-[13px] text-[#6f83a0]">
            Lance aqui o valor que o escritório adiantou — normalmente GPS de salário-maternidade. Vira
            uma <strong>parcela de reembolso GPS</strong> no contrato da cliente, numa gravação só e sem
            duplicar. Sem integração com o Fluxo de Caixa: a saída do pagamento da GPS você lança
            manualmente no Fluxo de Caixa.
          </p>
          {canEdit && (
            <button type="button" className={`${BTN_GRAD} mt-3 w-full sm:w-auto`} onClick={onLancar}>
              Lançar GPS adiantada pelo escritório
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SumBox label="Adiantado em aberto" value={fmt(open.reduce((s, { g }) => s + guideOpenBalance(g), 0))}
            hint={`${byClient.length} cliente(s)`} destaque />
          <SumBox label="Guias a pagar" value={fmt(toPay.reduce((s, { g }) => s + Number(g.amount || 0), 0))}
            hint={`${toPay.length} guia(s) · ${toPay.filter(({ g }) => guideDisplayStatus(g, today) === 'vencida').length} vencida(s)`} />
          <SumBox label="Já reembolsado" value={fmt(reimbursed)} />
          <SumBox label="Vencem em 7 dias"
            value={`${toPay.filter(({ g }) => String(g.due_date || '') >= today).length} guia(s)`} />
        </div>
        {byClient.length > 0 && (
          <div>
            <h4 className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#16263f]">
              Parcelas de reembolso GPS em aberto, por contrato
            </h4>
            <div className="divide-y divide-[#eef2f8] rounded-2xl border border-[#e3e8f2]">
              {byClient.map((c) => (
                <button key={c.id} type="button" onClick={() => onOpenContract(c)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#f6faff]">
                  <span>
                    <span className="block break-words text-sm font-bold text-[#16263f]">{c.clients?.name || 'Cliente'}</span>
                    <span className="block text-[11.5px] text-[#6f83a0]">
                      #{c.contractNumber || c.id} · {c.product || ''}
                    </span>
                  </span>
                  <span className="shrink-0 break-words text-right text-sm font-extrabold text-[#16263f]">{fmt(receivableGps(c))}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="ij-tabbar -mx-1 flex gap-2 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
          {CARTEIRA_FILTERS.map((f) => (
            <button key={f.key} type="button" onClick={() => setFilter(f.key)}
              className={filter === f.key
                ? 'min-h-11 lg:min-h-10 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-[13px] font-bold text-white'
                : 'min-h-11 lg:min-h-10 rounded-full border border-[#e3e8f2] bg-white px-4 py-2 text-[13px] font-bold text-[#6f83a0]'}>
              {f.label}
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <EmptyState icon={<Wallet size={24} />} title="Nenhuma guia aqui"
            text="Não há guias de GPS nesta situação no momento." />
        ) : (
          <div className="space-y-2">
            {list.map(({ c, g }) => {
              const st = guideDisplayStatus(g, today)
              return (
                <div key={`${c.id}-${g.id}`} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#e3e8f2] bg-white px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-extrabold text-[#16263f]">
                      {c.clients?.name || 'Cliente'} · competência {g.competence || '—'} · {fmt(Number(g.amount || 0))}
                    </div>
                    <div className="text-[11.5px] text-[#6f83a0]">
                      vencimento {fmtDate(g.due_date)}
                      {g.paid_date ? ` · paga em ${fmtDate(g.paid_date)}` : ''}
                      {guideOpenBalance(g) > 0.005 ? ` · aguardando reembolso de ${fmt(guideOpenBalance(g))}` : ''}
                      {g.guide_file ? ` · guia: ${g.guide_file}` : ''}
                      {g.receipt_file ? ` · comprovante: ${g.receipt_file}` : ''}
                    </div>
                  </div>
                  <Pill tone={st === 'vencida' ? 'atrasado' : st === 'reembolsada' || st === 'paga_cliente' ? 'paga' : st === 'a_pagar' ? 'aguardando' : 'gps'}>
                    {GPS_STATUS_LABEL[st] || st}
                  </Pill>
                  {canEdit && st !== 'reembolsada' && String(g.status || '') === 'a_pagar' && (
                    <button type="button" className={BTN_SOFT} onClick={() => onPagar(g, c)}>Pagar guia</button>
                  )}
                  <button type="button" className={BTN_SOFT} onClick={() => onOpenContract(c)}>Abrir contrato</button>
                </div>
              )
            })}
          </div>
        )}
        <div className="flex justify-end [&>*]:w-full sm:[&>*]:w-auto">
          <button type="button" className={BTN_GHOST} onClick={onClose}><X size={16} /> Fechar</button>
        </div>
      </div>
    </Modal>
  )
}
