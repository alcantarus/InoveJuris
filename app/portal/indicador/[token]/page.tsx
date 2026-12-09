'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import { AlertTriangle, Loader2, Scale } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { setAccessToken } from '@/lib/session-token'
import { getAppEnv } from '@/lib/env'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { PortalTopBar } from '@/components/portal/PortalTopBar'
import { PartnerHero } from '@/components/portal/PartnerHero'
import { PortalTabs } from '@/components/portal/PortalTabs'
import { OverviewPanel } from '@/components/portal/OverviewPanel'
import { ProcessesPanel } from '@/components/portal/ProcessesPanel'
import { PaymentsPanel } from '@/components/portal/PaymentsPanel'
import { ReceivablesPanel } from '@/components/portal/ReceivablesPanel'
import type { PortalPayment, PortalProcess, PortalTab, PortalTotals } from '@/components/portal/types'

export default function PortalIndicadorPage() {
  usePrivacyVersion()
  const { token } = useParams()
  const [processes, setProcesses] = useState<PortalProcess[]>([])
  const [indicatorName, setIndicatorName] = useState('Indicador')
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [warningMsg, setWarningMsg] = useState<string | null>(null)
  const [tab, setTab] = useState<PortalTab>('overview')

  useEffect(() => {
    setAccessToken(token as string)

    async function fetchPortalData() {
      if (!token) return
      setWarningMsg(null)

      // 1. Get indicator_id from token
      const { data: tokenData, error: tokenError } = await supabase
        .from('indicator_tokens')
        .select('indicator_id, type, expires_at, is_active, environment, indicators(name)')
        .eq('token', token)
        .single()

      if (tokenError || !tokenData) {
        setErrorMsg('Token inválido ou não encontrado.')
        setLoading(false)
        return
      }

      // Ajusta o ambiente apenas nesta página (sem cookie e sem reload): o
      // cookie app_env é compartilhado com o painel autenticado e
      // sobrescrevê-lo dessincronizava a sessão do usuário.
      const currentEnv = getAppEnv()
      if (tokenData.environment && tokenData.environment !== currentEnv) {
        document.documentElement.dataset.env = tokenData.environment
      }

      if (!tokenData.is_active) {
        setErrorMsg('Este link de acesso foi revogado pelo administrador.')
        setLoading(false)
        return
      }

      if (tokenData.type === 'temporary' && tokenData.expires_at) {
        const now = new Date()
        const expiresAt = new Date(tokenData.expires_at)
        if (now > expiresAt) {
          setErrorMsg('Este link de acesso expirou. Por favor, solicite um novo link ao administrador.')
          setLoading(false)
          return
        }
      }

      setIndicatorName((tokenData.indicators as any)?.name || 'Indicador')

      // Registra o último acesso sem dar escrita ao visitante: a RPC roda
      // como SECURITY DEFINER e só toca a coluna last_accessed_at.
      const { error: touchError } = await supabase.rpc('app_touch_indicator_token', { p_token: token })
      if (touchError) {
        // Não bloqueia o portal, mas deixa o erro visível no console para
        // diferenciar "não registrou" de "registrou e a tela não atualizou".
        console.error('Erro ao registrar último acesso do link:', touchError)
      }

      // 2. Get commission status
      const { data: statusData, error: statusError } = await supabase
        .from('vw_portal_commission_details')
        .select('*')
        .eq('indicator_id', tokenData.indicator_id)

      // 3. Get detailed payment history
      const { data: paymentsData, error: paymentsError } = await supabase
        .from('commission_payments')
        .select('*')
        .eq('indicator_id', tokenData.indicator_id)

      // 4. Get contract statuses
      const { data: contractsData, error: contractsError } = await supabase
        .from('contracts')
        .select('id, status')
        .eq('indicator_id', tokenData.indicator_id)

      // Histórico e status complementam os KPIs. Se falharem, avisar em vez de
      // mostrar valores como se nada tivesse acontecido.
      const warnings: string[] = []
      if (paymentsError) warnings.push('histórico de pagamentos')
      if (contractsError) warnings.push('status dos contratos')
      if (warnings.length > 0) {
        console.error('Erro ao carregar dados complementares do portal:', { paymentsError, contractsError })
        setWarningMsg(
          `Não foi possível carregar o ${warnings.join(' e o ')}. Alguns detalhes podem estar desatualizados.`,
        )
      }

      if (statusError) {
        console.error('Erro detalhado do Supabase:', statusError)
        setErrorMsg('Erro ao buscar comissões: ' + statusError.message)
        setLoading(false)
        return
      }

      const normalized: PortalProcess[] = (statusData || []).map((item: any) => {
        const contract = contractsData?.find((row: any) => row.id === item.contract_id)
        const payments: PortalPayment[] = (paymentsData || [])
          .filter((payment: any) => payment.contract_id === item.contract_id)
          .map((payment: any) => ({
            id: payment.id ?? `${item.contract_id}-${payment.created_at}`,
            created_at: payment.created_at,
            amount_paid: Number(payment.amount_paid || 0),
            description: payment.description || null,
          }))

        return {
          contract_id: Number(item.contract_id),
          client_name: item.client_name || 'Cliente',
          base_comissao: Number(item.base_comissao || 0),
          commissionPercent: Number(item.commissionPercent || 0),
          total_commission: Number(item.total_commission || 0),
          total_paid: Number(item.total_paid || 0),
          remaining_balance: Number(item.remaining_balance || 0),
          contract_status: contract?.status || 'Aberto',
          payment_status: item.payment_status || 'Pendente',
          payments,
        }
      })

      setProcesses(normalized)
      setLoading(false)
    }

    fetchPortalData()
    return () => setAccessToken(null)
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
      <main className="flex min-h-screen items-center justify-center bg-[#f4f6fa] px-4 py-10">
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border border-[#e3e8f2] bg-white px-8 py-10 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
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
      <main className="flex min-h-screen items-center justify-center bg-[#f4f6fa] px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-[#e3e8f2] bg-white p-6 text-center shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-8">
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
    <div className="min-h-screen bg-[#f4f6fa] text-slate-900">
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

      <main className="mx-auto w-full max-w-[1180px] px-4 pb-8 pt-6 sm:px-6">
        {warningMsg && (
          <div className="mb-4 flex gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 shrink-0" size={16} />
            {warningMsg}
          </div>
        )}

        {tab === 'overview' && <OverviewPanel processes={processes} totals={totals} onNavigate={setTab} />}
        {tab === 'processes' && <ProcessesPanel processes={processes} />}
        {tab === 'payments' && <PaymentsPanel processes={processes} />}
        {tab === 'receivables' && <ReceivablesPanel processes={processes} />}
      </main>

      <footer className="mt-8 border-t border-[#d4af37]/15 bg-[#0a1120] py-6 text-slate-400">
        <div className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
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
