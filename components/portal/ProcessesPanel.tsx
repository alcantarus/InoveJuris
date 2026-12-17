'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { cn, formatCurrency, formatPercent } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { ReceiptButton } from './ReceiptButton'
import { EMPTY_STATE, avatarClass, chipClass, fullDate, initials, progressOf, sortPaymentsDesc } from './portal-utils'
import type { PortalProcess } from './types'

const FILTER_ALL = 'all'

export function ProcessesPanel({ processes }: { processes: PortalProcess[] }) {
  usePrivacyVersion()
  const [filter, setFilter] = useState<string>(FILTER_ALL)
  const [query, setQuery] = useState('')
  const [openIds, setOpenIds] = useState<Set<number>>(() => new Set())

  const statuses = useMemo(() => {
    const counts = new Map<string, number>()
    processes.forEach((process) => counts.set(process.contract_status, (counts.get(process.contract_status) ?? 0) + 1))
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  }, [processes])

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return processes.filter((process) => {
      const matchesFilter = filter === FILTER_ALL || process.contract_status === filter
      const matchesQuery =
        !term || process.client_name.toLowerCase().includes(term) || String(process.contract_id).includes(term)
      return matchesFilter && matchesQuery
    })
  }, [processes, filter, query])

  const filteredTotals = useMemo(() => {
    const active = filtered.filter((process) => process.contract_status !== 'Cancelado')
    const total = active.reduce((acc, process) => acc + process.total_commission, 0)
    const paid = active.reduce((acc, process) => acc + process.total_paid, 0)
    return { total, paid, remaining: total - paid }
  }, [filtered])

  function toggleProcess(id: number) {
    setOpenIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  return (
    <div>
      <div className="mb-3.5">
        <h2 className="text-[17px] font-extrabold sm:text-lg tracking-[-0.02em] text-slate-900">
          Todos os processos que chegaram por você
        </h2>
        <p className="mt-1 text-[11.5px] font-medium text-slate-500">
          Valor do contrato, comissão gerada, o que já foi pago e o saldo a receber.
        </p>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <div className="flex flex-wrap gap-1.5">
          <FilterChip
            label="Todos"
            count={processes.length}
            active={filter === FILTER_ALL}
            onClick={() => setFilter(FILTER_ALL)}
          />
          {statuses.map(([status, count]) => (
            <FilterChip
              key={status}
              label={status}
              count={count}
              active={filter === status}
              onClick={() => setFilter(status)}
            />
          ))}
        </div>
        <label className="ml-auto flex min-h-[44px] w-full items-center gap-2 rounded-[10px] border border-slate-200 bg-white px-3 py-2 text-slate-400 shadow-sm sm:w-[260px]">
          <Search size={13} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar por cliente ou processo…"
            className="min-w-0 w-full border-0 bg-transparent text-[11.5px] text-slate-900 outline-none placeholder:text-slate-400"
          />
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className={EMPTY_STATE}>Nenhum processo encontrado com esses filtros.</div>
      ) : (
        filtered.map((process) => {
          const isOpen = openIds.has(process.contract_id)
          const canceled = process.contract_status === 'Cancelado'
          const payments = sortPaymentsDesc(process.payments)

          return (
            <article
              key={process.contract_id}
              className={cn(
                'mb-2.5 overflow-hidden rounded-[14px] border border-slate-200/80 bg-white transition',
                isOpen
                  ? 'border-blue-200 shadow-[0_10px_24px_rgba(37,99,235,0.06)]'
                  : 'hover:border-blue-100 hover:shadow-[0_10px_24px_rgba(37,99,235,0.05)]',
                canceled && 'opacity-80',
              )}
            >
              <button
                type="button"
                onClick={() => toggleProcess(process.contract_id)}
                aria-expanded={isOpen}
                className="grid w-full grid-cols-2 gap-2.5 px-3.5 py-3 sm:gap-3 sm:px-4 sm:py-3.5 text-left md:grid-cols-[1.5fr_repeat(5,1fr)_auto] md:items-center"
              >
                <div className="col-span-2 flex min-w-0 items-center gap-2.5 md:col-span-1">
                  <span
                    className={cn(
                      'grid h-[34px] w-[34px] flex-none place-items-center rounded-[10px] text-[10px] font-extrabold',
                      avatarClass(process.contract_status),
                    )}
                  >
                    {initials(process.client_name)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-extrabold text-slate-900">
                      Processo #{process.contract_id}
                    </p>
                    <p className="truncate text-[9.5px] font-semibold text-slate-400">{process.client_name}</p>
                  </div>
                </div>

                <Metric label="Contrato" value={formatCurrency(process.base_comissao)} />
                <Metric label="Comissão" value={formatPercent(process.commissionPercent, true, 2)} />
                <Metric
                  label="Comissão total"
                  value={formatCurrency(canceled ? 0 : process.total_commission)}
                  muted={canceled}
                />
                <Metric
                  label="Pago"
                  value={formatCurrency(canceled ? 0 : process.total_paid)}
                  tone="emerald"
                />
                <Metric
                  label="A receber"
                  value={formatCurrency(canceled ? 0 : process.remaining_balance)}
                  tone="blue"
                />

                <div className="col-span-2 flex items-center justify-between gap-2 md:col-span-1 md:justify-end">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9px] font-extrabold',
                      chipClass(process.contract_status),
                    )}
                  >
                    <span className="h-1 w-1 rounded-full bg-current" />
                    {process.contract_status}
                  </span>
                  <ChevronDown
                    size={14}
                    className={cn('flex-none text-slate-400 transition-transform', isOpen && 'rotate-180')}
                  />
                </div>
              </button>

              <div className="h-[3px] bg-slate-100">
                <div
                  className={cn(
                    'h-full',
                    canceled ? 'bg-slate-200' : 'bg-gradient-to-r from-emerald-600 to-emerald-400',
                  )}
                  style={{ width: `${canceled ? 0 : progressOf(process)}%` }}
                />
              </div>

              {isOpen && (
                <div className="border-t border-slate-100 bg-slate-50 px-3.5 py-3 sm:px-4">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[9px] font-extrabold uppercase tracking-[0.08em] text-slate-500">
                      Histórico de pagamentos
                    </p>
                    <div className="flex items-center gap-2.5">
                      <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-slate-400">
                        {formatCurrency(process.total_paid)} de {formatCurrency(process.total_commission)}
                      </span>
                      <ReceiptButton process={process} />
                    </div>
                  </div>
                  {payments.length === 0 ? (
                    <p className="py-2 text-[10.5px] font-semibold text-slate-400">
                      Nenhum pagamento registrado até o momento.
                    </p>
                  ) : (
                    payments.map((payment) => (
                      <div
                        key={payment.id}
                        className="flex items-center gap-2.5 border-t border-dashed border-slate-200 py-2 text-[11px] first:border-t-0"
                      >
                        <span className="w-[64px] flex-none text-[10px] font-bold text-slate-400 sm:w-[74px]">
                          {fullDate(payment.created_at)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-slate-600">
                          {payment.description || 'Pagamento de comissão'}
                        </span>
                        <span className="font-extrabold tabular-nums text-emerald-700">
                          {formatCurrency(payment.amount_paid)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </article>
          )
        })
      )}

      {filtered.length > 0 && (
        <div className="flex flex-wrap justify-end gap-4 px-1 pt-3 text-[10.5px] font-semibold text-slate-500">
          <span>{filtered.length} processo(s)</span>
          <span>
            Comissão gerada <b className="font-extrabold text-slate-900">{formatCurrency(filteredTotals.total)}</b>
          </span>
          <span>
            Pago <b className="font-extrabold text-slate-900">{formatCurrency(filteredTotals.paid)}</b>
          </span>
          <span>
            A receber <b className="font-extrabold text-slate-900">{formatCurrency(filteredTotals.remaining)}</b>
          </span>
        </div>
      )}
    </div>
  )
}

function FilterChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string
  count: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 sm:min-h-0 sm:px-2.5 text-[10.5px] font-extrabold text-slate-600 transition hover:border-blue-200 hover:text-blue-700',
        active && 'border-[#0f172a] bg-[#0f172a] text-white hover:border-[#0f172a] hover:text-white',
      )}
    >
      {label}
      <span
        className={cn(
          'rounded-full bg-slate-100 px-1.5 py-px text-[8.5px] font-extrabold text-slate-500',
          active && 'bg-white/15 text-slate-200',
        )}
      >
        {count}
      </span>
    </button>
  )
}

function Metric({
  label,
  value,
  tone,
  muted,
}: {
  label: string
  value: string
  tone?: 'emerald' | 'blue'
  muted?: boolean
}) {
  return (
    <div>
      <p className="text-[8px] font-extrabold uppercase tracking-[0.1em] text-slate-400">{label}</p>
      <p
        className={cn(
          'mt-0.5 break-words text-[11.5px] font-extrabold tabular-nums text-slate-900',
          tone === 'emerald' && 'text-emerald-700',
          tone === 'blue' && 'text-blue-700',
          muted && 'text-slate-400',
        )}
      >
        {value}
      </p>
    </div>
  )
}
