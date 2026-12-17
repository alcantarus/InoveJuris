'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import { AlertTriangle, Loader2, Scale } from 'lucide-react'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { PortalTopBar } from '@/components/portal/PortalTopBar'
import { PartnerHero } from '@/components/portal/PartnerHero'
import { PortalTabs } from '@/components/portal/PortalTabs'
import { OverviewPanel } from '@/components/portal/OverviewPanel'
import { ProcessesPanel } from '@/components/portal/ProcessesPanel'
import { PaymentsPanel } from '@/components/portal/PaymentsPanel'
import { ReceivablesPanel } from '@/components/portal/ReceivablesPanel'
import type { PortalProcess, PortalTab, PortalTotals } from '@/components/portal/types'

export default function PortalIndicadorPage() {
  usePrivacyVersion()
  const { token } = useParams()
  const [processes, setProcesses] = useState<PortalProcess[]>([])
  const [indicatorName, setIndicatorName] = useState('Indicador')
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [tab, setTab] = useState<PortalTab>('overview')

  useEffect(() => {
    async function fetchPortalData() {
      if (!token) return
      try {
        const response = await fetch('/api/public/indicator-portal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ token }),
        })
        const result = await response.json().catch(() => null)
        if (!response.ok || result?.success !== true || !Array.isArray(result.processes)) {
          setErrorMsg(result?.error || 'Token inválido ou não foi possível carregar o portal.')
          return
        }
        if (result.environment) document.documentElement.dataset.env = result.environment
        setIndicatorName(result.indicator_name || 'Indicador')
        setProcesses(result.processes as PortalProcess[])
      } catch {
        setErrorMsg('Não foi possível carregar o portal. Tente novamente.')
      } finally {
        setLoading(false)
      }
    }

    fetchPortalData()
  }, [token])

  const totals = useMemo<PortalTotals>(() => {
    const active = processes.filter((process) => process.contract_status !== 'Cancelado')
    return {
      processes: processes.length,
      totalCommission: active.reduce((acc, process) => acc + process.total_commission, 0),
      totalPaid: active.reduce((acc, process) => acc + process.total_paid, 0),
      totalRemaining: active.reduce((acc, process) => acc + process.remaining_balance, 0),
      paymentCount: processes.reduce((acc, process) => acc + process.payments.length, 0),
      receivableProcesses: active.filter((process) => process.remaining_balance > 0).length,
    }
  }, [processes])

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f4f6fa] px-4 py-10">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-[#e3e8f2] bg-white px-5 py-8 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
            <Loader2 className="animate-spin" size={24} />
          </div>
          <p className="text-sm font-medium text-slate-500">Carregando portal...</p>
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">InoveJuris · SYNAPSE</span>
        </div>
      </main>
    )
  }

  if (errorMsg) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f4f6fa] px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-[#e3e8f2] bg-white p-5 text-center shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-8">
          <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_10px_24px_-8px_rgba(37,99,235,.55)]">
            <AlertTriangle size={26} />
          </div>
          <h1 className="text-lg font-extrabold tracking-tight text-slate-900">Acesso indisponível</h1>
          <p className="mt-2 text-sm text-slate-500">{errorMsg}</p>
          <p className="mt-6 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">InoveJuris · SYNAPSE</p>
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#f4f6fa] text-slate-900">
      <PortalTopBar />

      <PartnerHero name={indicatorName} totals={totals} />

      <PortalTabs
        tab={tab}
        onChange={setTab}
        counts={{
          processes: totals.processes,
          payments: totals.paymentCount,
          receivables: totals.receivableProcesses,
        }}
      />

      <main className="mx-auto w-full max-w-[1180px] px-3.5 pb-6 pt-4 sm:px-6 sm:pb-8 sm:pt-6">
        {tab === 'overview' && <OverviewPanel processes={processes} totals={totals} onNavigate={setTab} />}
        {tab === 'processes' && <ProcessesPanel processes={processes} />}
        {tab === 'payments' && <PaymentsPanel processes={processes} />}
        {tab === 'receivables' && <ReceivablesPanel processes={processes} />}
      </main>

      <footer className="mt-6 border-t border-[#d4af37]/15 bg-[#0a1120] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 text-slate-400 sm:mt-8 sm:pt-6">
        <div className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center justify-between gap-3 px-3.5 sm:gap-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
              <Scale size={14} />
            </div>
            <div className="leading-tight">
              <span className="block text-xs font-extrabold text-white">InoveJuris</span>
              <span className="block text-[7px] font-extrabold uppercase tracking-[0.2em] text-cyan-500">
                SYNAPSE
              </span>
            </div>
          </div>
          <p className="font-serif text-[13px] italic text-[#cbbd8f]">Sua confiança é a causa que nos move.</p>
          <span className="rounded-full border border-white/10 px-2.5 py-1 text-[8.5px] font-extrabold uppercase tracking-[0.12em]">
            Portal do indicador · ambiente seguro
          </span>
        </div>
      </footer>
    </div>
  )
}
