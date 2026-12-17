'use client'

import { CheckCircle2, Info, Star, TrendingUp } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { avatarClass, chipClass, initials, progressOf } from './portal-utils'
import type { PortalProcess } from './types'

export function ReceivablesPanel({ processes }: { processes: PortalProcess[] }) {
  usePrivacyVersion()

  const items = processes
    .filter((process) => process.contract_status !== 'Cancelado' && process.remaining_balance > 0)
    .sort((a, b) => b.remaining_balance - a.remaining_balance)

  const total = items.reduce((acc, process) => acc + process.remaining_balance, 0)
  const settled = processes.filter(
    (process) => process.contract_status !== 'Cancelado' && process.total_commission > 0 && process.remaining_balance <= 0,
  ).length

  return (
    <div>
      <div className="relative mb-4 flex items-center justify-between gap-4 overflow-hidden rounded-2xl border border-blue-500/20 bg-gradient-to-br from-[#0b1220] to-[#16233c] p-4 sm:px-[22px] sm:py-[19px] text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 h-60 w-60 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(6,182,212,0.25), transparent 65%)' }}
        />
        <div className="relative">
          <p className="text-[9px] font-extrabold uppercase tracking-[0.15em] text-slate-400">Valores a receber</p>
          <p className="mt-1.5 break-words text-[20px] font-extrabold tracking-[-0.04em] tabular-nums text-cyan-300 sm:text-[28px]">
            {formatCurrency(total)}
          </p>
          <p className="mt-1 text-[10.5px] font-semibold text-slate-400">
            {items.length} processo(s) com saldo em aberto{settled > 0 ? ` · ${settled} já quitado(s)` : ''}
          </p>
        </div>
        <div className="relative grid h-[42px] w-[42px] flex-none place-items-center rounded-xl border border-white/10 bg-white/[0.07] text-cyan-300">
          <TrendingUp size={19} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
        <div className="min-w-0">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/50 px-4 py-8 text-center sm:py-10">
              <CheckCircle2 size={26} className="text-emerald-500" />
              <p className="text-sm font-extrabold text-emerald-800">Tudo quitado por aqui</p>
              <p className="max-w-sm text-[11px] font-semibold text-emerald-700/70">
                Não há saldo de comissão em aberto nos processos indicados por você neste momento.
              </p>
            </div>
          ) : (
            items.map((process) => {
              const partial = process.total_paid > 0
              return (
                <article
                  key={process.contract_id}
                  className="mb-2.5 rounded-[14px] border border-slate-200/80 bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,0.04)] transition hover:border-blue-100 hover:shadow-[0_10px_24px_rgba(37,99,235,0.06)]"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={`grid h-[34px] w-[34px] flex-none place-items-center rounded-[10px] text-[10px] font-extrabold ${avatarClass(process.contract_status)}`}
                    >
                      {initials(process.client_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-extrabold text-slate-900">{process.client_name}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9.5px] font-semibold text-slate-400">
                        Processo #{process.contract_id}
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[8.5px] font-extrabold ${chipClass(process.contract_status)}`}
                        >
                          <span className="h-1 w-1 rounded-full bg-current" />
                          {process.contract_status}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[8.5px] font-extrabold ${
                            partial ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {partial ? 'Parcial' : 'Pendente'}
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[14px] font-extrabold tabular-nums text-blue-700">
                        {formatCurrency(process.remaining_balance)}
                      </p>
                      <p className="text-[8.5px] font-bold uppercase tracking-wide text-slate-400">a receber</p>
                    </div>
                  </div>

                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-500"
                      style={{ width: `${progressOf(process)}%` }}
                    />
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-[10px] font-semibold text-slate-500">
                    <span>
                      Comissão total{' '}
                      <b className="font-extrabold text-slate-900">{formatCurrency(process.total_commission)}</b>
                    </span>
                    <span>
                      Pago <b className="font-extrabold text-emerald-700">{formatCurrency(process.total_paid)}</b>
                    </span>
                    <span>
                      A receber{' '}
                      <b className="font-extrabold text-blue-700">{formatCurrency(process.remaining_balance)}</b>
                    </span>
                  </div>
                </article>
              )
            })
          )}
        </div>

        <div className="grid gap-3">
          <div className="flex gap-3 rounded-[14px] border border-blue-100 bg-blue-50 px-3.5 py-3 text-[10.5px] sm:px-4 sm:py-3.5 font-semibold leading-relaxed text-blue-800">
            <span className="grid h-7 w-7 flex-none place-items-center rounded-[9px] bg-blue-100 text-blue-700">
              <Info size={14} />
            </span>
            <div>
              <b className="font-extrabold">Como funciona a liberação</b>
              <br />A comissão é liberada conforme o recebimento dos honorários do contrato. Cada pagamento aparece
              aqui automaticamente, com data e comprovante.
            </div>
          </div>
          <div className="flex gap-3 rounded-[14px] border border-[#efe0b4] bg-gradient-to-br from-[#fffaf0] to-[#fdf3d8] px-3.5 py-3 text-[10.5px] sm:px-4 sm:py-3.5 font-semibold leading-relaxed text-[#7a5b12]">
            <span className="grid h-7 w-7 flex-none place-items-center rounded-[9px] bg-[#f7e8b5] text-[#92700f]">
              <Star size={14} />
            </span>
            <div>
              <b className="font-extrabold">Seu lugar é de destaque</b>
              <br />Processos indicados por você recebem acompanhamento dedicado da equipe do escritório. Em caso de
              dúvida, fale com o seu contato de parceria.
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
