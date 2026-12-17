'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  ArrowDownCircle, ArrowUpCircle, Banknote, CreditCard, Download,
  FileText, Landmark, QrCode, Receipt, RotateCcw, X,
} from 'lucide-react'
import { Modal } from '@/components/Modal'
import { supabase } from '@/lib/supabase'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { ContractNumberBadge } from '@/components/ui/ContractNumberBadge'
import { toast } from 'react-hot-toast'
import { BTN_OUTLINE, BTN_SECONDARY } from '@/lib/button-styles'
import { getAppEnv } from '@/lib/env'
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token'
import {
  buildContractStatement, installmentPathLabel, type ContractStatement,
  type StatementEntry,
} from '@/lib/contas-receber-synapse'

interface ContractStatementModalProps {
  isOpen: boolean
  onClose: () => void
  contractId: number
  contractTitle: string
  contractNumber?: string | number | null
  processNumber?: string | null
}

type StatementFilter = 'todos' | 'honorarios' | 'gps' | 'estornos'

const EMPTY_STATEMENT: ContractStatement = {
  entries: [], totalReceived: 0, grossReceived: 0, totalReversed: 0,
  openBalance: 0, contractTotal: 0, progressPercent: 0, paidInstallmentsCount: 0,
}

const FILTERS: { id: StatementFilter; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'honorarios', label: 'Honorários' },
  { id: 'gps', label: 'GPS' },
  { id: 'estornos', label: 'Estornos' },
]

function methodIcon(method?: string | null) {
  const m = String(method || '').toLowerCase()
  if (m.includes('pix')) return QrCode
  if (m.includes('cart')) return CreditCard
  if (m.includes('dep') || m.includes('transfer') || m.includes('ted') || m.includes('doc')) return Landmark
  if (m.includes('dinheiro') || m.includes('espécie') || m.includes('especie')) return Banknote
  return Receipt
}

function dayLabel(day: string): string {
  if (!day) return 'Sem data'
  const today = new Date()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  if (day === iso(today)) return 'Hoje'
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  if (day === iso(yesterday)) return 'Ontem'
  return formatDate(day)
}

