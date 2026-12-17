'use client'

import { ArrowRight } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { Card, CardHeader } from './PortalCard'
import { avatarClass, chipClass, initials, progressOf, shortDate } from './portal-utils'
import type { PortalProcess, PortalTab, PortalTotals } from './types'

interface OverviewPanelProps {
  processes: PortalProcess[]
  totals: PortalTotals
  onNavigate: (tab: PortalTab) => void
}

export function OverviewPanel({ processes, totals, onNavigate }: OverviewPanelProps) {
  usePrivacyVersion()

  const spotlight = processes
    .filter((process) => process.contract_status !== 'Cancelado')
    .sort((a, b) => b.remaining_balance - a.remaining_balance || b.total_commission - a.total_commission)
    .slice(0, 4)

  const latestPayments = processes
    .flatMap((process) => process.payments.map((payment) => ({ payment, process })))
    .sort((a, b) => new Date(b.payment.created_at).getTime() - new Date(a.payment.created_at).getTime())
    .slice(0, 4)

  const paidPct = totals.totalCommission > 0 ? (totals.totalPaid / totals.totalCommission) * 100 : 0

  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-[1.45fr_1fr] lg:items-start">
      <div className="grid min-w-0 gap-3 sm:gap-4">
        <Card>
          <CardHeader
            title="Processos pela sua indicação"
            subtitle="Andamento e saldo de cada um"
            action={
              <button
                type="button"
                onClick={() => onNavigate('processes')}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap text-[10.5px] font-extrabold text-blue-600 transition hover:text-blue-700 hover:underline sm:min-h-0"
              >
                Ver todos <ArrowRight size={11} />
              </button>
            }
          />
          <div className="px-3.5 sm:px-[18px] py-3.5">
            {spotlight.length === 0 ? (
              <p className="py-4 text-center text-xs font-semibold text-slate-400">
                Nenhum processo com comissão registrada até o momento.
              </p>
            ) : (
              spotlight.map((process) => (
                <div
                  key={process.contract_id}
                  className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-b border-dashed border-slate-100 py-3 last:border-0 last:pb-1"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-extrabold tracking-[-0.01em] text-slate-900">
                      {process.client_name}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[9.5px] font-semibold text-slate-400">
                      Processo #{process.contract_id}
                      <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[8.5px] font-extrabold ${chipClass(process.contract_status)}`}>
                        <span className="h-1 w-1 rounded-full bg-current" />
                        {process.contract_status}
                      </span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[12.5px] font-extrabold tabular-nums text-blue-700">
                      {formatCurrency(process.remaining_balance)}
                    </p>
                    <p className="text-[8.5px] font-bold uppercase tracking-wide text-slate-400">a receber</p>
                  </div>
                  <div className="col-span-2 mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-400"
                      style={{ width: `${progressOf(process)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Últimos pagamentos"
            subtitle="Comissões creditadas a você"
            action={
              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap text-[10.5px] font-extrabold text-blue-600 transition hover:text-blue-700 hover:underline sm:min-h-0"
              >
                Histórico completo
              </button>
            }
          />
          <div className="px-3.5 sm:px-[18px] py-3.5">
            {latestPayments.length === 0 ? (
              <p className="py-4 text-center text-xs font-semibold text-slate-400">
                Nenhum pagamento de comissão registrado ainda.
              </p>
            ) : (
              latestPayments.map(({ payment, process }) => (
                <div
                  key={`${process.contract_id}-${payment.id}`}
                  className="flex items-center gap-2.5 border-b border-dashed border-slate-100 py-2.5 last:border-0 last:pb-1"
                >
                  <span className="h-2 w-2 flex-none rounded-full bg-gradient-to-br from-emerald-500 to-emerald-400 ring-4 ring-emerald-50" />
                  <span className="w-11 flex-none text-[9.5px] font-extrabold text-slate-400">
                    {shortDate(payment.created_at)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[11.5px] font-extrabold text-slate-900">{process.client_name}</b>
                    <span className="block truncate text-[9px] font-semibold text-slate-400">
                      Processo #{process.contract_id} · {payment.description || 'Pagamento de comissão'}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-[11.5px] font-extrabold tabular-nums text-emerald-700">
                    {formatCurrency(payment.amount_paid)}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <div className="grid min-w-0 gap-3 sm:gap-4">
        <Card>
          <CardHeader title="Resumo da parceria" subtitle="Comissões geradas x recebidas" />
          <div className="px-3.5 sm:px-[18px] py-4">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
              <span className="bg-gradient-to-r from-emerald-600 to-emerald-400" style={{ width: `${paidPct}%` }} />
              <span className="bg-gradient-to-r from-blue-600 to-cyan-500" style={{ width: `${100 - paidPct}%` }} />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                <i className="h-2 w-2 flex-none rounded-[3px] bg-emerald-400" />
                Recebido <b className="font-extrabold text-slate-700">{formatCurrency(totals.totalPaid)}</b>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                <i className="h-2 w-2 flex-none rounded-[3px] bg-cyan-500" />
                A receber <b className="font-extrabold text-slate-700">{formatCurrency(totals.totalRemaining)}</b>
              </span>
            </div>
            <div className="mt-3.5 flex items-baseline justify-between border-t border-dashed border-slate-100 pt-3">
              <span className="text-[10.5px] font-bold text-slate-500">Total em comissões</span>
              <b className="text-sm font-extrabold tracking-[-0.02em] text-slate-900">
                {formatCurrency(totals.totalCommission)}
              </b>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Recebíveis"
            subtitle="Saldo que ainda é seu"
            action={
              <button
                type="button"
                onClick={() => onNavigate('receivables')}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap text-[10.5px] font-extrabold text-blue-600 transition hover:text-blue-700 hover:underline sm:min-h-0"
              >
                Detalhar <ArrowRight size={11} />
              </button>
            }
          />
          <div className="flex items-center justify-between gap-3 px-3.5 sm:px-[18px] py-4">
            <div>
              <p className="text-[20px] font-extrabold tracking-[-0.03em] tabular-nums text-blue-700">
                {formatCurrency(totals.totalRemaining)}
              </p>
              <p className="mt-1 text-[10px] font-semibold text-slate-400">
                {totals.receivableProcesses} processo(s) com saldo em aberto
              </p>
            </div>
            <div className="grid h-11 w-11 flex-none place-items-center rounded-xl bg-blue-50 text-blue-600">
              <ArrowRight size={18} />
            </div>
          </div>
        </Card>

        <div className="relative overflow-hidden rounded-2xl border border-[#d4af37]/25 bg-gradient-to-br from-[#0b1220] to-[#17233c] p-4 sm:p-5">
          <span aria-hidden className="absolute -top-3 right-3 font-serif text-[110px] leading-none text-[#d4af37]/15">
            &ldquo;
          </span>
          <p className="relative font-serif text-[14.5px] italic leading-relaxed text-[#f1e6c2]">
            Cada indicação que você traz chega ao escritório com o peso de uma causa nossa. Cuidamos do seu nome como
            cuidamos do nosso.
          </p>
          <p className="mt-3 text-[9px] font-extrabold uppercase tracking-[0.16em] text-slate-400">
            Equipe InoveJuris
          </p>
        </div>
      </div>
    </div>
  )
}
