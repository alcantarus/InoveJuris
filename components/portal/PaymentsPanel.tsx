'use client'

import { useMemo } from 'react'
import { Coins } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { ReceiptButton } from './ReceiptButton'
import { EMPTY_STATE, monthKey, monthLabel, shortDate } from './portal-utils'
import type { PortalProcess } from './types'

export function PaymentsPanel({ processes }: { processes: PortalProcess[] }) {
  usePrivacyVersion()

  const rows = useMemo(
    () =>
      processes
        .flatMap((process) => process.payments.map((payment) => ({ payment, process })))
        .sort((a, b) => new Date(b.payment.created_at).getTime() - new Date(a.payment.created_at).getTime()),
    [processes],
  )

  const groups = useMemo(() => {
    const map = new Map<string, typeof rows>()
    rows.forEach((row) => {
      const key = monthKey(row.payment.created_at)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(row)
    })
    return Array.from(map.entries())
  }, [rows])

  const total = rows.reduce((acc, row) => acc + row.payment.amount_paid, 0)
  const latest = rows[0]

  return (
    <div>
      <div className="relative mb-4 flex items-center justify-between gap-4 overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-[#0b1220] to-[#16233c] p-4 sm:px-[22px] sm:py-[19px] text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-24 h-60 w-60 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(16,185,129,0.22), transparent 65%)' }}
        />
        <div className="relative">
          <p className="text-[9px] font-extrabold uppercase tracking-[0.15em] text-slate-400">
            Comissões já pagas
          </p>
          <p className="mt-1.5 break-words text-[20px] font-extrabold tracking-[-0.04em] tabular-nums text-emerald-300 sm:text-[28px]">
            {formatCurrency(total)}
          </p>
          <p className="mt-1 text-[10.5px] font-semibold text-slate-400">
            {rows.length} pagamentos{latest ? ` · último em ${shortDate(latest.payment.created_at)}` : ''}
          </p>
        </div>
        <div className="relative grid h-[42px] w-[42px] flex-none place-items-center rounded-xl border border-white/10 bg-white/[0.07] text-emerald-300">
          <Coins size={19} />
        </div>
      </div>

      {groups.length === 0 ? (
        <div className={EMPTY_STATE}>Nenhum pagamento de comissão registrado ainda.</div>
      ) : (
        groups.map(([key, items]) => {
          const monthTotal = items.reduce((acc, item) => acc + item.payment.amount_paid, 0)
          return (
            <section key={key} className="mb-4">
              <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 px-0.5 pb-1.5">
                <b className="text-[11.5px] font-extrabold capitalize text-slate-900">
                  {monthLabel(items[0].payment.created_at)}
                </b>
                <span className="text-[10.5px] font-extrabold tabular-nums text-emerald-700">
                  {formatCurrency(monthTotal)}
                </span>
              </div>
              {items.map(({ payment, process }) => (
                <div
                  key={`${process.contract_id}-${payment.id}`}
                  className="flex items-center gap-2.5 border-b border-dashed border-slate-100 py-2.5 last:border-0"
                >
                  <span className="h-2 w-2 flex-none rounded-full bg-gradient-to-br from-emerald-500 to-emerald-400 ring-4 ring-emerald-50" />
                  <span className="w-11 flex-none text-[9.5px] font-extrabold text-slate-400">
                    {shortDate(payment.created_at)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[11.5px] font-extrabold text-slate-900">
                      {process.client_name}
                    </b>
                    <span className="block truncate text-[9px] font-semibold text-slate-400">
                      Processo #{process.contract_id} · {payment.description || 'Pagamento de comissão'}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-[11.5px] font-extrabold tabular-nums text-emerald-700">
                    {formatCurrency(payment.amount_paid)}
                  </span>
                  <ReceiptButton process={process} iconOnly />
                </div>
              ))}
            </section>
          )
        })
      )}
    </div>
  )
}
