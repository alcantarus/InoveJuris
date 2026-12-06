'use client'
import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { setAccessToken } from '@/lib/session-token'
import { getAppEnv } from '@/lib/env'
import { Header } from '@/components/portal/Header'
import { KPICard } from '@/components/portal/KPICard'
import { CommissionTable } from '@/components/portal/CommissionTable'
import { CommissionChart } from '@/components/portal/CommissionChart'
import { DollarSign, TrendingUp, Loader2, AlertTriangle, Scale } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { GlobalPrivacyToggle } from '@/components/GlobalPrivacyToggle'

export default function PortalIndicadorPage() {
  usePrivacyVersion()
  const { token } = useParams()
  const [data, setData] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [warningMsg, setWarningMsg] = useState<string | null>(null)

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

      // O link pertence a um ambiente específico. Sem trocar o cookie, o
      // portal abriria em produção e as consultas seriam filtradas pelo
      // ambiente errado (barra verde e valores zerados em link de teste).
      const currentEnv = getAppEnv()
      if (tokenData.environment && tokenData.environment !== currentEnv) {
        document.cookie = `app_env=${tokenData.environment}; path=/; max-age=31536000`
        window.location.reload()
        return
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
        .eq('indicator_id', tokenData.indicator_id);

      // 3. Get detailed payment history
      const { data: paymentsData, error: paymentsError } = await supabase
        .from('commission_payments')
        .select('*, contracts(id)')
        .eq('indicator_id', tokenData.indicator_id);

      // 4. Get contract statuses
      const { data: contractsData, error: contractsError } = await supabase
        .from('contracts')
        .select('id, status')
        .eq('indicator_id', tokenData.indicator_id);

      // Histórico e status complementam os KPIs. Se falharem, avisar em vez de
      // mostrar valores como se nada tivesse acontecido.
      const warnings: string[] = []
      if (paymentsError) warnings.push('histórico de pagamentos')
      if (contractsError) warnings.push('status dos contratos')
      if (warnings.length > 0) {
        console.error('Erro ao carregar dados complementares do portal:', {
          paymentsError, contractsError
        })
        setWarningMsg(`Não foi possível carregar o ${warnings.join(' e o ')}. Alguns detalhes podem estar desatualizados.`)
      }

      if (statusError) {
        console.error('Erro detalhado do Supabase:', statusError);
        setErrorMsg('Erro ao buscar comissões: ' + statusError.message);
      } else {
        console.log('Dados recebidos da View:', statusData);
        
        const indicatorName = (tokenData.indicators as any)?.name || 'Indicador';
        
        const dataWithPayments = (statusData || []).map((item: any) => {
          const contract = contractsData?.find((c: any) => c.id === item.contract_id);
          return {
            ...item,
            contract_status: contract?.status || 'Aberto',
            payments: (paymentsData || []).filter((p: any) => p.contract_id === item.contract_id)
          }
        });

        if (!statusData || statusData.length === 0) {
          setData([{
            indicator_name: indicatorName,
            total_commission: 0,
            remaining_balance: 0,
            isEmpty: true
          }]);
        } else {
          setData(dataWithPayments.map((item: any) => ({ ...item, indicator_name: item.indicator_name || indicatorName })));
        }
      }
      
      setLoading(false)
    }

    fetchPortalData()
    return () => setAccessToken(null)
  }, [token])

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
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
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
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

  const indicatorName = data.length > 0 ? data[0].indicator_name : 'Indicador';
  const activeData = data.filter(d => !d.isEmpty && d.contract_status !== 'Cancelado');
  const totalCommissions = activeData.reduce((acc, curr) => acc + Number(curr.total_commission || 0), 0);
  const totalPaid = activeData.reduce((acc, curr) => acc + Number(curr.total_paid || 0), 0);
  const totalRemaining = activeData.reduce((acc, curr) => acc + Number(curr.remaining_balance || 0), 0);
  const displayData = data.filter(d => !d.isEmpty);

  return (
    <main className="min-h-screen px-4 py-6 text-slate-900 sm:px-6 md:py-10 lg:px-8">
      <div className="mx-auto w-full max-w-7xl space-y-6 md:space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
              <Scale size={20} />
            </div>
            <div className="leading-tight">
              <span className="block text-base font-extrabold tracking-tight text-slate-900">InoveJuris</span>
              <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-600">SYNAPSE</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-[#e3e8f2] bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500 sm:inline-flex">
              Portal do indicador
            </span>
            <GlobalPrivacyToggle compact />
          </div>
        </header>

        <Header name={indicatorName} />

        {warningMsg && (
          <div className="flex gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 shrink-0" size={16} />
            {warningMsg}
          </div>
        )}
        
        <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-3">
          <KPICard 
            title="Total de Comissões" 
            value={formatCurrency(totalCommissions)} 
            icon={<DollarSign size={20} />}
          />
          <KPICard 
            title="Total Pago" 
            value={formatCurrency(totalPaid)} 
            icon={<DollarSign size={20} />}
            trend="Saldo atualizado"
          />
          <KPICard 
            title="Total a Receber" 
            value={formatCurrency(totalRemaining)} 
            icon={<TrendingUp size={20} />}
            trend="Saldo atualizado"
          />
        </div>

        {displayData.length > 0 ? (
          <>
            <CommissionChart data={displayData} />
            <CommissionTable data={displayData} />
            
            <section className="rounded-2xl border border-[#e3e8f2] bg-white p-5 shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)] sm:p-8">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.55)]">
                  <DollarSign size={16} />
                </span>
                <h3 className="text-base font-bold text-slate-900">Próximos recebimentos</h3>
              </div>
              <p className="mt-4 text-sm text-slate-500">Nenhum recebimento previsto para os próximos 30 dias.</p>
            </section>
          </>
        ) : (
          <section className="rounded-2xl border border-[#e3e8f2] bg-white p-8 text-center shadow-[0_10px_30px_rgba(20,35,70,.06),0_2px_6px_rgba(20,35,70,.04)]">
            <p className="text-sm text-slate-500">Nenhuma comissão registrada até o momento.</p>
          </section>
        )}

        <p className="pb-2 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          InoveJuris · SYNAPSE
        </p>
      </div>
    </main>
  )
}