const csvCell = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`

export function ContractStatementModal({ isOpen, onClose, contractId, contractTitle, contractNumber, processNumber }: ContractStatementModalProps) {
  usePrivacyVersion()
  const [statement, setStatement] = useState<ContractStatement>(EMPTY_STATEMENT)
  const [loading, setLoading] = useState(false)
  const [filter, setFilter] = useState<StatementFilter>('todos')
  const [exportOpen, setExportOpen] = useState(false)

  const fetchPayments = useCallback(async () => {
    setLoading(true)
    try {
      // Extrato escopado pela sessão: environment + organization sempre,
      // nas parcelas e nos pagamentos (nunca mistura produção/homologação).
      await awaitSessionReady()
      const environment = getAppEnv()
      const organizationId = getSessionOrganizationId()
      if (!organizationId) {
        toast.error('Organização ativa não identificada na sessão.')
        setStatement(EMPTY_STATEMENT)
        return
      }

      const { data: installments, error: instError } = await supabase
        .from('installments')
        .select('*')
        .eq('contract_id', contractId)
        .eq('environment', environment)
        .eq('organization_id', organizationId)

      if (instError) {
        toast.error('Erro ao buscar parcelas')
        console.error('Erro installments:', instError)
        return
      }

      const installmentIds = (installments || []).map((i: any) => i.id)
      let paymentRows: any[] = []
      if (installmentIds.length > 0) {
        const { data, error: payError } = await supabase
          .from('payments')
          .select('*, financial_categories(name)')
          .in('installment_id', installmentIds)
          .eq('environment', environment)
          .eq('organization_id', organizationId)
          .order('payment_date', { ascending: false })
        if (payError) {
          toast.error('Erro ao buscar pagamentos')
          console.error('Erro payments:', payError)
          return
        }
        paymentRows = data || []
      }

      // Árvore residual: pagamento de mãe/nó/folha entra; Parcelas
      // Pagas conta quitadas reais. Ver buildContractStatement.
      setStatement(buildContractStatement(installments || [], paymentRows, {
        environment, organizationId,
      }))
    } finally {
      setLoading(false)
    }
  }, [contractId])

  useEffect(() => {
    if (isOpen && contractId) {
      setFilter('todos')
      setExportOpen(false)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchPayments()
    }
  }, [isOpen, contractId, fetchPayments])

  const filtered = useMemo(() => statement.entries.filter((e) => {
    if (filter === 'estornos') return e.isReversal
    if (filter === 'honorarios') return !e.isReversal && e.kind === 'honorarios'
    if (filter === 'gps') return !e.isReversal && e.kind === 'gps'
    return true
  }), [statement.entries, filter])

  const grouped = useMemo(() => {
    const groups = new Map<string, StatementEntry[]>()
    for (const e of filtered) {
      const day = String(e.payment_date || '').slice(0, 10)
      const list = groups.get(day) || []
      list.push(e)
      groups.set(day, list)
    }
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [filtered])

  const exportCsv = () => {
    const rows = [
      ['Data', 'Parcela', 'Tipo', 'Categoria', 'Forma', 'Valor'],
      ...filtered.map((e) => [
        formatDate(String(e.payment_date || '')),
        e.installments ? installmentPathLabel(e.installments) : '-',
        e.isReversal ? 'Estorno' : e.kindLabel,
        e.isReversal ? 'Estorno' : (e.financial_categories?.name || '-'),
        e.isReversal ? '-' : (e.payment_method || '-'),
        ((e.isReversal ? -1 : 1) * Number(e.amount || 0)).toFixed(2).replace('.', ','),
      ]),
      [],
      ['Recebimentos', statement.grossReceived.toFixed(2).replace('.', ',')],
      ['Estornos', (-statement.totalReversed).toFixed(2).replace('.', ',')],
      ['Total recebido', statement.totalReceived.toFixed(2).replace('.', ',')],
      ['Saldo em aberto', statement.openBalance.toFixed(2).replace('.', ',')],
    ]
    const content = '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `extrato-recebimentos-contrato-${contractId}.csv`
    a.click()
    URL.revokeObjectURL(url)
    setExportOpen(false)
  }

  const exportPdf = () => {
    setExportOpen(false)
    // PDF pela impressão do navegador, só com o extrato visível.
    const printRoot = document.createElement('div')
    printRoot.id = 'extrato-print-root'
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    printRoot.innerHTML = `
      <h1>Extrato de Recebimentos — Contrato #${esc(String(contractId))}</h1>
      <p>${esc(contractTitle)}</p>
      <p>Total recebido: ${esc(formatCurrency(statement.totalReceived))} ·
         Parcelas pagas: ${statement.paidInstallmentsCount} ·
         Estornos: ${esc(formatCurrency(statement.totalReversed))} ·
         Saldo em aberto: ${esc(formatCurrency(statement.openBalance))}</p>
      <table>
        <thead><tr><th>Data</th><th>Parcela</th><th>Tipo</th><th>Categoria</th><th>Forma</th><th>Valor</th></tr></thead>
        <tbody>${filtered.map((e) => `<tr>
          <td>${esc(formatDate(String(e.payment_date || '')))}</td>
          <td>${esc(e.installments ? installmentPathLabel(e.installments) : '-')}</td>
          <td>${esc(e.isReversal ? 'Estorno' : e.kindLabel)}</td>
          <td>${esc(e.isReversal ? 'Estorno' : (e.financial_categories?.name || '-'))}</td>
          <td>${esc(e.isReversal ? '-' : (e.payment_method || '-'))}</td>
          <td>${e.isReversal ? '− ' : ''}${esc(formatCurrency(e.amount))}</td>
        </tr>`).join('')}</tbody>
      </table>
      <p>Recebimentos ${esc(formatCurrency(statement.grossReceived))} − Estornos ${esc(formatCurrency(statement.totalReversed))} = Total ${esc(formatCurrency(statement.totalReceived))}</p>`
    const style = document.createElement('style')
    style.textContent = `
      #extrato-print-root{display:none}
      @media print{
        body>*{display:none!important}
        #extrato-print-root{display:block!important;font-family:sans-serif;color:#16263f;padding:24px}
        #extrato-print-root h1{font-size:18px}
        #extrato-print-root table{width:100%;border-collapse:collapse;font-size:12px}
        #extrato-print-root th,#extrato-print-root td{border-bottom:1px solid #e3e8f2;padding:6px;text-align:left}
      }`
    document.body.appendChild(style)
    document.body.appendChild(printRoot)
    const cleanup = () => { printRoot.remove(); style.remove() }
    window.addEventListener('afterprint', cleanup, { once: true })
    window.print()
    setTimeout(cleanup, 1000)
  }

  const kpis = [
    { label: 'Total recebido', value: formatCurrency(statement.totalReceived), tone: 'text-emerald-900', bar: 'from-emerald-500 to-cyan-500', bg: 'border-emerald-100 bg-emerald-50' },
    { label: 'Parcelas pagas', value: String(statement.paidInstallmentsCount), tone: 'text-slate-900', bar: 'from-blue-600 to-cyan-500', bg: 'border-[#e3e8f2] bg-slate-50/60' },
    { label: 'Estornos', value: formatCurrency(statement.totalReversed), tone: 'text-red-700', bar: 'from-red-500 to-rose-400', bg: 'border-red-100 bg-red-50/70' },
    { label: 'Saldo em aberto', value: formatCurrency(statement.openBalance), tone: 'text-slate-900', bar: 'from-blue-600 to-cyan-500', bg: 'border-[#e3e8f2] bg-slate-50/60' },
  ]

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Extrato de Recebimentos" className="max-w-4xl">
      <div className="space-y-4 sm:space-y-5">
        {/* Hero Synapse */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-blue-600 to-cyan-500 p-4 text-white shadow-[0_18px_40px_-18px_rgba(37,99,235,.55)] sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-blue-100">Contrato / Cliente</p>
              <p className="mt-1 break-words text-lg font-extrabold leading-tight tracking-tight sm:text-xl">{contractTitle}</p>
              <div className="mt-2">
                <ContractNumberBadge
                  contractNumber={contractNumber}
                  processNumber={processNumber}
                  contractId={contractId}
                />
              </div>
            </div>
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-bold text-white backdrop-blur transition hover:bg-white/25"
                aria-haspopup="menu"
                aria-expanded={exportOpen}
              >
                <Download className="h-4 w-4" />
                Exportar
              </button>
              {exportOpen && (
                <div role="menu" className="absolute right-0 z-20 mt-2 w-44 overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-1.5 text-slate-700 shadow-[0_24px_50px_-20px_rgba(22,38,63,.35)]">
                  <button type="button" role="menuitem" onClick={exportPdf} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold hover:bg-[#f6faff]">
                    <FileText className="h-4 w-4 text-blue-600" /> PDF
                  </button>
                  <button type="button" role="menuitem" onClick={exportCsv} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-semibold hover:bg-[#f6faff]">
                    <Download className="h-4 w-4 text-blue-600" /> CSV
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="mt-4">
            <div className="flex items-center justify-between text-[11px] font-bold text-blue-50">
              <span>{statement.progressPercent.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% do contrato recebido</span>
              <span>{formatCurrency(statement.totalReceived)} de {formatCurrency(statement.contractTotal)}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/25" role="progressbar" aria-valuenow={Math.round(statement.progressPercent)} aria-valuemin={0} aria-valuemax={100}>
              <div
                className="h-full rounded-full bg-white transition-all"
                style={{ width: `${statement.progressPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* KPIs: 2 colunas no celular, 4 no tablet/desktop */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {kpis.map((k) => (
            <div key={k.label} className={cn('relative min-w-0 overflow-hidden rounded-[18px] border p-3.5 sm:p-4', k.bg)}>
              <span className={cn('absolute left-3.5 right-3.5 top-0 h-[3px] rounded-b bg-gradient-to-r', k.bar)} />
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{k.label}</p>
              <p className={cn('mt-1 break-words text-[18px] font-extrabold leading-tight tracking-tight sm:text-xl', k.tone)}>{k.value}</p>
            </div>
          ))}
        </div>

        {/* Filtros */}
        <div className="ij-tabbar flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filtrar extrato">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                'inline-flex min-h-[44px] shrink-0 items-center rounded-full px-4 text-sm font-bold transition',
                filter === f.id
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-12px_rgba(37,99,235,.7)]'
                  : 'border border-[#e3e8f2] bg-white text-slate-600 hover:bg-[#f6faff]',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Movimentações agrupadas por dia */}
        {loading ? (
          <p className="p-4 text-center text-slate-500">Carregando histórico...</p>
        ) : grouped.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-[#e3e8f2] bg-white p-6 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-dashed border-[#e3e8f2] text-slate-400">
              <Receipt className="h-5 w-5" />
            </span>
            <p className="mt-3 font-bold text-slate-900">Nenhum pagamento registrado.</p>
            <p className="mt-1 text-sm text-slate-500">Quando houver recebimento neste contrato, ele aparece aqui.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {grouped.map(([day, entries]) => (
              <section key={day || 'sem-data'} aria-label={dayLabel(day)}>
                <h4 className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  {dayLabel(day)}
                </h4>
                <div className="overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white">
                  {entries.map((e, idx) => {
                    const MethodIcon = e.isReversal ? RotateCcw : methodIcon(e.payment_method)
                    return (
                      <div
                        key={e.id}
                        className={cn(
                          'flex min-w-0 items-center gap-3 p-3.5 sm:p-4',
                          idx > 0 && 'border-t border-slate-100',
                          e.isReversal && 'bg-red-50/60',
                        )}
                      >
                        <span className={cn(
                          'grid h-10 w-10 shrink-0 place-items-center rounded-xl',
                          e.isReversal ? 'bg-red-100 text-red-600' : 'bg-[#edf5ff] text-blue-700',
                        )}>
                          <MethodIcon className="h-[18px] w-[18px]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                            <span>Parcela {e.installments ? installmentPathLabel(e.installments) : '-'}</span>
                            <span className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                              e.isReversal
                                ? 'border-red-200 bg-red-50 text-red-700'
                                : e.kind === 'gps'
                                  ? 'border-cyan-200 bg-cyan-50 text-cyan-700'
                                  : 'border-blue-200 bg-blue-50 text-blue-700',
                            )}>
                              <span className={cn('h-1.5 w-1.5 rounded-full', e.isReversal ? 'bg-red-500' : e.kind === 'gps' ? 'bg-cyan-500' : 'bg-blue-600')} />
                              {e.isReversal ? 'Estorno' : e.kindLabel}
                            </span>
                          </p>
                          <p className="mt-0.5 break-words text-xs text-slate-500">
                            {e.isReversal ? 'Estorno' : (e.financial_categories?.name || '-')}
                            {!e.isReversal && e.payment_method ? ` · ${e.payment_method}` : ''}
                            {' · '}{formatDate(String(e.payment_date || ''))}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {e.isReversal
                            ? <ArrowUpCircle className="h-4 w-4 text-red-500" aria-hidden="true" />
                            : <ArrowDownCircle className="h-4 w-4 text-emerald-500" aria-hidden="true" />}
                          <span className={cn('whitespace-nowrap font-extrabold tracking-tight', e.isReversal ? 'text-red-600' : 'text-emerald-600')}>
                            {e.isReversal ? '− ' : ''}{formatCurrency(e.amount)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Conciliação */}
        <div className="rounded-[18px] border border-[#e3e8f2] bg-[#f6faff] p-3.5 text-sm text-slate-600 sm:p-4">
          <span className="font-bold text-slate-900">Conciliação:</span>{' '}
          Recebimentos {formatCurrency(statement.grossReceived)} − Estornos {formatCurrency(statement.totalReversed)} ={' '}
          <span className="font-extrabold text-emerald-700">Total {formatCurrency(statement.totalReceived)}</span>
        </div>

        <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex justify-end border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={onClose}
            className={`${BTN_SECONDARY} min-h-[44px] w-full sm:min-h-0 sm:w-auto`}
          >
            <X size={16} />
            Fechar
          </button>
        </div>
      </div>
    </Modal>
  )
}
