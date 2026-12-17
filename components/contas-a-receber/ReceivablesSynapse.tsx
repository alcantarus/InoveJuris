'use client'

// Contas a Receber na cara Synapse (mockup aprovado por Al em 16/12/2026).
// Hero, fila de cobrança do dia, parcelas paginadas no servidor, extrato de
// recebimentos e detalhe em gaveta. Receber/estornar reaproveitam as funções
// idempotentes da Fase 2; prorrogar reaproveita o recurso existente.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle, CalendarClock, Check, CheckCircle2, Clock, Download, Eye,
  FileText, History, MessageCircle, Receipt, RotateCcw, Search, Wallet, X,
} from 'lucide-react'
import { toast } from 'react-hot-toast'
import { supabase } from '@/lib/supabase'
import { BtnAcao } from '@/components/BtnAcao'
import { Modal } from '@/components/Modal'
import { PaginationBar } from '@/components/PaginationBar'
import { ReceiveInstallmentModal } from './ReceiveInstallmentModal'
import { ReverseInstallmentModal } from './ReverseInstallmentModal'
import { formatCurrency, formatDate, getTodayBR, cn } from '@/lib/utils'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import { filterEffectiveReceipts } from '@/lib/payments'
import {
  buildReceberParcelaArgs, newIdempotencyKey, parseReceberParcelaResult,
  RECEBER_V2_MISSING_MESSAGE,
} from '@/lib/receber-parcela'
import { isMissingRpcSignature } from '@/lib/rpc-scope'
import {
  canProrrogarInstallment, canReceiveInstallment, collectionQueue,
  commissionPreview, dueDay, installmentPathLabel, isDesdobrada, isOverdue,
  isVisibleReceivable, receivableBalance, receivableKindLabel, receivableLabel,
  receivablesCsv, reversalMode, summarizeReceivables, treeLeafFor,
  visibleReceivables, whatsappReminderUrl,
  type ReceivableFilter, type ReceivableRow,
} from '@/lib/contas-receber-synapse'
import { BTN_CHIP, BTN_CHIP_ACTIVE, BTN_OUTLINE, BTN_PRIMARY, BTN_PRIMARY_FOOTER, BTN_SECONDARY } from '@/lib/button-styles'

const CARD = 'relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]'
const FILETE = 'absolute left-4 right-4 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500'
const LABEL = 'text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400'
const INPUT = 'min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-4 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10'
const PAGE_SIZE = 20
const METHODS = ['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito', 'Transferência', 'Boleto', 'Cheque', 'Outro']
const FILTERS: { key: ReceivableFilter; label: string }[] = [
  { key: 'hoje', label: 'Hoje' }, { key: 'atrasadas', label: 'Atrasadas' },
  { key: 'semana', label: 'Esta semana' }, { key: 'parciais', label: 'Parciais' },
  { key: 'quitadas', label: 'Quitadas' }, { key: 'todas', label: 'Todas' },
]
const SELECT = '*, contracts(status, commissionPercent, commissionValue, base_comissao, clients(name, phone), indicators(name))'
// Árvore residual restaurada: mãe desdobrada, nós e folha aparecem;
// só a folha ativa conta saldo/recebe/prorroga (contexto por contrato
// buscado junto da página). Reabsorvida/Cancelada(o) ficam fora.
const OPEN_STATUSES = ['Aberto', 'Aberta', 'Parcial', 'Atrasada', 'Atrasado', 'Prorrogada', 'Prorrogado', 'Estornado', 'Estornada']
const CONTEXT_SELECT = 'id, contract_id, installmentNumber, dueDate, amount, amountPaid, status, kind, type, is_excess, parent_installment_id, installment_path, expense_id, gps_guide_id'

interface Props {
  bankAccounts: any[]
  financialCategories: any[]
  userId?: string | number | null
  isVisible: (key: string) => boolean
  onChanged: () => void
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 sm:px-6 py-5 sm:py-10 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full border-2 border-dashed border-[#c9dcf5] bg-[#f6faff] text-blue-600">
        <CheckCircle2 size={20} />
      </span>
      <p className="text-sm font-bold text-slate-800">{title}</p>
      <p className="max-w-sm text-xs text-slate-500">{text}</p>
    </div>
  )
}

