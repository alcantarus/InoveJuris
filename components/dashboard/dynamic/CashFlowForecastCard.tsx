'use client'

import React, { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { TrendingUp, Loader2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { Modal } from '@/components/Modal'
import { getAppEnv } from '@/lib/env'
import { getSessionOrganizationId } from '@/lib/session-token'
import { selectViewScoped } from '@/lib/rpc-scope'

export function CashFlowForecastCard() {
  usePrivacyVersion()
  const [forecast, setForecast] = useState(0)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [details, setDetails] = useState<any[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    async function fetchForecast() {
      const { data, error } = await selectViewScoped((withOrg) => {
        let q = supabase.from('vw_cash_flow_forecast').select('expected_amount').eq('environment', getAppEnv())
        if (withOrg) q = q.eq('organization_id', getSessionOrganizationId())
        return q
      }, getSessionOrganizationId())

      if (error) {
        console.warn('Erro ao buscar previsão de fluxo de caixa (vw_cash_flow_forecast):', {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        })
        setLoadError(error.message || 'Erro ao buscar previsão de fluxo de caixa.')
        return
      }
      setLoadError(null)

      const totalForecast = (data || []).reduce((acc: number, curr: any) => acc + (Number(curr.expected_amount) || 0), 0)
      setForecast(totalForecast)
    }
    fetchForecast()
  }, [])

  const fetchDetails = async () => {
    setLoading(true)
    const { data, error } = await selectViewScoped((withOrg) => {
      let q = supabase.from('vw_cash_flow_forecast')
        .select('installment_id, contract_id, due_date, amount, paid_amount, status, expected_amount')
        .eq('environment', getAppEnv())
      if (withOrg) q = q.eq('organization_id', getSessionOrganizationId())
      return q.limit(10)
    }, getSessionOrganizationId())

    if (error) {
      console.warn('Erro ao buscar detalhes da previsão de fluxo de caixa (vw_cash_flow_forecast):', {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code,
      })
      setDetails([])
    } else {
      setDetails(data || [])
    }
    setLoading(false)
  }

  return (
    <>
      <div 
        className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm cursor-pointer hover:shadow-md transition-all sm:p-6"
        onClick={() => { setIsModalOpen(true); fetchDetails(); }}
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-green-50 text-green-600 rounded-xl">
            <TrendingUp size={24} />
          </div>
          <h3 className="text-lg font-bold text-slate-900">Previsão de Fluxo (30 dias)</h3>
        </div>
        <div className="break-words text-[20px] font-bold text-slate-900 sm:text-3xl">{loadError ? '—' : formatCurrency(forecast)}</div>
        {loadError && <p className="text-sm text-red-600">Não foi possível carregar: {loadError}</p>}
        <p className="text-sm text-slate-500">Receita esperada com probabilidade ajustada</p>
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Previsão de Fluxo - Detalhes"
      >
        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-green-600" size={32} /></div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">Detalhamento da previsão de fluxo de caixa:</p>
            <div className="max-h-[300px] overflow-y-auto space-y-2">
              {details.map((item, index) => (
                <div key={index} className="flex justify-between items-center gap-3 p-3 bg-slate-50 rounded-lg text-sm">
                  <span className="min-w-0 break-words font-medium text-slate-900">
                    {item.description || (item.due_date ? `Vencimento: ${new Date(item.due_date).toLocaleDateString('pt-BR')}` : 'Receita Prevista')}
                  </span>
                  <span className="shrink-0 whitespace-nowrap font-bold text-green-600">{formatCurrency(Number(item.expected_amount) || 0)}</span>
                </div>
              ))}
              {details.length === 0 && (
                <div className="text-sm text-slate-500 text-center py-4">Nenhum dado disponível.</div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
