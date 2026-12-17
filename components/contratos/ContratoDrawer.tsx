'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import toast from 'react-hot-toast'
import {
  Ban, FileText, Gift, History, PenLine, Receipt, ReceiptText, Wallet, X,
} from 'lucide-react'
import { Modal } from '@/components/Modal'
import { BirthdayCardGenerator } from '@/components/BirthdayCardGenerator'
import { normalizeChildSex } from '@/lib/birthdays'
import { supabase, processContractCancellation } from '@/lib/supabase'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { getTodayBR } from '@/lib/utils'
import {
  buildReceberParcelaArgs, newIdempotencyKey, parseReceberParcelaResult,
  RECEBER_V2_MISSING_MESSAGE,
} from '@/lib/receber-parcela'
import {
  buildEstornarPagamentoArgs, ESTORNAR_V2_MISSING_MESSAGE,
  parseEstornarPagamentoResult, selectablePaymentsForReversal,
} from '@/lib/estornar-pagamento'
import {
  canLaunchExpense, canProrrogarInstallment, canReceiveInstallment,
  cancelBlockReason, commissionGenerated, commissionTotal, countableBalance,
  defermentStatus, generalEditLockBanner, honorInstallments, honorTotal,
  installmentBalance, installmentKind, installmentLabel, installmentPathLabel,
  installmentTreeDepth, isDesdobrada, isMaternity,
  isPaidInstallment, nextChildPathLabel, nextInstallment, progressPercent,
  receivableDespesa, receivableGps, receivableHonor, receivableTotal,
  receivedDespesa, receivedExcedente, receivedGps, receivedHonor, receivedTotal,
  reversalMode, situacao, sortInstallmentTree, treeLeafFor,
  visibleInstallments, type ContractRow, type ExpenseRow, type GpsGuideRow,
  type InstallmentRow,
} from '@/lib/contratos-synapse'
import {
  ADVANCED_BY_LABEL, EXPENSE_STATUS_LABEL, expenseDisplayStatus,
  expenseOpenBalance, expenseTypeLabel, pickExpenseCategory,
} from '@/lib/despesas-financiadas'
import {
  buildAssinaturaArgs, buildDeferirArgs, buildProrrogarArgs,
  GPS_SQL_MISSING_MESSAGE, GPS_STATUS_LABEL, guideDisplayStatus,
  guideOpenBalance, isMissingRelation, parseGpsRpc, pickGpsCategory,
} from '@/lib/gps-plus'
import {
  Badges, BTN_DANGER, BTN_GHOST, BTN_GRAD, BTN_SOFT, CurrencyField, EmptyState,
  fmt, fmtDate, INPUT, Kv, LABEL, Note, Pill, SituacaoPill, Subhead, SumBox,
} from './ui'
import { LancarGpsModal, PagarGuiaModal } from './GpsModals'
import { LancarDespesaModal } from './DespesaModal'

type Aba = 'resumo' | 'parcelas' | 'gps' | 'despesas' | 'recebimentos' | 'documentos' | 'historico'
const ABAS: { key: Aba; label: string }[] = [
  { key: 'resumo', label: 'Resumo' },
  { key: 'parcelas', label: 'Parcelas' },
  { key: 'gps', label: 'GPS' },
  { key: 'despesas', label: 'Despesas' },
  { key: 'recebimentos', label: 'Recebimentos' },
  { key: 'documentos', label: 'Documentos' },
  { key: 'historico', label: 'Histórico' },
]
const PAYMENT_METHODS = ['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito', 'Transferência', 'Boleto', 'Cheque', 'Outro']

interface Props {
  contract: ContractRow | null
  today: string
  canEdit: boolean
  canReceive: boolean
  bankAccounts: { id: number; name: string }[]
  categories: { id: number; name: string }[]
  userId?: number | null
  lawyerName?: string
  diseaseNames?: string[]
  onClose: () => void
  onReload: () => void
  onEdit: (c: ContractRow) => void
}

