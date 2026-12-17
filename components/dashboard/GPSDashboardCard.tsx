'use client'

import React, { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Calendar } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { getTodayBRString } from '@/lib/utils'

export function GPSDashboardCard() {
  const [counts, setCounts] = useState({ hoje: 0, d1_3: 0, d4_7: 0, d8_15: 0, d16_30: 0, d30plus: 0 })
  const router = useRouter()

  useEffect(() => {
    async function fetchCounts() {
      const { data: contracts, error } = await supabase
        .from('contracts')
        .select('gps_forecast_date, status')
        .eq('gpsPaid', false)
        .not('gps_forecast_date', 'is', null)
      
      if (error) {
        console.error('Erro ao buscar GPS:', error)
        return
      }

      const todayString = getTodayBRString()
      const today = new Date(todayString + 'T00:00:00-03:00')
      
      const counts = { hoje: 0, d1_3: 0, d4_7: 0, d8_15: 0, d16_30: 0, d30plus: 0 }
      
      const inactiveStatuses = ['cancelado', 'cancelada', 'quitado', 'arquivado']
      const filteredContracts = contracts?.filter((c: { gps_forecast_date: string, status: string }) => 
        !inactiveStatuses.includes(String(c.status || '').toLowerCase().trim())
      )
      
      filteredContracts?.forEach((c: { gps_forecast_date: string, status: string }) => {
        const forecast = new Date(c.gps_forecast_date + 'T00:00:00-03:00')
        
        const diffDays = Math.ceil((forecast.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
        
        if (diffDays === 0) counts.hoje++
        else if (diffDays > 0 && diffDays <= 3) counts.d1_3++
        else if (diffDays > 3 && diffDays <= 7) counts.d4_7++
        else if (diffDays > 7 && diffDays <= 15) counts.d8_15++
        else if (diffDays > 15 && diffDays <= 30) counts.d16_30++
        else if (diffDays > 30) counts.d30plus++
      })
      
      setCounts(counts)
    }
    fetchCounts()
  }, [])

  const handleRedirect = () => {
    router.push('/relatorios?tab=gps')
  }

  return (
    <div className="bg-white min-w-0 p-3.5 rounded-2xl border border-slate-200 shadow-sm cursor-pointer hover:shadow-md transition-all sm:p-6" onClick={handleRedirect}>
      <div className="flex items-center gap-2.5 mb-4 sm:gap-3 sm:mb-6">
        <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
          <Calendar size={24} />
        </div>
        <h3 className="min-w-0 break-words text-base font-bold leading-tight text-slate-900 sm:text-lg">Previsão de Vencimento GPS</h3>
      </div>
      
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3 text-center min-[480px]:grid-cols-6 min-[480px]:gap-2 xl:grid-cols-3 2xl:grid-cols-6">
        <div className="flex flex-col items-center gap-1">
          <span className="text-lg font-bold leading-none sm:text-xl text-rose-600">{counts.hoje}</span>
          <span className="text-[9px] uppercase font-bold text-slate-500">Hoje</span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-lg font-bold leading-none sm:text-xl text-orange-500">{counts.d1_3}</span>
          <span className="text-[9px] uppercase font-bold text-slate-500">1-3 dias</span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-lg font-bold leading-none sm:text-xl text-amber-500">{counts.d4_7}</span>
          <span className="text-[9px] uppercase font-bold text-slate-500">4-7 dias</span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-lg font-bold leading-none sm:text-xl text-yellow-500">{counts.d8_15}</span>
          <span className="text-[9px] uppercase font-bold text-slate-500">8-15 dias</span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-lg font-bold leading-none sm:text-xl text-blue-500">{counts.d16_30}</span>
          <span className="text-[9px] uppercase font-bold text-slate-500">16-30 dias</span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-lg font-bold leading-none sm:text-xl text-blue-600">{counts.d30plus}</span>
          <span className="text-[9px] uppercase font-bold text-slate-500">30+ dias</span>
        </div>
      </div>
    </div>
  )
}