export function ReceivablesSynapse({ bankAccounts, financialCategories, userId, isVisible, onChanged }: Props) {
  const today = getTodayBR()
  const [tab, setTab] = useState<'parcelas' | 'extrato'>('parcelas')
  const [filter, setFilter] = useState<ReceivableFilter>('hoje')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<'dueDate' | 'amount'>('dueDate')
  const [page, setPage] = useState(1)
  const [rows, setRows] = useState<ReceivableRow[]>([])
  const [treeRows, setTreeRows] = useState<ReceivableRow[]>([])
  const [total, setTotal] = useState(0)
  const [summaryRows, setSummaryRows] = useState<ReceivableRow[]>([])
  const [summaryPartial, setSummaryPartial] = useState(false)
  const [receivedMonth, setReceivedMonth] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const [detail, setDetail] = useState<ReceivableRow | null>(null)
  const [detailPayments, setDetailPayments] = useState<any[]>([])
  const [receiveRow, setReceiveRow] = useState<ReceivableRow | null>(null)
  const [prorogueRow, setProrogueRow] = useState<ReceivableRow | null>(null)
  const [prorogueDate, setProrogueDate] = useState('')
  const [prorogueReason, setProrogueReason] = useState('')
  const [reverseRow, setReverseRow] = useState<ReceivableRow | null>(null)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchAccount, setBatchAccount] = useState('')
  const [batchCategory, setBatchCategory] = useState('')
  const [batchMethod, setBatchMethod] = useState('PIX')
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchDone, setBatchDone] = useState<number[]>([])
  const batchKeys = useRef<Record<number, string>>({})
  const [statement, setStatement] = useState<any[]>([])
  const [statementPeriod, setStatementPeriod] = useState<'mes' | '30d' | 'tudo'>('mes')
  const [statementMethod, setStatementMethod] = useState('')

  const scope = useCallback(async () => {
    await awaitSessionReady()
    return { env: getAppEnv(), org: getSessionOrganizationId() }
  }, [])

  const fetchSummary = useCallback(async () => {
    const { env, org } = await scope()
    if (!org) { setLoadError('Organização ausente na sessão. Saia e entre novamente.'); return }
    const [openRes, payRes] = await Promise.all([
      supabase.from('installments').select(SELECT, { count: 'exact' })
        .eq('environment', env).eq('organization_id', org)
        .in('status', OPEN_STATUSES)
        .order('dueDate', { ascending: true }).range(0, 1999),
      supabase.from('payments')
        .select('id, amount, payment_date, description, type, installment_id, reverses_payment_id')
        .eq('environment', env).eq('organization_id', org)
        .gte('payment_date', `${today.slice(0, 8)}01`).lte('payment_date', today),
    ])
    if (openRes.error) { setLoadError(`Não foi possível carregar as parcelas: ${openRes.error.message}`); return }
    setSummaryRows(visibleReceivables((openRes.data || []) as ReceivableRow[]))
    setSummaryPartial((openRes.count || 0) > 2000)
    const effective = filterEffectiveReceipts(payRes.data || [])
      .filter((p: any) => !String(p.description || '').toLowerCase().includes('estorno'))
    setReceivedMonth(effective.reduce((a: number, p: any) => a + Number(p.amount || 0), 0))
  }, [scope, today])

  const fetchRows = useCallback(async () => {
    setLoading(true)
    const { env, org } = await scope()
    if (!org) { setLoading(false); return }
    let contractIds: number[] | null = null
    if (search.trim()) {
      const { data: clients } = await supabase.from('clients').select('id')
        .eq('environment', env).eq('organization_id', org)
        .ilike('name', `%${search.trim()}%`).limit(200)
      const clientIds = (clients || []).map((c: any) => c.id)
      if (!clientIds.length) { setRows([]); setTotal(0); setLoading(false); return }
      const found: number[] = []
      for (let from = 0; ; from += 500) {
        const { data: contracts } = await supabase.from('contracts').select('id')
          .eq('environment', env).eq('organization_id', org).in('client_id', clientIds)
          .order('id', { ascending: true }).range(from, from + 499)
        const pageIds: number[] = (contracts || []).map((c: any) => c.id)
        found.push(...pageIds)
        if (pageIds.length < 500) break
      }
      contractIds = found
      if (!found.length) { setRows([]); setTotal(0); setLoading(false); return }
    }
    let q = supabase.from('installments').select(SELECT, { count: 'exact' })
      .eq('environment', env).eq('organization_id', org)
    const scopedContractIds = contractIds
    if (scopedContractIds) q = q.in('contract_id', scopedContractIds)
    if (filter === 'hoje') q = q.eq('dueDate', today).in('status', OPEN_STATUSES)
    else if (filter === 'atrasadas') q = q.lt('dueDate', today)
      .in('status', OPEN_STATUSES.filter((x) => !x.startsWith('Prorrog')))
    else if (filter === 'semana') {
      const end = new Date(`${today}T12:00:00`); end.setDate(end.getDate() + 7)
      q = q.gte('dueDate', today).lte('dueDate', end.toISOString().slice(0, 10))
        .in('status', OPEN_STATUSES)
    } else if (filter === 'parciais') {
      // Árvores em desdobramento: nós residuais (caminho com ponto) e
      // Parcial legada; mãe desdobrada quitada aparece em Quitadas/Todas.
      q = q.or('status.eq.Parcial,installment_path.like.*.*')
        .not('status', 'in', '("Reabsorvida","Cancelada","Cancelado")')
    }
    else if (filter === 'quitadas') q = q.in('status', ['Quitado', 'Quitada', 'Pago', 'Paga'])
    else q = q.not('status', 'in', '("Reabsorvida","Cancelada","Cancelado")')
    const { data, error, count } = await q
      .order(sort, { ascending: sort === 'dueDate' })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
    if (error) { setLoadError(`Não foi possível carregar a lista: ${error.message}`); setRows([]) }
    else {
      setLoadError('')
      const pageRows = visibleReceivables((data || []) as ReceivableRow[])
      setRows(pageRows); setTotal(count || 0)
      // Contexto da árvore dos contratos desta página: sem ele a mãe
      // desdobrada pareceria folha. Paginação continua no servidor;
      // mãe/irmã superada pré-saneamento são ocultadas só nos filtros
      // de cobrança (hoje/atrasadas/semana), o que pode encurtar a
      // página até o saneamento — limitação da consulta sem view.
      const contractIds = [...new Set(pageRows.map((r) => r.contract_id).filter(Boolean))]
      if (contractIds.length) {
        const { data: ctx } = await supabase.from('installments').select(CONTEXT_SELECT)
          .eq('environment', env).eq('organization_id', org)
          .in('contract_id', contractIds as number[])
        setTreeRows(visibleReceivables((ctx || []) as ReceivableRow[]))
      } else setTreeRows([])
    }
    setLoading(false)
  }, [scope, filter, search, sort, page, today])

  const fetchStatement = useCallback(async () => {
    const { env, org } = await scope()
    if (!org) return
    let q = supabase.from('payments')
      .select('*, bank_accounts(name), installments(id, installmentNumber, contract_id, dueDate, amount, amountPaid, status, kind, type, is_excess, parent_installment_id, installment_path, expense_id, contracts(clients(name)))')
      .eq('environment', env).eq('organization_id', org)
    if (statementPeriod === 'mes') q = q.gte('payment_date', `${today.slice(0, 8)}01`)
    if (statementPeriod === '30d') {
      const start = new Date(`${today}T12:00:00`); start.setDate(start.getDate() - 30)
      q = q.gte('payment_date', start.toISOString().slice(0, 10))
    }
    if (statementMethod) q = q.eq('payment_method', statementMethod)
    const { data, error } = await q.order('payment_date', { ascending: false }).range(0, 499)
    if (error) toast.error(`Não foi possível carregar o extrato: ${error.message}`)
    else {
      const entries = (data || []).filter((pay: any) =>
        pay.installments && isVisibleReceivable(pay.installments as ReceivableRow))
      setStatement(entries)
      const contractIds = [...new Set(entries
        .map((pay: any) => pay.installments?.contract_id).filter(Boolean))]
      if (contractIds.length) {
        const { data: ctx } = await supabase.from('installments').select(CONTEXT_SELECT)
          .eq('environment', env).eq('organization_id', org)
          .in('contract_id', contractIds as number[])
        setTreeRows((prev) => {
          const byId = new Map(prev.map((r) => [r.id, r]))
          for (const r of visibleReceivables((ctx || []) as ReceivableRow[])) byId.set(r.id, r)
          return [...byId.values()]
        })
      }
    }
  }, [scope, statementPeriod, statementMethod, today])

  useEffect(() => { fetchSummary() }, [fetchSummary])
  useEffect(() => { fetchRows() }, [fetchRows])
  useEffect(() => { if (tab === 'extrato') fetchStatement() }, [tab, fetchStatement])
  useEffect(() => { setPage(1); setSelected([]) }, [filter, search, sort])

  const summary = useMemo(() => summarizeReceivables(summaryRows, today), [summaryRows, today])
  const queue = useMemo(() => collectionQueue(summaryRows, today), [summaryRows, today])
  const money = (v: number, key = 'receivable_total') => formatCurrency(v, isVisible(key))
  const clientName = (r: ReceivableRow) => r.contracts?.clients?.name || 'Cliente não informado'
  const label = (r: ReceivableRow) => receivableLabel(r)
  // Contexto da árvore: página + resumo + extrato/detalhe já buscados.
  const contextFor = useCallback((r: ReceivableRow): ReceivableRow[] => {
    const pool = [...treeRows, ...summaryRows, ...rows]
    const ctx = r.contract_id != null
      ? pool.filter((x) => Number(x.contract_id) === Number(r.contract_id))
      : pool.filter((x) => x.id === r.id)
    return ctx.some((x) => x.id === r.id) ? ctx : [...ctx, r]
  }, [treeRows, summaryRows, rows])
  const balanceOf = useCallback((r: ReceivableRow) => receivableBalance(contextFor(r), r), [contextFor])
  // Filtros de cobrança mostram só a folha ativa com saldo.
  const displayRows = useMemo(() => (
    ['hoje', 'atrasadas', 'semana'].includes(filter)
      ? rows.filter((r) => balanceOf(r) > 0.005)
      : rows
  ), [rows, filter, balanceOf])

  const refreshAll = useCallback(() => {
    fetchSummary(); fetchRows(); if (tab === 'extrato') fetchStatement(); onChanged()
  }, [fetchSummary, fetchRows, fetchStatement, tab, onChanged])

  const openDetail = async (r: ReceivableRow) => {
    setDetail(r); setDetailPayments([])
    const { env, org } = await scope()
    if (org && r.contract_id != null) {
      const { data: ctx } = await supabase.from('installments').select(CONTEXT_SELECT)
        .eq('environment', env).eq('organization_id', org).eq('contract_id', r.contract_id)
      if (ctx?.length) {
        setTreeRows((prev) => {
          const byId = new Map(prev.map((x) => [x.id, x]))
          for (const x of visibleReceivables(ctx as ReceivableRow[])) byId.set(x.id, x)
          return [...byId.values()]
        })
      }
    }
    let q = supabase.from('payments').select('*, bank_accounts(name)')
      .eq('installment_id', r.id).order('payment_date', { ascending: false })
    if (org) q = q.eq('environment', env).eq('organization_id', org)
    const { data } = await q
    setDetailPayments(data || [])
  }

  const saveProrogue = async () => {
    if (!prorogueRow || !prorogueDate) return
    const { env, org } = await scope()
    if (!org) { toast.error('Organização ausente na sessão.'); return }
    const payload: any = {
      dueDate: prorogueDate, status: 'Prorrogada',
      due_date_adjusted_at: new Date().toISOString(),
      due_date_adjusted_by: userId ?? null,
      due_date_reason: prorogueReason.trim() || 'Prorrogação de vencimento',
    }
    if (!(prorogueRow as any).original_due_date) payload.original_due_date = prorogueRow.dueDate
    const { data, error } = await supabase.from('installments').update(payload)
      .eq('id', prorogueRow.id).eq('environment', env).eq('organization_id', org).select('id')
    if (error || !data?.length) {
      toast.error(error?.message || 'Nenhuma parcela foi atualizada. Confira e tente de novo.')
      return
    }
    toast.success('Parcela prorrogada. A data original e o motivo ficaram registrados no histórico da parcela.')
    setProrogueRow(null); refreshAll()
  }

  const runBatch = async () => {
    const pending = rows.filter((r) => selected.includes(r.id) && !batchDone.includes(r.id))
    if (!pending.length || !batchAccount || !batchCategory) {
      toast.error('Escolha conta e categoria para receber o lote.'); return
    }
    setBatchBusy(true)
    const { env, org } = await scope()
    for (const r of pending) {
      if (!batchKeys.current[r.id]) batchKeys.current[r.id] = newIdempotencyKey()
      const args = buildReceberParcelaArgs({
        installmentId: r.id, amount: balanceOf(r), date: today,
        paymentMethod: batchMethod, accountId: batchAccount, categoryId: batchCategory,
        description: `Recebimento em lote — ${label(r)}`, userId: userId ?? null,
        environment: env, organizationId: org || '', idempotencyKey: batchKeys.current[r.id],
      })
      const { data, error } = await supabase.rpc('app_receber_parcela_v2', args)
      if (error) {
        toast.error(isMissingRpcSignature(error) ? RECEBER_V2_MISSING_MESSAGE
          : `Parou em ${clientName(r)}: ${error.message}. Corrija e continue — quem já foi recebido não duplica.`)
        setBatchBusy(false); refreshAll(); return
      }
      const result = parseReceberParcelaResult(data)
      if (!result.ok) {
        toast.error(`Parou em ${clientName(r)}: ${result.error}`)
        setBatchBusy(false); refreshAll(); return
      }
      setBatchDone((d) => [...d, r.id])
    }
    setBatchBusy(false); setBatchOpen(false); setSelected([]); setBatchDone([])
    batchKeys.current = {}
    toast.success('Lote recebido, parcela por parcela, sem duplicidade.')
    refreshAll()
  }

  const downloadCsv = (name: string, content: string) => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
  }

  const statementTotal = useMemo(() => filterEffectiveReceipts(statement)
    .filter((p: any) => !String(p.description || '').toLowerCase().includes('estorno'))
    .reduce((a: number, p: any) => a + Number(p.amount || 0), 0), [statement])

  const rowActions = (r: ReceivableRow) => {
    const ctx = contextFor(r)
    const podeReceber = canReceiveInstallment(ctx as any, r as any)
    const modo = reversalMode(ctx as any, r as any)
    const wa = podeReceber ? whatsappReminderUrl(r.contracts?.clients?.phone, clientName(r),
      formatCurrency(balanceOf(r)), formatDate(dueDay(r))) : null
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {podeReceber && (
          <BtnAcao slug="receivables.update" mode="hide" type="button"
            className="inline-flex min-h-[44px] lg:min-h-[40px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-2 text-xs font-bold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]"
            onClick={() => setReceiveRow(r)}>
            <Wallet size={14} /> Receber
          </BtnAcao>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noreferrer"
            className="inline-flex min-h-[44px] lg:min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700"
            title="Abre o WhatsApp com a mensagem pronta. Nada é enviado automaticamente.">
            <MessageCircle size={14} /> Lembrar
          </a>
        )}
        {podeReceber && canProrrogarInstallment(ctx as any, r as any) && (
          <BtnAcao slug="receivables.update" mode="hide" type="button" className={`${BTN_OUTLINE} min-h-[44px] lg:min-h-[40px]`}
            onClick={() => { setProrogueRow(r); setProrogueDate(''); setProrogueReason('') }}>
            <CalendarClock size={14} /> Prorrogar
          </BtnAcao>
        )}
        {(modo === 'estornar' || modo === 'desfazer') && (
          <BtnAcao slug="receivables.update" mode="hide" type="button"
            className={`${BTN_OUTLINE} min-h-[44px] lg:min-h-[40px]`}
            title={modo === 'desfazer'
              ? 'Desfazer o desdobramento deste nível, estornando o pagamento'
              : 'Estornar um pagamento desta parcela'}
            onClick={() => setReverseRow(r)}>
            <RotateCcw size={14} /> {modo === 'desfazer' ? 'Desfazer desdobramento' : 'Estornar'}
          </BtnAcao>
        )}
        <button type="button" className={`${BTN_OUTLINE} min-h-[44px] lg:min-h-[40px]`} onClick={() => openDetail(r)}>
          <Eye size={14} /> Detalhe
        </button>
      </div>
    )
  }

  const statusPill = (r: ReceivableRow) => {
    const ctx = contextFor(r)
    if (isDesdobrada(ctx as any, r as any)) {
      const folha = treeLeafFor(ctx as any, r as any)
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e8f2] bg-[#f6faff] px-2.5 py-1 text-xs font-semibold text-[#40597a]"
          title={`Saldo na ${installmentPathLabel(folha as any)}`}>
          <span className="h-1.5 w-1.5 rounded-full bg-current" />
          Desdobrada · saldo na {installmentPathLabel(folha as any)}
        </span>
      )
    }
    const overdue = isOverdue(r, today, ctx)
    const tone = overdue ? 'border-rose-200 bg-rose-50 text-rose-700'
      : String(r.status).toLowerCase() === 'parcial' ? 'border-cyan-200 bg-cyan-50 text-cyan-700'
      : String(r.status).toLowerCase().startsWith('quit') ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : String(r.status).toLowerCase().startsWith('prorrog') ? 'border-amber-200 bg-amber-50 text-amber-700'
      : 'border-blue-200 bg-blue-50 text-blue-700'
    return (
      <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold', tone)}>
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
        {overdue ? 'Atrasada' : r.status || '-'}
      </span>
    )
  }

  return (
    <div className="space-y-3.5 pb-20 sm:space-y-4 lg:pb-0">
      {/* Hero Synapse */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-blue-600 to-cyan-500 p-3.5 text-white shadow-[0_18px_40px_-18px_rgba(37,99,235,.65)] sm:p-6">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/80">Contas a receber</p>
        <div className="mt-2 grid grid-cols-2 items-end gap-x-4 gap-y-3 [&>*]:min-w-0 sm:flex sm:flex-wrap sm:gap-x-8">
          <div className="min-w-0">
            <p className="text-xs text-white/85">A receber hoje</p>
            <p className="break-words text-[22px] font-extrabold leading-tight tracking-tight sm:text-3xl">{money(summary.hoje)}</p>
            <p className="text-xs text-white/85">{summary.filaHojeQtd} parcela(s) vencendo hoje</p>
          </div>
          <div><p className="text-xs text-white/85">Esta semana</p><p className="break-words text-[18px] font-extrabold leading-tight sm:text-xl">{money(summary.semana)}</p></div>
          <div><p className="text-xs text-white/85">Este mês</p><p className="break-words text-[18px] font-extrabold leading-tight sm:text-xl">{money(summary.mes)}</p></div>
          <div><p className="text-xs text-white/85">Atrasadas</p><p className="break-words text-[18px] font-extrabold leading-tight sm:text-xl">{money(summary.atrasadas, 'receivable_overdue')}</p>
            <p className="text-xs text-white/85">{summary.atrasadasQtd} parcela(s)</p></div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-4">
          <span className="text-xs font-semibold text-white/90">Previstas nos próximos 30 dias: {money(summary.previstas30d, 'receivable_forecast')}</span>
          <span className="flex items-end gap-1" aria-hidden="true">
            {summary.previstasSemanas.map((v, i) => (
              <span key={i} title={`Semana ${i + 1}`}
                className="w-6 rounded-t bg-white/85"
                style={{ height: `${8 + (Math.max(...summary.previstasSemanas, 1) ? (v / Math.max(...summary.previstasSemanas, 1)) * 22 : 0)}px` }} />
            ))}
          </span>
          <span className="text-[11px] text-white/75">por semana</span>
        </div>
      </section>

      {loadError && (
        <div className="flex items-start gap-2 rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> {loadError}
        </div>
      )}
      {summaryPartial && (
        <div className="rounded-[18px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Muitas parcelas em aberto: os totais do topo somam as 2.000 mais próximas do vencimento.
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        {[
          { label: 'Recebido este mês', value: money(receivedMonth, 'receivable_monthly'), icon: CheckCircle2 },
          { label: 'Maior atraso', value: summary.maiorAtrasoDias ? `${summary.maiorAtrasoDias} dia(s)` : 'Nenhum', icon: Clock },
          { label: 'Fila de hoje', value: `${queue.length} parcela(s)`, icon: Receipt },
          { label: 'Previstas 30 dias', value: money(summary.previstas30d, 'receivable_forecast'), icon: CalendarClock },
        ].map(({ label: l, value, icon: Icon }) => (
          <div key={l} className={`${CARD} min-w-0 p-3.5 sm:p-4`}><span className={FILETE} />
            <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white"><Icon size={16} /></span>
            <p className={`${LABEL} mt-3`}>{l}</p>
            <p className="mt-1 break-words text-base font-extrabold leading-snug text-[#16263f] sm:text-lg">{value}</p>
          </div>
        ))}
      </div>

      {/* Alertas + fila do dia */}
      {(summary.atrasadasQtd > 0 || summary.filaHojeQtd > 0) && (
        <section className={`${CARD} p-3.5 sm:p-5`}><span className={FILETE} />
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold text-[#16263f]">Fila de cobrança do dia</h3>
            {summary.atrasadasQtd > 0 && (
              <button type="button" onClick={() => setFilter('atrasadas')}
                className="inline-flex min-h-[44px] lg:min-h-[40px] items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700">
                <AlertCircle size={14} /> {summary.atrasadasQtd} atrasada(s) · {money(summary.atrasadas, 'receivable_overdue')}
              </button>
            )}
            {summary.filaHojeQtd > 0 && (
              <button type="button" onClick={() => setFilter('hoje')}
                className="inline-flex min-h-[44px] lg:min-h-[40px] items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700">
                <Clock size={14} /> {summary.filaHojeQtd} vencendo hoje
              </button>
            )}
          </div>
          <div className="mt-3 divide-y divide-slate-100">
            {queue.length === 0
              ? <EmptyState title="Dia sem pendências" text="Nenhuma parcela atrasada ou vencendo hoje. A fila de cobrança está livre." />
              : queue.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2.5 py-2.5 sm:gap-3 sm:py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-900">{clientName(r)}</p>
                    <p className="text-xs text-slate-500">{label(r)} · {receivableKindLabel(r)} · venceu em {formatDate(dueDay(r))}</p>
                  </div>
                  {statusPill(r)}
                  <p className="shrink-0 text-sm font-extrabold text-[#16263f]">{money(balanceOf(r))}</p>
                  <div className="w-full sm:w-auto">{rowActions(r)}</div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Abas pill */}
      <div className="ij-tabbar -mx-1 flex items-center gap-2 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0" role="tablist" aria-label="Contas a receber">
        {([['parcelas', 'Parcelas'], ['extrato', 'Extrato de recebimentos']] as const).map(([key, l]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn('inline-flex min-h-[44px] lg:min-h-[40px] items-center rounded-full px-4 py-2 text-sm font-bold transition',
              tab === key ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]'
                : 'border border-[#e3e8f2] bg-white text-slate-600 hover:border-blue-300')}>
            {l}
          </button>
        ))}
        <span className="ml-auto hidden text-xs text-slate-500 sm:inline">Quem só vê não recebe nem prorroga; quem pode mexer opera aqui.</span>
      </div>

      {tab === 'parcelas' ? (
        <section className={`${CARD} p-3.5 sm:p-5`}><span className={FILETE} />
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por cliente..." aria-label="Buscar por cliente"
                className={`${INPUT} pl-10`} />
            </div>
            <select value={sort} onChange={(e) => setSort(e.target.value as any)} aria-label="Ordenar"
              className="min-h-[44px] w-full rounded-xl sm:w-auto lg:min-h-[40px] border border-[#e3e8f2] bg-white px-3 py-2 text-sm font-semibold text-slate-700">
              <option value="dueDate">Vencimento mais próximo</option>
              <option value="amount">Maior valor</option>
            </select>
            <button type="button" className={`${BTN_OUTLINE} min-h-[44px] w-full sm:w-auto lg:min-h-[40px]`}
              onClick={() => downloadCsv('contas-a-receber.csv', receivablesCsv(displayRows, (v) => formatCurrency(v), [...treeRows, ...summaryRows, ...rows]))}>
              <Download size={15} /> Exportar
            </button>
            {selected.length > 0 && (
              <BtnAcao slug="receivables.update" mode="hide" type="button" className={`${BTN_PRIMARY} min-h-[44px] w-full sm:w-auto lg:min-h-[40px]`}
                onClick={() => { setBatchDone([]); setBatchOpen(true) }}>
                Receber selecionadas ({selected.length})
              </BtnAcao>
            )}
          </div>
          <div className="ij-tabbar -mx-1 mt-3 flex items-center gap-2 border-t border-slate-100 px-1 pt-3 sm:mx-0 sm:flex-wrap sm:px-0">
            {FILTERS.map(({ key, label: l }) => (
              <button key={key} type="button" onClick={() => setFilter(key)}
                className={`${filter === key ? BTN_CHIP_ACTIVE : BTN_CHIP} min-h-[44px] lg:min-h-[40px]`}>{l}</button>
            ))}
            <span className="ml-auto text-xs font-semibold text-slate-500">{total} parcela(s)</span>
          </div>

          {loading ? <p className="py-5 sm:py-10 text-center text-sm text-slate-500">Carregando parcelas...</p>
          : displayRows.length === 0 ? (
            <EmptyState title="Nada por aqui" text="Nenhuma parcela neste filtro. Troque o filtro ou limpe a busca para ver o restante." />
          ) : (
            <>
              <div className="syn-scroll mt-3 hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead><tr className="border-b border-slate-100 bg-gradient-to-b from-[#f9fbfe] to-white">
                    <th className="p-3"><span className={LABEL}>Selecionar</span></th>
                    <th className="p-3"><span className={LABEL}>Cliente / parcela</span></th>
                    <th className="p-3"><span className={LABEL}>Vencimento</span></th>
                    <th className="p-3 text-right"><span className={LABEL}>Saldo</span></th>
                    <th className="p-3"><span className={LABEL}>Situação</span></th>
                    <th className="p-3"><span className={LABEL}>Ações</span></th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayRows.map((r) => (
                      <tr key={r.id} className="transition hover:bg-[#f6faff]">
                        <td className="p-3">
                          <input type="checkbox" aria-label={`Selecionar ${label(r)} de ${clientName(r)}`}
                            className="h-5 w-5 accent-blue-600" disabled={!canReceiveInstallment(contextFor(r) as any, r as any)}
                            checked={selected.includes(r.id)}
                            onChange={(e) => setSelected((s) => e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id))} />
                        </td>
                        <td className="p-3">
                          <p className="font-bold text-slate-900">{clientName(r)}</p>
                          <p className="text-xs text-slate-500">{label(r)} · {receivableKindLabel(r)}</p>
                        </td>
                        <td className="p-3 text-slate-600">{formatDate(dueDay(r))}</td>
                        <td className="p-3 text-right font-extrabold text-[#16263f]">{money(balanceOf(r))}</td>
                        <td className="p-3">{statusPill(r)}</td>
                        <td className="p-3">{rowActions(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 space-y-3 lg:hidden">
                {displayRows.map((r) => (
                  <article key={r.id} className="rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 sm:p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900">{clientName(r)}</p>
                        <p className="text-xs text-slate-500">{label(r)} · {receivableKindLabel(r)} · {formatDate(dueDay(r))}</p>
                      </div>
                      {statusPill(r)}
                    </div>
                    <p className="mt-2 text-lg font-extrabold text-[#16263f]">{money(balanceOf(r))}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label className="inline-flex min-h-[44px] items-center gap-2 pr-2 text-xs font-bold text-slate-600 lg:min-h-[40px]">
                        <input type="checkbox" className="h-5 w-5 accent-blue-600" disabled={!canReceiveInstallment(contextFor(r) as any, r as any)}
                          checked={selected.includes(r.id)}
                          onChange={(e) => setSelected((s) => e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id))} />
                        Lote
                      </label>
                      {rowActions(r)}
                    </div>
                  </article>
                ))}
              </div>
              <div className="mt-4"><PaginationBar page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} /></div>
            </>
          )}
        </section>
      ) : (
        <section className={`${CARD} p-3.5 sm:p-5`}><span className={FILETE} />
          <div className="ij-tabbar -mx-1 flex items-center gap-2 px-1 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
            {([['mes', 'Este mês'], ['30d', 'Últimos 30 dias'], ['tudo', 'Tudo']] as const).map(([key, l]) => (
              <button key={key} type="button" onClick={() => setStatementPeriod(key)}
                className={`${statementPeriod === key ? BTN_CHIP_ACTIVE : BTN_CHIP} min-h-[44px] lg:min-h-[40px]`}>{l}</button>
            ))}
            <select value={statementMethod} onChange={(e) => setStatementMethod(e.target.value)}
              aria-label="Forma de pagamento"
              className="min-h-[44px] lg:min-h-[40px] rounded-xl border border-[#e3e8f2] bg-white px-3 py-2 text-sm font-semibold text-slate-700">
              <option value="">Todas as formas</option>
              {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <span className="ml-auto shrink-0 text-sm font-extrabold text-[#16263f]">
              Total recebido: {money(statementTotal, 'receivable_monthly')}
            </span>
            <button type="button" className={`${BTN_OUTLINE} min-h-[44px] lg:min-h-[40px]`}
              onClick={() => downloadCsv('extrato-recebimentos.csv',
                ['\uFEFFData;Cliente;Parcela;Forma;Conta;Valor',
                  ...statement.map((p: any) => [p.payment_date, `"${p.installments?.contracts?.clients?.name || ''}"`,
                    p.installments ? installmentPathLabel(p.installments as ReceivableRow) : '', p.payment_method || '',
                    `"${p.bank_accounts?.name || ''}"`, formatCurrency(Number(p.amount || 0))].join(';'))].join('\n'))}>
              <Download size={15} /> Exportar
            </button>
          </div>
          {statement.length === 0
            ? <EmptyState title="Sem recebimentos no período" text="Troque o período ou a forma de pagamento para ver outros recebimentos." />
            : (
              <div className="mt-3 divide-y divide-slate-100">
                {statement.map((p: any) => (
                  <div key={p.id} className="flex flex-wrap items-center gap-2.5 py-2.5 sm:gap-3 sm:py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {p.installments?.contracts?.clients?.name || 'Cliente não informado'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDate(String(p.payment_date || '').slice(0, 10))} · {p.installments ? `${label(p.installments as ReceivableRow)} · ${receivableKindLabel(p.installments as ReceivableRow)}` : 'Honorários'} · {p.payment_method || 'Forma não informada'}
                        {p.bank_accounts?.name ? ` · ${p.bank_accounts.name}` : ''}
                        {String(p.type || '').toLowerCase() === 'reversal' ? ' · estorno' : ''}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-[#16263f]">{money(Number(p.amount || 0), 'receivable_monthly')}</p>
                    {p.installment_id && String(p.type || '').toLowerCase() !== 'reversal' &&
                      p.installments &&
                      ['estornar', 'desfazer'].includes(
                        reversalMode(contextFor(p.installments as ReceivableRow) as any,
                          p.installments as any) || '') && (
                      <BtnAcao slug="receivables.update" mode="hide" type="button"
                        className={`${BTN_OUTLINE} min-h-[44px] lg:min-h-[40px]`}
                        onClick={() => setReverseRow(p.installments as ReceivableRow)}>
                        <RotateCcw size={14} />{' '}
                        {reversalMode(contextFor(p.installments as ReceivableRow) as any,
                          p.installments as any) === 'desfazer'
                          ? 'Desfazer desdobramento' : 'Estornar'}
                      </BtnAcao>
                    )}
                  </div>
                ))}
              </div>
            )}
        </section>
      )}

      {/* Detalhe em gaveta */}
      {detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" role="dialog" aria-label="Detalhe da parcela"
          onClick={() => setDetail(null)}>
          <aside className="h-full w-full overflow-y-auto overscroll-contain bg-white p-3.5 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={LABEL}>{label(detail)}</p>
                <h3 className="mt-1 break-words text-lg font-extrabold text-[#16263f]">{clientName(detail)}</h3>
              </div>
              <button type="button" aria-label="Fechar detalhe" onClick={() => setDetail(null)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#e3e8f2] text-slate-600 lg:h-10 lg:w-10"><X size={18} /></button>
            </div>
            <div className="mt-4 space-y-2 rounded-[18px] border border-[#e3e8f2] bg-[#f9fbfe] p-4 text-sm">
              <p className="flex justify-between"><span className="text-slate-500">Tipo</span><b>{receivableKindLabel(detail)}</b></p>
              <p className="flex justify-between"><span className="text-slate-500">Valor da parcela</span><b>{money(Number(detail.amount || 0))}</b></p>
              <p className="flex justify-between"><span className="text-slate-500">Já recebido</span><b>{money(Number(detail.amountPaid || 0))}</b></p>
              <p className="flex justify-between"><span className="text-slate-500">Saldo</span><b>{money(balanceOf(detail))}</b></p>
              {isDesdobrada(contextFor(detail) as any, detail as any) && (
                <p className="text-xs text-[#40597a]">Parcela desdobrada: o saldo mora na folha{' '}
                  {installmentPathLabel(treeLeafFor(contextFor(detail) as any, detail as any) as any)} —
                  receba e prorrogue na folha.</p>
              )}
              <p className="flex justify-between"><span className="text-slate-500">Vencimento</span><b>{formatDate(dueDay(detail))}</b></p>
              {(detail as any).original_due_date && (
                <p className="flex justify-between"><span className="text-slate-500">Data original</span>
                  <b>{formatDate(String((detail as any).original_due_date).slice(0, 10))}</b></p>
              )}
              {(detail as any).due_date_reason && (
                <p className="text-xs text-amber-700">Prorrogação registrada: {(detail as any).due_date_reason}</p>
              )}
              <div>{statusPill(detail)}</div>
              {(() => {
                const preview = commissionPreview(detail, balanceOf(detail), contextFor(detail))
                return preview ? (
                  <p className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                    Comissão prevista de {preview.indicatorName}: {money(preview.value)} ({preview.percent}% do valor aplicado;
                    excedente não gera comissão).
                  </p>
                ) : null
              })()}
            </div>
            <div className="mt-4">{rowActions(detail)}</div>
            <h4 className="mt-4 sm:mt-6 flex items-center gap-2 text-sm font-extrabold text-[#16263f]">
              <History size={16} /> Recebimentos desta parcela
            </h4>
            {detailPayments.length === 0
              ? <p className="mt-2 text-sm text-slate-500">Nenhum recebimento registrado ainda.</p>
              : <div className="mt-2 divide-y divide-slate-100">
                  {detailPayments.map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <span className="text-slate-600">
                        {formatDate(String(p.payment_date || '').slice(0, 10))}
                        {p.bank_accounts?.name ? ` · ${p.bank_accounts.name}` : ''}
                        {String(p.type || '').toLowerCase() === 'reversal' ? ' · estorno' : ''}
                      </span>
                      <b className="text-[#16263f]">{money(Number(p.amount || 0), 'receivable_monthly')}</b>
                    </div>
                  ))}
                </div>}
          </aside>
        </div>
      )}

      {/* Prorrogar (única ação de nova data, com motivo) */}
      <Modal isOpen={Boolean(prorogueRow)} onClose={() => setProrogueRow(null)}
        title="Prorrogar parcela" className="max-w-lg">
        {prorogueRow && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {clientName(prorogueRow)} · {label(prorogueRow)} · vence em {formatDate(dueDay(prorogueRow))}.
              A data original e o motivo ficam registrados no histórico da parcela.
            </p>
            <div>
              <label className={LABEL} htmlFor="nova-data">Nova data de vencimento</label>
              <input id="nova-data" type="date" value={prorogueDate}
                onChange={(e) => setProrogueDate(e.target.value)} className={`${INPUT} mt-1.5`} />
            </div>
            <div>
              <label className={LABEL} htmlFor="motivo-ajuste">Motivo da prorrogação</label>
              <input id="motivo-ajuste" value={prorogueReason}
                onChange={(e) => setProrogueReason(e.target.value)}
                placeholder="Ex.: acordo com o cliente, aguardando INSS..."
                className={`${INPUT} mt-1.5`} />
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end [&>*]:min-h-[44px] [&>*]:w-full sm:[&>*]:min-h-0 sm:[&>*]:w-auto">
              <button type="button" className={BTN_SECONDARY} onClick={() => setProrogueRow(null)}>Cancelar</button>
              <BtnAcao slug="receivables.update" type="button" className={BTN_PRIMARY_FOOTER}
                disabled={!prorogueDate} onClick={saveProrogue}>
                <Check size={16} /> Prorrogar
              </BtnAcao>
            </div>
          </div>
        )}
      </Modal>

      {/* Lote sequencial seguro */}
      <Modal isOpen={batchOpen} onClose={() => !batchBusy && setBatchOpen(false)}
        title="Receber em lote" className="max-w-lg">
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            {selected.length} parcela(s) selecionada(s), recebidas uma por uma pelo saldo.
            Se uma falhar, as anteriores ficam recebidas e continuar não duplica.
            {batchDone.length > 0 && ` Já recebidas nesta rodada: ${batchDone.length}.`}
          </p>
          <div>
            <label className={LABEL} htmlFor="lote-conta">Conta</label>
            <select id="lote-conta" value={batchAccount} onChange={(e) => setBatchAccount(e.target.value)} className={`${INPUT} mt-1.5`}>
              <option value="">Selecione a conta</option>
              {bankAccounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor="lote-categoria">Categoria</label>
            <select id="lote-categoria" value={batchCategory} onChange={(e) => setBatchCategory(e.target.value)} className={`${INPUT} mt-1.5`}>
              <option value="">Selecione a categoria</option>
              {financialCategories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor="lote-forma">Forma de pagamento</label>
            <select id="lote-forma" value={batchMethod} onChange={(e) => setBatchMethod(e.target.value)} className={`${INPUT} mt-1.5`}>
              {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end [&>*]:min-h-[44px] [&>*]:w-full sm:[&>*]:min-h-0 sm:[&>*]:w-auto">
            <button type="button" className={BTN_SECONDARY} disabled={batchBusy} onClick={() => setBatchOpen(false)}>Cancelar</button>
            <BtnAcao slug="receivables.update" type="button" className={BTN_PRIMARY_FOOTER}
              disabled={batchBusy} onClick={runBatch}>
              <Check size={16} /> {batchBusy ? 'Recebendo...' : 'Receber lote'}
            </BtnAcao>
          </div>
        </div>
      </Modal>

      {receiveRow && (
        <ReceiveInstallmentModal
          isOpen={Boolean(receiveRow)} onClose={() => setReceiveRow(null)}
          installment={receiveRow} installmentLabel={label(receiveRow)}
          clientName={clientName(receiveRow)} bankAccounts={bankAccounts}
          financialCategories={financialCategories} userId={userId} isVisible={isVisible}
          onSuccess={() => { setReceiveRow(null); refreshAll() }}
        />
      )}
      {reverseRow && (
        <ReverseInstallmentModal
          isOpen={Boolean(reverseRow)} onClose={() => setReverseRow(null)}
          installmentId={reverseRow.id} installmentLabel={label(reverseRow)}
          clientName={clientName(reverseRow)} bankAccounts={bankAccounts}
          userId={userId}
          onSuccess={() => { setReverseRow(null); refreshAll() }}
        />
      )}

      {/* Navegação inferior no celular */}
      <nav aria-label="Atalhos" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-[#e3e8f2] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <Link href="/" className="flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-slate-600">
          <FileText size={18} /> Painel
        </Link>
        <button type="button" onClick={() => setTab('parcelas')}
          className={cn('flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold',
            tab === 'parcelas' ? 'text-blue-700' : 'text-slate-600')}>
          <Receipt size={18} /> Parcelas
        </button>
        <button type="button" onClick={() => setTab('extrato')}
          className={cn('flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold',
            tab === 'extrato' ? 'text-blue-700' : 'text-slate-600')}>
          <History size={18} /> Extrato
        </button>
        <Link href="/fluxo-caixa" className="flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-slate-600">
          <Wallet size={18} /> Caixa
        </Link>
      </nav>
    </div>
  )
}