export function ContratoDrawer(props: Props) {
  const { contract: c, today, canEdit, canReceive, onClose, onReload, onEdit } = props
  const [aba, setAba] = useState<Aba>('resumo')
  const [payments, setPayments] = useState<any[]>([])
  const [documents, setDocuments] = useState<any[] | null>(null)
  const [events, setEvents] = useState<any[] | null>(null)
  const [receiveInst, setReceiveInst] = useState<InstallmentRow | null>(null)
  const [prorrogarInst, setProrrogarInst] = useState<InstallmentRow | null>(null)
  const [estornarInst, setEstornarInst] = useState<InstallmentRow | null>(null)
  const [lancarGps, setLancarGps] = useState(false)
  const [lancarDespesa, setLancarDespesa] = useState(false)
  const [pagarGuia, setPagarGuia] = useState<GpsGuideRow | null>(null)
  const [assinatura, setAssinatura] = useState<'contrato' | 'procuracao' | null>(null)
  const [deferirOpen, setDeferirOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cardOpen, setCardOpen] = useState(false)

  const contractId = c?.id
  useEffect(() => { setAba('resumo'); setDocuments(null); setEvents(null) }, [contractId])

  const loadPayments = useCallback(async () => {
    if (!contractId) return
    const org = getSessionOrganizationId()
    const instIds = (c ? visibleInstallments(c) : []).map((i) => i.id).filter(Boolean)
    if (!instIds.length) { setPayments([]); return }
    let q = supabase.from('payments')
      .select('id, installment_id, amount, payment_date, description, type, account_id, category_id, payment_method, reverses_payment_id, bank_accounts(name), financial_categories(name)')
      .in('installment_id', instIds)
      .eq('environment', getAppEnv())
      .order('payment_date', { ascending: false })
    if (org) q = q.eq('organization_id', org)
    const { data } = await q
    setPayments(data || [])
  }, [contractId, c?.installments])

  useEffect(() => { if (contractId) void loadPayments() }, [contractId, loadPayments])

  useEffect(() => {
    if (!c || aba !== 'documentos' || documents !== null) return
    const org = getSessionOrganizationId()
    let q = supabase.from('generated_documents')
      .select('id, file_name, status, created_at, client_id')
      .eq('environment', getAppEnv())
      .order('created_at', { ascending: false })
      .limit(50)
    if (org) q = q.eq('organization_id', org)
    if (c.client_id) q = q.eq('client_id', c.client_id)
    q.then(({ data, error }: any) => setDocuments(error ? [] : (data || [])))
  }, [aba, c, documents])

  useEffect(() => {
    if (!c || aba !== 'historico' || events !== null) return
    const org = getSessionOrganizationId()
    let q = supabase.from('contract_gps_events')
      .select('id, type, description, created_at')
      .eq('contract_id', c.id)
      .eq('environment', getAppEnv())
      .order('created_at', { ascending: false })
      .limit(100)
    if (org) q = q.eq('organization_id', org)
    q.then(({ data, error }: any) => setEvents(error ? [] : (data || [])))
  }, [aba, c, events])

  if (!c) return null
  const sit = situacao(c, today)
  const prox = nextInstallment(c)
  const ativo = sit === 'ativo' || sit === 'atrasado'
  // Parcela (receber/prorrogar/estornar) e lançar despesa seguem permitidos
  // com o contrato quitado; só cancelado trava tudo. Edição geral e
  // cancelamento continuam só no contrato ativo.
  const naoCancelado = sit !== 'cancelado'
  const lockBanner = generalEditLockBanner(c, today)
  const expenses = c.expenses || []
  const despesasAberto = receivableDespesa(c)
  const despesasReembolsado = expenses.reduce(
    (sum, e) => sum + Number(e.reimbursed_amount || 0), 0)
  const def = defermentStatus(c)
  const defTxt = def === 'deferido'
    ? `Sim — deferido${c.inss_deferment_date ? ` em ${fmtDate(c.inss_deferment_date)}` : ''}`
    : def === 'indeferido'
      ? `Não — indeferido${c.inss_deferment_date ? ` em ${fmtDate(c.inss_deferment_date)}` : ''}`
      : def === 'nao_se_aplica' ? 'Não se aplica a esta área' : 'Ainda não — aguardando análise do INSS'
  const comTotal = commissionTotal(c)
  const comGerada = commissionGenerated(c)
  const guides = c.gps_guides || []
  const gpsAberto = receivableGps(c)
  const reembolsado = guides.reduce((s, g) => s + Number(g.reimbursed_amount || 0), 0)
  const aPagar = guides.filter((g) => String(g.status || '') === 'a_pagar')
    .reduce((s, g) => s + Number(g.amount || 0), 0)

  const resumoParcelas = (
    <>
      <Subhead>Parcelas — resumo</Subhead>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SumBox label="Honorários" value={fmt(honorTotal(c))}
          hint={`${honorInstallments(c).filter(isPaidInstallment).length} parcelas de honorários quitadas`} />
        <SumBox label="Recebido" value={fmt(receivedTotal(c))}
          hint={`honorários ${fmt(receivedHonor(c))} · GPS ${fmt(receivedGps(c))} · despesas ${fmt(receivedDespesa(c))}` + (receivedExcedente(c) > 0.005 ? ` · excedente ${fmt(receivedExcedente(c))}` : '')} />
        <SumBox label="Total a receber" value={fmt(receivableTotal(c))} destaque
          hint={`honorários ${fmt(receivableHonor(c))} + GPS ${fmt(receivableGps(c))} + despesas ${fmt(receivableDespesa(c))}`} />
        <SumBox label="Próxima parcela" value={prox ? fmtDate(prox.dueDate) : '—'}
          hint={prox ? `${installmentLabel(c, prox)} · ${fmt(countableBalance(visibleInstallments(c), prox))}` : 'nada em aberto'} />
      </div>
    </>
  )

  const linhaAssinatura = (kind: 'contrato' | 'procuracao', rotulo: string) => {
    const signed = kind === 'contrato' ? c.contractSigned : c.proxySigned
    const date = kind === 'contrato' ? c.contract_signed_at : c.proxy_signed_at
    const file = kind === 'contrato' ? c.contract_signed_file : c.proxy_signed_file
    return (
      <div className="mb-2 flex flex-wrap items-center gap-3 rounded-2xl border border-[#e3e8f2] bg-white px-3.5 py-3 sm:px-4">
        <div className="min-w-0 flex-1 basis-full min-[480px]:basis-auto">
          <div className="break-words text-sm font-extrabold text-[#16263f]">
            {rotulo}: {signed ? 'assinado' : 'ainda não assinado'}
          </div>
          <div className="ij-break text-[11.5px] text-[#6f83a0]">
            {signed
              ? `assinado${date ? ` em ${fmtDate(date)}` : ''}${file ? ` · ${file} · Acervo, pasta do cliente` : ''}`
              : 'registre a assinatura e guarde o arquivo no Acervo, na pasta do cliente'}
          </div>
        </div>
        <Pill tone={signed ? 'paga' : 'aguardando'}>{signed ? 'Assinado' : 'Pendente'}</Pill>
        {canEdit && ativo && (
          <button type="button" className={BTN_SOFT} onClick={() => setAssinatura(kind)}>
            <PenLine size={15} /> {signed ? 'Atualizar' : 'Registrar assinatura'}
          </button>
        )}
      </div>
    )
  }

  const linhaParcela = (i: InstallmentRow) => {
    const all = visibleInstallments(c)
    const kind = installmentKind(i)
    const paga = isPaidInstallment(i)
    const desdobrada = isDesdobrada(all, i)
    const folha = desdobrada ? treeLeafFor(all, i) : i
    const saldoFolha = countableBalance(all, folha)
    const modoEstorno = reversalMode(all, i)
    const podeReceber = canReceiveInstallment(all, i)
    const vencida = podeReceber && !i.awaiting_benefit
      && String(i.dueDate || '') < today
      && !['prorrogada', 'prorrogado'].includes(String(i.status || '').toLowerCase())
    const statusNorm = String(i.status || '').trim().toLowerCase()
    const rot = desdobrada ? 'Desdobrada'
      : paga ? (kind === 'gps' || kind === 'despesa' ? 'Reembolsada' : 'Paga')
      : i.awaiting_benefit ? 'Aguardando benefício' : vencida ? 'Vencida'
      : statusNorm === 'parcial' ? 'Parcial'
      : statusNorm.startsWith('prorrog') ? 'Prorrogada'
      : statusNorm.startsWith('estornad') ? 'Estornada' : 'Em aberto'
    const pay = payments.find((p) => p.installment_id === i.id && String(p.type || 'payment') === 'payment')
    return (
      <div key={i.id ?? `${i.installmentNumber}-${i.dueDate}`}
        style={{ marginLeft: `${Math.min(3, installmentTreeDepth(i)) * 14}px` }}
        className={`mb-2 flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 ${
          desdobrada ? 'border-[#e3e8f2] bg-[#f9fbfe]'
            : kind === 'gps' ? 'border-cyan-200 bg-cyan-50/50'
            : kind === 'despesa' ? 'border-amber-200 bg-amber-50/50'
            : 'border-[#e3e8f2] bg-white'}`}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#16263f]">
            {installmentLabel(c, i)} · {fmt(Number(i.amount || 0))}
            <Pill tone={kind}>{kind === 'gps' ? 'Reembolso GPS' : kind === 'despesa' ? 'Reembolso de despesa' : kind === 'excedente' ? 'Excedente' : 'Honorários'}</Pill>
            {desdobrada && <Pill tone="neutro">Desdobrada</Pill>}
          </div>
          <div className="mt-0.5 ij-break text-[11.5px] text-[#6f83a0]">
            {kind === 'gps' ? 'vencimento da guia / previsão de reembolso '
              : kind === 'despesa' ? 'vencimento do reembolso ' : 'vencimento '}
            {fmtDate(i.dueDate)}
            {kind === 'gps' || kind === 'despesa' || kind === 'excedente' ? ' · sem comissão' : ''}
            {Number(i.amountPaid || 0) > 0 ? ` · pago ${fmt(Number(i.amountPaid))}` : ''}
            {desdobrada
              ? ` · saldo na ${installmentPathLabel(folha)}${saldoFolha > 0.005 ? ` (${fmt(saldoFolha)})` : ''} — receba e prorrogue na folha`
              : podeReceber ? ` · saldo ${fmt(countableBalance(all, i))}` : ''}
            {paga && !desdobrada && pay ? ` · recebida em ${fmtDate(pay.payment_date)}${pay.payment_method ? ` via ${pay.payment_method}` : ''}${pay.bank_accounts?.name ? ` (${pay.bank_accounts.name})` : ''}` : ''}
            {statusNorm.startsWith('prorrog') ? ' · prorrogada' : ''}
            {modoEstorno === 'bloqueado'
              ? ' · para estornar, desfaça primeiro o nível da folha (um nível por vez)' : ''}
          </div>
        </div>
        <Pill tone={desdobrada ? 'neutro' : paga ? 'paga' : i.awaiting_benefit ? 'aguardando' : vencida ? 'atrasado' : 'aberta'}>{rot}</Pill>
        {naoCancelado && podeReceber && (
          <span className="flex w-full flex-wrap gap-2 sm:w-auto [&>*]:flex-1 [&>*]:justify-center sm:[&>*]:flex-none">
            {canReceive && (
              <button type="button" className={BTN_SOFT} onClick={() => setReceiveInst(i)}>
                {kind === 'gps' || kind === 'despesa' ? 'Receber reembolso' : 'Receber'}
              </button>
            )}
            {canEdit && canProrrogarInstallment(all, i) && (
              <button type="button" className={BTN_SOFT} onClick={() => setProrrogarInst(i)}>
                Prorrogar
              </button>
            )}
          </span>
        )}
        {naoCancelado && canReceive && (modoEstorno === 'estornar' || modoEstorno === 'desfazer') && (
          <button type="button" className={BTN_SOFT} onClick={() => setEstornarInst(i)}>
            {modoEstorno === 'desfazer' ? 'Desfazer desdobramento' : 'Estornar'}
          </button>
        )}
      </div>
    )
  }

  const linhaGuia = (g: GpsGuideRow) => {
    const st = guideDisplayStatus(g, today)
    return (
      <div key={g.id} className="mb-2 flex flex-wrap items-center gap-3 rounded-2xl border border-[#e3e8f2] bg-white px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-extrabold text-[#16263f]">
            Guia competência {g.competence || '—'} · {fmt(Number(g.amount || 0))}
          </div>
          <div className="ij-break text-[11.5px] text-[#6f83a0]">
            vencimento {fmtDate(g.due_date)}
            {g.paid_date ? ` · paga em ${fmtDate(g.paid_date)}${g.paid_by === 'escritorio' ? ' pelo escritório' : ' pelo cliente'}` : ''}
            {guideOpenBalance(g) > 0.005 ? ` · aguardando reembolso de ${fmt(guideOpenBalance(g))}` : ''}
            {g.guide_file ? ` · guia: ${g.guide_file}` : ''}
            {g.receipt_file ? ` · comprovante: ${g.receipt_file}` : ''}
            {g.notes ? ` · ${g.notes}` : ''}
          </div>
        </div>
        <Pill tone={st === 'vencida' ? 'atrasado' : st === 'reembolsada' || st === 'paga_cliente' ? 'paga' : st === 'a_pagar' ? 'aguardando' : 'gps'}>
          {GPS_STATUS_LABEL[st] || st}
        </Pill>
        {canEdit && ativo && String(g.status || '') === 'a_pagar' && (
          <button type="button" className={BTN_SOFT} onClick={() => setPagarGuia(g)}>Pagar guia</button>
        )}
      </div>
    )
  }

  const linhaDespesa = (e: ExpenseRow) => {
    const st = expenseDisplayStatus(e, today)
    const all = visibleInstallments(c)
    const inst = all.find((i) => i.id === e.installment_id)
    // Despesa desdobrada: receber/prorrogar na folha; desfazer/estornar no nó.
    const folha = inst ? treeLeafFor(all, inst) : null
    const modoEstorno = inst ? reversalMode(all, inst) : null
    return (
      <div key={e.id} className="mb-2 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/50 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-extrabold text-[#16263f]">
            {expenseTypeLabel(e.type)} · {e.description || 'Despesa financiada'} · {fmt(Number(e.amount || 0))}
          </div>
          <div className="ij-break text-[11.5px] text-[#6f83a0]">
            adiantada em {fmtDate(e.advanced_date)}
            {e.advanced_by ? ` · ${ADVANCED_BY_LABEL[e.advanced_by as keyof typeof ADVANCED_BY_LABEL] || e.advanced_by}${e.advanced_by_name ? ` (${e.advanced_by_name})` : ''}` : ''}
            {' '}· vencimento do reembolso {fmtDate(e.due_date)}
            {expenseOpenBalance(e) > 0.005
              ? ` · aguardando reembolso de ${fmt(expenseOpenBalance(e))}` : ''}
            {Number(e.reimbursed_amount || 0) > 0.005
              ? ` · já reembolsado ${fmt(Number(e.reimbursed_amount))}` : ''}
            {e.receipt_file ? ` · comprovante: ${e.receipt_file} · Acervo, pasta do cliente` : ' · sem comprovante anexado'}
            {e.notes ? ` · ${e.notes}` : ''}
          </div>
        </div>
        <Pill tone={st === 'vencida' ? 'atrasado' : st === 'reembolsada' ? 'paga' : 'despesa'}>
          {st === 'vencida' ? 'Vencida' : EXPENSE_STATUS_LABEL[st] || st}
        </Pill>
        {naoCancelado && canReceive && folha && canReceiveInstallment(all, folha) && (
          <button type="button" className={BTN_SOFT} onClick={() => setReceiveInst(folha)}>
            Receber reembolso
          </button>
        )}
        {naoCancelado && canEdit && folha && canProrrogarInstallment(all, folha) && (
          <button type="button" className={BTN_SOFT} onClick={() => setProrrogarInst(folha)}>
            Prorrogar
          </button>
        )}
        {naoCancelado && canReceive && inst &&
          (modoEstorno === 'estornar' || modoEstorno === 'desfazer') && (
          <button type="button" className={BTN_SOFT} onClick={() => setEstornarInst(inst)}>
            {modoEstorno === 'desfazer' ? 'Desfazer desdobramento' : 'Estornar'}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={`Contrato de ${c.clients?.name || ''}`}>
      <button type="button" aria-label="Fechar detalhe" onClick={onClose}
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" />
      <aside className="absolute inset-x-0 bottom-0 flex max-h-[94dvh] flex-col overflow-y-auto overscroll-contain rounded-t-3xl bg-white shadow-2xl sm:inset-x-auto sm:bottom-0 sm:right-0 sm:top-0 sm:max-h-none sm:w-[min(860px,94vw)] sm:overflow-hidden sm:rounded-none">
        <div className="shrink-0 border-b border-[#e3e8f2] px-4 pb-4 pt-4 sm:px-6">
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-200 sm:hidden" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#6f83a0]">
                #{c.contractNumber || c.id} · {c.lawArea || 'Área não informada'}
              </div>
              <h2 className="mt-0.5 break-words text-[22px] font-extrabold tracking-tight text-[#16263f]">
                {c.clients?.name || 'Cliente não vinculado'}
              </h2>
              <div className="text-[12.5px] text-[#6f83a0]">
                {c.product || 'Produto não informado'} · criado em {fmtDate(c.created_at)}
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="Fechar detalhe"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#e3e8f2] text-[#6f83a0] hover:bg-[#f6faff]">
              <X size={18} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <SituacaoPill situacao={sit} />
            <Badges contract={c} />
            <span className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto [&>*]:flex-1 [&>*]:justify-center sm:[&>*]:flex-none">
              {canEdit && canLaunchExpense(c) && (
                <button type="button" className={BTN_SOFT} onClick={() => setLancarDespesa(true)}>
                  <ReceiptText size={15} /> Lançar despesa financiada
                </button>
              )}
              {canEdit && ativo && (
                <button type="button" className={BTN_SOFT} onClick={() => onEdit(c)}>Editar caso</button>
              )}
              {canEdit && ativo && (
                <button type="button" className={BTN_SOFT} onClick={() => setCancelOpen(true)}>
                  <Ban size={15} /> Cancelar contrato
                </button>
              )}
            </span>
          </div>
          {lockBanner && <Note warn>{lockBanner}</Note>}
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SumBox label="Honorários contratados" value={fmt(honorTotal(c))} />
            <SumBox label="Recebido" value={fmt(receivedTotal(c))}
              hint={`honorários ${fmt(receivedHonor(c))} · GPS ${fmt(receivedGps(c))} · despesas ${fmt(receivedDespesa(c))}` + (receivedExcedente(c) > 0.005 ? ` · excedente ${fmt(receivedExcedente(c))}` : '')} />
            <SumBox label="Total a receber" value={fmt(receivableTotal(c))} destaque
              hint={`honorários ${fmt(receivableHonor(c))} + GPS ${fmt(receivableGps(c))} + despesas ${fmt(receivableDespesa(c))}`} />
            <SumBox label="Próxima parcela" value={prox ? fmtDate(prox.dueDate) : '—'}
              hint={prox ? `${installmentLabel(c, prox)} · ${fmt(countableBalance(visibleInstallments(c), prox))}` : undefined} />
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#e8eef5]" aria-hidden="true">
            <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500"
              style={{ width: `${progressPercent(c)}%` }} />
          </div>
          <div className="ij-tabbar -mx-1 mt-4 flex gap-1.5 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="tablist" aria-label="Abas do contrato">
            {ABAS.map((a) => (
              <button key={a.key} type="button" role="tab" aria-selected={aba === a.key}
                onClick={() => setAba(a.key)}
                className={aba === a.key
                  ? 'min-h-11 lg:min-h-10 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-[13px] font-bold text-white'
                  : 'min-h-11 lg:min-h-10 rounded-full border border-[#e3e8f2] bg-white px-4 py-2 text-[13px] font-bold text-[#6f83a0] hover:bg-[#f6faff]'}>
                {a.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:min-h-0 sm:flex-1 sm:overflow-y-auto sm:px-6">
          {aba === 'resumo' && (
            <div>
              <Subhead hint="cadastro em Parceiros, papel Cliente">Cliente e caso</Subhead>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Kv label="Cliente" value={c.clients?.name || '—'} />
                <Kv label="CPF" value={c.clients?.document || '—'} />
                <Kv label="Advogado responsável" value={props.lawyerName || '—'} />
                <Kv label="Área" value={c.lawArea || '—'} />
                <Kv label="Produto" value={c.product || '—'} />
                <Kv label="Doenças ligadas" value={props.diseaseNames?.length ? props.diseaseNames.join(', ') : 'Nenhuma'} />
                <Kv label="Pró-bono" value={c.isProBono ? 'Sim — sem honorários' : 'Não'} />
                <Kv label="Financiado" value={c.isFinanced ? `Sim${c.financed_by ? ` — ${c.financed_by}` : ''}` : 'Não'} />
              </div>
              <Subhead>Benefício e processo</Subhead>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Kv label="Número do benefício (NB)" value={c.inssNB || 'Ainda sem NB'} />
                <Kv label="Número do requerimento (INSS)" value={c.inssProtocol || 'Ainda sem requerimento'} />
                <Kv label="Deferimento do INSS" value={defTxt} />
                <Kv label="Número do processo judicial" value={c.processNumber || 'Ainda sem processo judicial'} />
              </div>
              {canEdit && ativo && (
                <button type="button" className={`${BTN_SOFT} mt-3`} onClick={() => setDeferirOpen(true)}>
                  Registrar deferimento / benefício
                </button>
              )}
              {isMaternity(c) && (
                <div className="mt-6 rounded-[18px] border border-pink-200 bg-pink-50/60 p-4">
                  <Subhead>Salário-maternidade — bebê</Subhead>
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <Kv label="Previsão de nascimento (bebê)" value={c.childbirthDate ? fmtDate(c.childbirthDate) : 'Ainda sem previsão'} />
                    <Kv label="Nascimento do recém-nascido" value={c.rn_birth_date ? fmtDate(c.rn_birth_date) : 'Ainda não nasceu / não informado'} />
                    <Kv label="Nome do recém-nascido" value={c.rn_name || 'Ainda sem nome informado'} />
                    <Kv label="Sexo da criança" value={normalizeChildSex(c.rn_sex) || 'Feminino'} />
                  </div>
                  <button type="button" onClick={() => setCardOpen(true)}
                    className={`mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-5 sm:w-auto py-2.5 text-sm font-extrabold text-white hover:brightness-105 ${normalizeChildSex(c.rn_sex) === 'Masculino' ? 'bg-blue-600 shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]' : 'bg-pink-500 shadow-[0_8px_18px_-8px_rgba(236,72,153,.55)]'}`}>
                    <Gift size={16} /> Gerar Card
                  </button>
                </div>
              )}
              {String(c.lawArea || '').toLowerCase().includes('previdenci') && (
                <Note>
                  Senha do Meu INSS não fica nesta tela: ela vive no <strong>cofre da área
                  Previdenciário</strong>, com acesso só de quem a área permite e registro de cada abertura.
                </Note>
              )}
              <Subhead>Assinaturas</Subhead>
              {linhaAssinatura('contrato', 'Contrato de honorários')}
              {linhaAssinatura('procuracao', 'Procuração')}
              <Subhead>Comissão do indicador</Subhead>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                <Kv label="Indicador" value={c.indicators?.name ? `${c.indicators.name} (papel Indicador em Parceiros)` : 'Sem indicador'} />
                <Kv label="Base da comissão (digitada)" value={c.indicator_id
                  ? `${fmt(Number(c.base_comissao || 0))}${Number(c.base_comissao || 0) < honorTotal(c) ? ` — abaixo do valor fechado (${fmt(honorTotal(c))}), como você definiu` : ''}`
                  : '—'} />
                <Kv label="Percentual sobre a base digitada" value={c.indicator_id ? `${Number(c.commissionPercent || 0)}%` : '—'} />
                <Kv label="Valor da comissão" value={c.indicator_id ? fmt(comTotal) : '—'} />
                <Kv label="Já gerada / a gerar" value={c.indicator_id
                  ? `${fmt(comGerada)} gerada · ${fmt(Math.max(0, comTotal - comGerada))} a gerar conforme o cliente paga`
                  : '—'} />
              </div>
              {resumoParcelas}
              {expenses.length > 0 && (
                <div className="mt-6 rounded-[18px] border border-amber-200 bg-amber-50/50 p-4">
                  <h4 className="text-sm font-extrabold text-[#16263f]">Despesas financiadas deste contrato</h4>
                  <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <SumBox label="Aguardando reembolso" value={fmt(despesasAberto)} destaque />
                    <SumBox label="Já reembolsado" value={fmt(despesasReembolsado)} />
                    <SumBox label="Despesas lançadas" value={String(expenses.length)} />
                    <SumBox label="Financiado" value={c.isFinanced ? 'Sim' : 'Não'} />
                  </div>
                  <button type="button" className={`${BTN_SOFT} mt-3`} onClick={() => setAba('despesas')}>
                    Abrir aba Despesas
                  </button>
                </div>
              )}
              {guides.length > 0 && (
                <div className="mt-6 rounded-[18px] border border-[#e3e8f2] bg-[#f9fbfe] p-4">
                  <h4 className="text-sm font-extrabold text-[#16263f]">GPS — carteira deste contrato</h4>
                  <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <SumBox label="Adiantado em aberto" value={fmt(gpsAberto)} destaque />
                    <SumBox label="Guias a pagar" value={fmt(aPagar)} />
                    <SumBox label="Já reembolsado" value={fmt(reembolsado)} />
                    <SumBox label="Deferimento INSS" value={def === 'deferido' ? 'Deferido' : def === 'aguardando' ? 'Aguardando' : '—'} />
                  </div>
                  <button type="button" className={`${BTN_SOFT} mt-3`} onClick={() => setAba('gps')}>
                    Abrir aba GPS
                  </button>
                </div>
              )}
              {c.observations && (
                <>
                  <Subhead>Observações</Subhead>
                  <p className="ij-break whitespace-pre-wrap text-sm text-[#40597a]">{c.observations}</p>
                </>
              )}
            </div>
          )}

          {aba === 'parcelas' && (
            <div>
              <p className="mb-4 text-[12.5px] text-[#6f83a0]">
                Todas as parcelas deste contrato: <strong>honorários</strong>,{' '}
                <strong>reembolso GPS</strong> e <strong>reembolso de despesa financiada</strong> (cada
                adiantamento é uma parcela própria, sem comissão). Recebimento parcial desdobra:
                a parcela fecha como Desdobrada e o saldo mora na folha (1 → 1.1 → 1.1.1) — é na
                folha que se recebe e se usa <strong>Prorrogar</strong> (muda a data esperada e
                guarda o motivo no histórico). Parcela paga é imutável — só volta por estorno ou
                Desfazer desdobramento, um nível por vez.
              </p>
              {resumoParcelas}
              <div className="mt-5">
                {visibleInstallments(c).length
                  ? sortInstallmentTree(visibleInstallments(c)).map(linhaParcela)
                  : <p className="text-sm text-[#6f83a0]">Nenhuma parcela neste contrato.</p>}
              </div>
              {canEdit && naoCancelado && (
                <>
                  <span className="mt-4 flex flex-wrap gap-2 [&>*]:w-full sm:[&>*]:w-auto">
                    {ativo && (
                      <button type="button" className={BTN_GRAD} onClick={() => setLancarGps(true)}>
                        Lançar GPS adiantada pelo escritório
                      </button>
                    )}
                    <button type="button" className={BTN_GRAD} onClick={() => setLancarDespesa(true)}>
                      <ReceiptText size={16} /> Lançar despesa financiada
                    </button>
                  </span>
                  <Note>
                    Lançar um adiantamento cria <strong>mais uma parcela</strong> nesta lista, do tipo
                    reembolso — o total a receber sobe na hora, sem mexer nas parcelas de honorários
                    nem em parcela já recebida. Vale mesmo com o contrato quitado.
                  </Note>
                </>
              )}
            </div>
          )}

          {aba === 'gps' && (
            <div>
              {guides.length === 0 ? (
                <EmptyState icon={<Wallet size={24} />} title="Este contrato não tem GPS"
                  text="Se o cliente passar a contribuir, cadastre a primeira guia: dá para escolher se quem paga é o cliente ou se o escritório adianta e recebe de volta quando o benefício sair."
                  action={canEdit && ativo ? (
                    <button type="button" className={BTN_GRAD} onClick={() => setLancarGps(true)}>
                      Lançar GPS adiantada pelo escritório
                    </button>
                  ) : undefined} />
              ) : (
                <>
                  <div className="rounded-[18px] border border-[#e3e8f2] bg-[#f6faff] p-4">
                    <div className="text-sm font-extrabold text-[#16263f]">Pagou uma guia pela cliente?</div>
                    <p className="mt-1 text-[13px] text-[#6f83a0]">
                      Lance o valor que o escritório adiantou{isMaternity(c) ? <> — neste contrato, GPS de <strong>salário-maternidade</strong></> : null}.
                      Antes de gravar, a tela mostra a <strong>parcela de reembolso GPS que vai nascer</strong> e
                      o novo total a receber; ao gravar, guia baixada, parcela de reembolso e extrato de GPS
                      nascem numa gravação só. Sem integração com o Fluxo de Caixa: a saída do pagamento da
                      GPS você lança manualmente no Fluxo de Caixa.
                    </p>
                    {canEdit && ativo && (
                      <button type="button" className={`${BTN_GRAD} mt-3 w-full sm:w-auto`} onClick={() => setLancarGps(true)}>
                        Lançar GPS adiantada pelo escritório
                      </button>
                    )}
                  </div>
                  <p className="mb-4 mt-4 text-[12.5px] text-[#6f83a0]">
                    O controle de GPS que já existia, com o plus do adiantamento: quando o escritório paga a
                    guia, o valor vira uma <strong>parcela de reembolso GPS</strong> neste contrato e volta
                    quando o benefício sair, baixando essa parcela — tudo rastreado no extrato abaixo.
                  </p>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <SumBox label="Adiantado em aberto" value={fmt(gpsAberto)} destaque />
                    <SumBox label="Guias a pagar" value={fmt(aPagar)} />
                    <SumBox label="Já reembolsado" value={fmt(reembolsado)} />
                    <SumBox label="Deferimento INSS" value={def === 'deferido' ? 'Deferido' : def === 'aguardando' ? 'Aguardando' : '—'} />
                  </div>
                  {def === 'aguardando' && gpsAberto > 0.005 && ativo && (
                    <>
                      <Note warn>
                        Há {fmt(gpsAberto)} em parcelas de reembolso GPS aguardando o benefício. Quando o
                        INSS deferir e o cliente receber, registre aqui: as parcelas aguardando passam a
                        “reembolso liberado” de uma vez só.
                      </Note>
                      {canEdit && (
                        <button type="button" className={`${BTN_GRAD} mt-3 w-full sm:w-auto`} onClick={() => setDeferirOpen(true)}>
                          Benefício deferido / cliente recebeu
                        </button>
                      )}
                    </>
                  )}
                  <Subhead>Guias</Subhead>
                  {[...guides]
                    .sort((a, b) => String(b.due_date || '').localeCompare(String(a.due_date || '')))
                    .map(linhaGuia)}
                  <Subhead>Extrato de GPS</Subhead>
                  <div className="divide-y divide-[#eef2f8] rounded-2xl border border-[#e3e8f2]">
                    {guides.map((g) => (
                      <div key={`x-${g.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                        <span className="text-[#40597a]">
                          Competência {g.competence || '—'} · {GPS_STATUS_LABEL[guideDisplayStatus(g, today)] || g.status}
                          {g.paid_date ? ` · paga em ${fmtDate(g.paid_date)}` : ''}
                        </span>
                        <span className="font-extrabold text-[#16263f]">{fmt(Number(g.paid_amount ?? g.amount ?? 0))}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {aba === 'despesas' && (
            <div>
              {expenses.length === 0 ? (
                <EmptyState icon={<ReceiptText size={24} />} title="Nenhuma despesa financiada ainda"
                  text="GPS, autenticação, xerox, deslocamento, combustível ou outra despesa adiantada pelo cliente vira uma parcela própria de reembolso neste contrato, sem comissão — mesmo com parcela já recebida ou contrato quitado."
                  action={canEdit && canLaunchExpense(c) ? (
                    <button type="button" className={BTN_GRAD} onClick={() => setLancarDespesa(true)}>
                      <ReceiptText size={16} /> Lançar despesa financiada
                    </button>
                  ) : undefined} />
              ) : (
                <>
                  <p className="mb-4 text-[12.5px] text-[#6f83a0]">
                    Cada despesa adiantada é uma <strong>parcela própria de reembolso</strong>, ao lado
                    das de honorários e sem comissão. Receber, prorrogar e estornar
                    funcionam como em qualquer parcela; despesa já reembolsada só volta por estorno.
                    Sem saída automática no Fluxo de Caixa e sem conta/saldo de cliente.
                  </p>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <SumBox label="Aguardando reembolso" value={fmt(despesasAberto)} destaque />
                    <SumBox label="Já reembolsado" value={fmt(despesasReembolsado)} />
                    <SumBox label="Despesas lançadas" value={String(expenses.length)} />
                    <SumBox label="Financiado" value={c.isFinanced ? 'Sim — automático' : 'Não'} />
                  </div>
                  <Subhead>Despesas</Subhead>
                  {[...expenses]
                    .sort((a, b) => String(b.advanced_date || '').localeCompare(String(a.advanced_date || '')))
                    .map(linhaDespesa)}
                  {canEdit && canLaunchExpense(c) && (
                    <button type="button" className={`${BTN_GRAD} mt-4 w-full sm:w-auto`} onClick={() => setLancarDespesa(true)}>
                      <ReceiptText size={16} /> Lançar despesa financiada
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {aba === 'recebimentos' && (
            <div>
              {resumoParcelas}
              {payments.length === 0 ? (
                <EmptyState icon={<Receipt size={24} />} title="Nenhum recebimento ainda"
                  text="Quando uma parcela for recebida, ela aparece aqui no extrato, com data, forma e conta." />
              ) : (
                <>
                  <p className="mb-4 mt-4 text-[12.5px] text-[#6f83a0]">
                    Extrato de recebimentos deste contrato: parcelas de honorários, de reembolso GPS e
                    de reembolso de despesa baixadas. Estornar devolve o valor para a conta original e
                    reabre a parcela.
                  </p>
                  {payments.map((p) => {
                    const inst = visibleInstallments(c).find((i) => i.id === p.installment_id)
                    const kind = inst ? installmentKind(inst) : 'honorarios'
                    const reversal = String(p.type || '') === 'reversal'
                    return (
                      <div key={p.id} className={`mb-2 flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3 ${
                        kind === 'gps' ? 'border-cyan-200 bg-cyan-50/50'
                          : kind === 'despesa' ? 'border-amber-200 bg-amber-50/50'
                          : 'border-[#e3e8f2] bg-white'}`}>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#16263f]">
                            {reversal ? 'Estorno' : 'Recebimento'} · {fmt(Number(p.amount || 0))}
                            <Pill tone={kind}>{kind === 'gps' ? 'Reembolso GPS' : kind === 'despesa' ? 'Reembolso de despesa' : kind === 'excedente' ? 'Excedente' : 'Honorários'}</Pill>
                          </div>
                          <div className="ij-break text-[11.5px] text-[#6f83a0]">
                            {fmtDate(p.payment_date)}
                            {p.payment_method ? ` · ${p.payment_method}` : ''}
                            {p.bank_accounts?.name ? ` · ${p.bank_accounts.name}` : ''}
                            {p.financial_categories?.name ? ` · ${p.financial_categories.name}` : ''}
                            {inst ? ` · ${installmentLabel(c, inst)}` : ''}
                            {p.description ? ` · ${p.description}` : ''}
                          </div>
                        </div>
                        {canReceive && naoCancelado && inst && !reversal &&
                          ['estornar', 'desfazer'].includes(reversalMode(visibleInstallments(c), inst) || '') && (
                          <button type="button" className={BTN_SOFT} onClick={() => setEstornarInst(inst)}>
                            {reversalMode(visibleInstallments(c), inst) === 'desfazer'
                              ? 'Desfazer desdobramento' : 'Estornar'}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </>
              )}
            </div>
          )}

          {aba === 'documentos' && (
            <div>
              <p className="mb-4 text-[12.5px] text-[#6f83a0]">
                Documentos gerados para este cliente, guardados no Acervo na pasta do cliente.
                Contrato e procuração assinados aparecem na aba Resumo.
              </p>
              {documents === null ? (
                <p className="text-sm text-[#6f83a0]">Carregando documentos…</p>
              ) : documents.length === 0 ? (
                <EmptyState icon={<FileText size={24} />} title="Nenhum documento gerado ainda"
                  text="Gere o contrato, a procuração e os demais documentos na tela de Documentos; eles ficam no Acervo, na pasta do cliente."
                  action={<Link href="/documentos" className={BTN_GRAD}>Abrir Documentos</Link>} />
              ) : (
                <>
                  <div className="divide-y divide-[#eef2f8] rounded-2xl border border-[#e3e8f2]">
                    {documents.map((d) => (
                      <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-bold text-[#16263f]">
                            {d.file_name || `Documento #${d.id}`}
                          </span>
                          <span className="block ij-break text-[11.5px] text-[#6f83a0]">
                            {fmtDate(d.created_at)}{d.status ? ` · ${d.status}` : ''}
                          </span>
                        </span>
                        <Link href="/documentos" className={BTN_SOFT}>Abrir no Acervo</Link>
                      </div>
                    ))}
                  </div>
                  <Link href="/documentos" className={`${BTN_GRAD} mt-4 w-full sm:w-auto`}>Gerar documento</Link>
                </>
              )}
            </div>
          )}

          {aba === 'historico' && (
            <div>
              {events === null ? (
                <p className="text-sm text-[#6f83a0]">Carregando histórico…</p>
              ) : events.length === 0 && payments.length === 0 ? (
                <EmptyState icon={<History size={24} />} title="Sem histórico ainda"
                  text="Lançamentos de GPS, assinaturas, deferimento, prorrogações e recebimentos aparecem aqui." />
              ) : (
                <div className="space-y-2">
                  {(events || []).map((e) => (
                    <div key={`e-${e.id}`} className="rounded-2xl border border-[#e3e8f2] bg-white px-4 py-3">
                      <div className="text-sm font-bold text-[#16263f]">{e.description || e.type}</div>
                      <div className="ij-break text-[11.5px] text-[#6f83a0]">{fmtDate(e.created_at)}</div>
                    </div>
                  ))}
                  {payments.map((p) => (
                    <div key={`p-${p.id}`} className="rounded-2xl border border-[#e3e8f2] bg-white px-4 py-3">
                      <div className="text-sm font-bold text-[#16263f]">
                        {String(p.type || '') === 'reversal' ? 'Estorno' : 'Recebimento'} de {fmt(Number(p.amount || 0))}
                      </div>
                      <div className="ij-break text-[11.5px] text-[#6f83a0]">
                        {fmtDate(p.payment_date)}{p.description ? ` · ${p.description}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      <ReceiveModal inst={receiveInst} contract={c}
        bankAccounts={props.bankAccounts} categories={props.categories} userId={props.userId}
        onClose={() => setReceiveInst(null)}
        onDone={() => { onReload(); void loadPayments() }} />
      <ProrrogarModal inst={prorrogarInst} contract={c} userId={props.userId}
        onClose={() => setProrrogarInst(null)} onDone={onReload} />
      <EstornarModal inst={estornarInst} contract={c} userId={props.userId}
        onClose={() => setEstornarInst(null)}
        onDone={() => { onReload(); void loadPayments() }} />
      <LancarGpsModal isOpen={lancarGps} onClose={() => setLancarGps(false)}
        contracts={[c]} fixedContract={c} userId={props.userId} onDone={onReload} />
      <LancarDespesaModal isOpen={lancarDespesa} onClose={() => setLancarDespesa(false)}
        contracts={[c]} fixedContract={c} userId={props.userId} onDone={onReload} />
      <PagarGuiaModal guide={pagarGuia} contract={c} onClose={() => setPagarGuia(null)}
        userId={props.userId} onDone={onReload} />
      <AssinaturaModal kind={assinatura} contract={c} userId={props.userId}
        onClose={() => setAssinatura(null)} onDone={onReload} />
      <DeferirModal isOpen={deferirOpen} contract={c} userId={props.userId}
        onClose={() => setDeferirOpen(false)} onDone={onReload} />
      <CancelModal isOpen={cancelOpen} contract={c} userId={props.userId}
        onClose={() => setCancelOpen(false)}
        onDone={() => { onReload(); onClose() }} />
      {cardOpen && (
        <BirthdayCardGenerator
          clientName={c.rn_name || 'Recém-nascido'}
          clientId={`maternity_${c.id}`}
          childSex={normalizeChildSex(c.rn_sex) ?? 'Feminino'}
          onClose={() => setCardOpen(false)}
        />
      )}
    </div>
  )
}

function scopeOrToast() {
  const organizationId = getSessionOrganizationId()
  if (!organizationId) {
    toast.error('Organização ativa não identificada na sessão. Nada foi gravado.')
    return null
  }
  return { environment: getAppEnv(), organizationId }
}

function ReceiveModal({
  inst, contract, bankAccounts, categories, userId, onClose, onDone,
}: {
  inst: InstallmentRow | null; contract: ContractRow
  bankAccounts: { id: number; name: string }[]; categories: { id: number; name: string }[]
  userId?: number | null; onClose: () => void; onDone: () => void
}) {
  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(getTodayBR())
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [method, setMethod] = useState('PIX')
  const [saving, setSaving] = useState(false)
  const keyRef = useRef('')
  const isGps = inst ? installmentKind(inst) === 'gps' : false
  const isDespesa = inst ? installmentKind(inst) === 'despesa' : false

  useEffect(() => {
    if (!inst) return
    setAmount(installmentBalance(inst))
    setDate(getTodayBR())
    keyRef.current = newIdempotencyKey()
    if (bankAccounts[0]) setAccountId(String(bankAccounts[0].id))
    const gpsCat = pickGpsCategory(categories)
    const despesaCat = pickExpenseCategory(categories)
    const honorCat = categories.find((x) => /honor/i.test(x.name)) || categories[0]
    const chosen = isDespesa ? (despesaCat || honorCat)
      : isGps ? (gpsCat || honorCat) : honorCat
    if (chosen) setCategoryId(String(chosen.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inst])

  const save = async () => {
    if (!inst?.id || saving) return
    const scope = scopeOrToast()
    if (!scope) return
    if (!(amount > 0) || !accountId || !categoryId) {
      toast.error('Informe valor, conta e categoria do recebimento.')
      return
    }
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('app_receber_parcela_v2', buildReceberParcelaArgs({
        installmentId: inst.id, amount, date,
        description: isDespesa
          ? `Reembolso de despesa financiada — ${contract.clients?.name || 'cliente'}`
          : isGps
            ? `Reembolso GPS — ${contract.clients?.name || 'cliente'}`
            : `Recebimento de parcela — ${contract.clients?.name || 'cliente'}`,
        accountId, categoryId, paymentMethod: method, userId,
        idempotencyKey: keyRef.current || newIdempotencyKey(), ...scope,
      }))
      if (error) throw new Error(isMissingRelation(error) ? RECEBER_V2_MISSING_MESSAGE : error.message)
      const parsed = parseReceberParcelaResult(data)
      if (!parsed.ok) throw new Error(parsed.error)
      const parcial = amount < installmentBalance(inst) - 0.005
      toast.success(parsed.result.excessAmount > 0.005
        ? `Recebido. O excedente de ${fmt(parsed.result.excessAmount)} ficou registrado sem comissão.`
        : parcial
          ? `Recebido parcial. Esta parcela fecha Desdobrada e o saldo de ${fmt(parsed.result.balanceAfter ?? (installmentBalance(inst) - amount))} fica na parcela ${parsed.result.childInstallmentPath || nextChildPathLabel(inst)}.`
          : isDespesa ? 'Reembolso de despesa recebido.'
          : isGps ? 'Reembolso GPS recebido.' : 'Parcela recebida.')
      onDone()
      onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao receber. Nada foi confirmado.')
    } finally { setSaving(false) }
  }

  return (
    <Modal isOpen={Boolean(inst)} onClose={onClose}
      title={isDespesa ? 'Receber reembolso de despesa'
        : isGps ? 'Receber reembolso GPS' : 'Receber parcela'} className="max-w-lg z-[60]">
      {inst && (
        <div className="space-y-4">
          <p className="text-sm text-[#6f83a0]">
            {installmentLabel(contract, inst)} · saldo {fmt(installmentBalance(inst))} · vencimento{' '}
            {fmtDate(inst.dueDate)}.{isGps ? ' Reembolso de GPS não gera comissão e entra em categoria própria.'
              : isDespesa ? ' Reembolso de despesa não gera comissão e entra em categoria própria.' : ''}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={LABEL}>Valor recebido</label>
              <CurrencyField value={amount} onChange={setAmount} />
            </div>
            <div>
              <label className={LABEL} htmlFor="rec-data">Data</label>
              <input id="rec-data" type="date" className={INPUT} value={date}
                onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className={LABEL} htmlFor="rec-conta">Conta</label>
              <select id="rec-conta" className={INPUT} value={accountId}
                onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Selecione</option>
                {bankAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor="rec-cat">Categoria</label>
              <select id="rec-cat" className={INPUT} value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Selecione</option>
                {categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor="rec-forma">Forma</label>
              <select id="rec-forma" className={INPUT} value={method}
                onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
          </div>
          {amount > 0 && amount < installmentBalance(inst) - 0.005 && (
            <Note>
              Recebimento parcial: esta parcela fecha como <strong>Desdobrada</strong> e o saldo
              de {fmt(installmentBalance(inst) - amount)} nasce na parcela{' '}
              <strong>{nextChildPathLabel(inst)}</strong> (folha), que passa a receber e prorrogar.
            </Note>
          )}
          {amount > installmentBalance(inst) + 0.005 && (
            <Note warn>
              Valor acima do saldo: o excedente de {fmt(amount - installmentBalance(inst))} fica
              registrado como excedente, sem comissão.
            </Note>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
            <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
              {saving ? 'Gravando…' : 'Confirmar recebimento'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function ProrrogarModal({ inst, contract, userId, onClose, onDone }: {
  inst: InstallmentRow | null; contract: ContractRow; userId?: number | null
  onClose: () => void; onDone: () => void
}) {
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (inst) { setDate(String(inst.dueDate || '').slice(0, 10)); setReason('') } }, [inst])
  const save = async () => {
    if (!inst?.id || saving) return
    const scope = scopeOrToast()
    if (!scope) return
    if (!date || !reason.trim()) { toast.error('Informe a nova data e o motivo.'); return }
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('app_prorrogar_parcela_v1', buildProrrogarArgs({
        installmentId: inst.id, newDueDate: date, reason, ...scope, userId,
      }))
      if (error) throw new Error(isMissingRelation(error) ? GPS_SQL_MISSING_MESSAGE : error.message)
      const parsed = parseGpsRpc(data, 'Prorrogação recusada pelo banco.')
      if (!parsed.ok) throw new Error(parsed.error)
      toast.success('Parcela prorrogada e motivo guardado no histórico.')
      onDone(); onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao prorrogar. Nada foi confirmado.')
    } finally { setSaving(false) }
  }
  return (
    <Modal isOpen={Boolean(inst)} onClose={onClose} title="Prorrogar parcela" className="max-w-lg z-[60]">
      {inst && (
        <div className="space-y-4">
          <p className="text-sm text-[#6f83a0]">
            {installmentLabel(contract, inst)} · saldo {fmt(countableBalance(visibleInstallments(contract), inst))} · vencimento atual{' '}
            {fmtDate(inst.dueDate)}. Parcela prorrogada não conta como atrasada.
          </p>
          <div>
            <label className={LABEL} htmlFor="pro-data">Nova data esperada</label>
            <input id="pro-data" type="date" className={INPUT} value={date}
              onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={LABEL} htmlFor="pro-motivo">Motivo</label>
            <input id="pro-motivo" className={INPUT} value={reason}
              placeholder="Ex.: cliente recebe o benefício no dia 25"
              onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
            <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
              {saving ? 'Gravando…' : 'Prorrogar'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function EstornarModal({ inst, contract, userId, onClose, onDone }: {
  inst: InstallmentRow | null; contract: ContractRow; userId?: number | null
  onClose: () => void; onDone: () => void
}) {
  const all = visibleInstallments(contract)
  const modo = inst ? reversalMode(all, inst) : null
  const desfazer = modo === 'desfazer'
  const folha = inst ? treeLeafFor(all, inst) : null
  const [list, setList] = useState<any[]>([])
  const [paymentId, setPaymentId] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const keyRef = useRef('')
  useEffect(() => {
    if (!inst?.id) return
    setReason(''); keyRef.current = newIdempotencyKey()
    const org = getSessionOrganizationId()
    let q = supabase.from('payments')
      .select('id, amount, payment_date, description, type, account_id, reverses_payment_id, bank_accounts(name)')
      .eq('installment_id', inst.id)
      .eq('environment', getAppEnv())
      .order('payment_date', { ascending: false })
    if (org) q = q.eq('organization_id', org)
    q.then(({ data }: any) => {
      const sel = selectablePaymentsForReversal(data || [])
      setList(sel)
      setPaymentId(sel[0] ? String(sel[0].id) : '')
    })
  }, [inst])
  const save = async () => {
    if (!paymentId || saving) return
    const scope = scopeOrToast()
    if (!scope) return
    if (!reason.trim()) { toast.error('Informe o motivo do estorno.'); return }
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('app_estornar_pagamento_v2', buildEstornarPagamentoArgs({
        paymentId, reason, collapse: desfazer, userId,
        idempotencyKey: keyRef.current || newIdempotencyKey(), ...scope,
      }))
      if (error) throw new Error(isMissingRelation(error) ? ESTORNAR_V2_MISSING_MESSAGE : error.message)
      const parsed = parseEstornarPagamentoResult(data)
      if (!parsed.ok) throw new Error(parsed.error)
      toast.success(desfazer ? 'Desdobramento desfeito: pagamento estornado para a conta original e saldo de volta nesta parcela.' : 'Pagamento estornado para a conta original.')
      onDone(); onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao estornar. Nada foi confirmado.')
    } finally { setSaving(false) }
  }
  return (
    <Modal isOpen={Boolean(inst)} onClose={onClose}
      title={desfazer ? 'Desfazer desdobramento' : 'Estornar recebimento'} className="max-w-lg z-[60]">
      {inst && (
        <div className="space-y-4">
          <p className="text-sm text-[#6f83a0]">
            {installmentLabel(contract, inst)} — o valor volta obrigatoriamente para a conta do
            recebimento original{desfazer
              ? `, a folha ${folha ? installmentPathLabel(folha) : ''} é reabsorvida e esta parcela volta a dever o valor cheio dela (um nível por vez).`
              : ' e a parcela reabre.'}
          </p>
          {modo === 'bloqueado' && (
            <Note warn>
              Ainda não dá para desfazer este nível: há pagamento em parcela descendente
              (saldo na {folha ? installmentPathLabel(folha) : 'folha'}). Estorne primeiro o
              nível da folha, um por vez.
            </Note>
          )}
          <div>
            <label className={LABEL} htmlFor="est-pag">Pagamento a estornar</label>
            <select id="est-pag" className={INPUT} value={paymentId}
              onChange={(e) => setPaymentId(e.target.value)}>
              {list.length === 0 && <option value="">Nenhum pagamento estornável</option>}
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {fmtDate(p.payment_date)} · {fmt(Number(p.amount || 0))}
                  {p.bank_accounts?.name ? ` · ${p.bank_accounts.name}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor="est-motivo">Motivo</label>
            <input id="est-motivo" className={INPUT} value={reason}
              onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
            <button type="button" className={BTN_DANGER} onClick={save}
              disabled={saving || !paymentId || modo === 'bloqueado'}>
              {saving ? 'Gravando…' : desfazer ? 'Desfazer desdobramento' : 'Confirmar estorno'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

function AssinaturaModal({ kind, contract, userId, onClose, onDone }: {
  kind: 'contrato' | 'procuracao' | null; contract: ContractRow; userId?: number | null
  onClose: () => void; onDone: () => void
}) {
  const [signed, setSigned] = useState(true)
  const [date, setDate] = useState(getTodayBR())
  const [file, setFile] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!kind) return
    setSigned(true); setDate(getTodayBR())
    setFile((kind === 'contrato' ? contract.contract_signed_file : contract.proxy_signed_file) || '')
  }, [kind, contract])
  const save = async () => {
    if (!kind || saving) return
    const scope = scopeOrToast()
    if (!scope) return
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('app_registrar_assinatura_v1', buildAssinaturaArgs({
        contractId: contract.id, kind, signed, date: signed ? date : undefined, file, ...scope, userId,
      }))
      if (error) throw new Error(isMissingRelation(error) ? GPS_SQL_MISSING_MESSAGE : error.message)
      const parsed = parseGpsRpc(data, 'Assinatura recusada pelo banco.')
      if (!parsed.ok) throw new Error(parsed.error)
      toast.success('Assinatura registrada.')
      onDone(); onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao registrar assinatura. Nada foi confirmado.')
    } finally { setSaving(false) }
  }
  return (
    <Modal isOpen={Boolean(kind)} onClose={onClose}
      title={kind === 'procuracao' ? 'Assinatura da procuração' : 'Assinatura do contrato'}
      className="max-w-lg z-[60]">
      <div className="space-y-4">
        <label className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-[#e3e8f2] bg-[#f9fbfe] px-4 py-3">
          <span className="text-sm font-extrabold text-[#16263f]">Assinado</span>
          <input type="checkbox" className="h-5 w-5 accent-blue-600" checked={signed}
            onChange={(e) => setSigned(e.target.checked)} aria-label="Assinado" />
        </label>
        {signed && (
          <>
            <div>
              <label className={LABEL} htmlFor="ass-data">Data da assinatura</label>
              <input id="ass-data" type="date" className={INPUT} value={date}
                onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className={LABEL} htmlFor="ass-arq">Arquivo no Acervo (pasta do cliente)</label>
              <input id="ass-arq" className={INPUT} value={file}
                placeholder={kind === 'procuracao' ? 'Ex.: Procuração - Nome do Cliente.pdf' : 'Ex.: Contrato - Nome do Cliente.pdf'}
                onChange={(e) => setFile(e.target.value)} />
            </div>
          </>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
          <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
            {saving ? 'Gravando…' : 'Registrar'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function DeferirModal({ isOpen, contract, userId, onClose, onDone }: {
  isOpen: boolean; contract: ContractRow; userId?: number | null
  onClose: () => void; onDone: () => void
}) {
  const [status, setStatus] = useState('deferido')
  const [date, setDate] = useState(getTodayBR())
  const [nb, setNb] = useState('')
  const [protocol, setProtocol] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (isOpen) {
      setStatus(defermentStatus(contract) === 'aguardando' ? 'deferido' : defermentStatus(contract))
      setDate(contract.inss_deferment_date || getTodayBR())
      setNb(contract.inssNB || '')
      setProtocol(contract.inssProtocol || '')
    }
  }, [isOpen, contract])
  const save = async () => {
    if (saving) return
    const scope = scopeOrToast()
    if (!scope) return
    setSaving(true)
    try {
      const { data, error } = await supabase.rpc('app_registrar_deferimento_v1', buildDeferirArgs({
        contractId: contract.id, status, date, nb, protocol, ...scope, userId,
      }))
      if (error) throw new Error(isMissingRelation(error) ? GPS_SQL_MISSING_MESSAGE : error.message)
      const parsed = parseGpsRpc(data, 'Deferimento recusado pelo banco.')
      if (!parsed.ok) throw new Error(parsed.error)
      toast.success(status === 'deferido'
        ? 'Benefício deferido: parcelas de reembolso GPS aguardando foram liberadas.'
        : 'Situação do benefício registrada.')
      onDone(); onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao registrar deferimento. Nada foi confirmado.')
    } finally { setSaving(false) }
  }
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Benefício deferido / cliente recebeu" className="max-w-lg z-[60]">
      <div className="space-y-4">
        <p className="text-sm text-[#6f83a0]">
          Ao deferir, as parcelas de reembolso GPS que aguardavam o benefício passam a “reembolso
          liberado” de uma vez só, com vencimento na data informada.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={LABEL} htmlFor="def-status">Houve deferimento do INSS?</label>
            <select id="def-status" className={INPUT} value={status}
              onChange={(e) => setStatus(e.target.value)}>
              <option value="deferido">Sim — deferido</option>
              <option value="aguardando">Ainda não — aguardando</option>
              <option value="indeferido">Não — indeferido</option>
              <option value="nao_se_aplica">Não se aplica</option>
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor="def-data">Data do deferimento</label>
            <input id="def-data" type="date" className={INPUT} value={date}
              onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={LABEL} htmlFor="def-nb">Número do benefício (NB)</label>
            <input id="def-nb" className={INPUT} value={nb} onChange={(e) => setNb(e.target.value)} />
          </div>
          <div>
            <label className={LABEL} htmlFor="def-req">Número do requerimento</label>
            <input id="def-req" className={INPUT} value={protocol}
              onChange={(e) => setProtocol(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
          <button type="button" className={BTN_GRAD} onClick={save} disabled={saving}>
            {saving ? 'Gravando…' : 'Registrar'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function CancelModal({ isOpen, contract, userId, onClose, onDone }: {
  isOpen: boolean; contract: ContractRow; userId?: number | null
  onClose: () => void; onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const block = cancelBlockReason(contract)
  useEffect(() => { if (isOpen) { setReason(''); setConfirm('') } }, [isOpen])
  const save = async () => {
    if (saving || block) return
    if (!reason.trim()) { toast.error('O motivo do cancelamento é obrigatório.'); return }
    if (confirm !== 'CANCELAR') { toast.error('Digite CANCELAR para confirmar.'); return }
    setSaving(true)
    try {
      await processContractCancellation(contract.id, reason.trim(), userId ?? null)
      toast.success('Contrato cancelado.')
      onDone(); onClose()
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao cancelar. Nada foi confirmado.')
    } finally { setSaving(false) }
  }
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Cancelar contrato" className="max-w-lg z-[60]">
      <div className="space-y-4">
        {block ? (
          <Note warn>{block}</Note>
        ) : (
          <>
            <p className="text-sm text-[#6f83a0]">
              As parcelas abertas de {contract.clients?.name || 'cliente'} serão canceladas junto.
              Contrato com pagamento ou GPS adiantada em aberto não cancela.
            </p>
            <div>
              <label className={LABEL} htmlFor="can-motivo">Motivo do cancelamento</label>
              <input id="can-motivo" className={INPUT} value={reason}
                onChange={(e) => setReason(e.target.value)} />
            </div>
            <div>
              <label className={LABEL} htmlFor="can-conf">Digite CANCELAR para confirmar</label>
              <input id="can-conf" className={INPUT} value={confirm}
                onChange={(e) => setConfirm(e.target.value)} />
            </div>
          </>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Voltar</button>
          {!block && (
            <button type="button" className={BTN_DANGER} onClick={save} disabled={saving}>
              {saving ? 'Cancelando…' : 'Cancelar contrato'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

