'use client'

import React from 'react'
import { AlertTriangle, TrendingUp, Users, Calendar } from 'lucide-react'
import { formatCurrency, formatDate, formatPercent } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'

export default function DashboardReceivablesCards({ 
  receivablesMetrics, 
  receivablesForecast, 
  topDefaulters 
}: { 
  receivablesMetrics: any[], 
  receivablesForecast: any[], 
  topDefaulters: any[] 
}) {
  usePrivacyVersion()
  // 1. Termômetro de Inadimplência
  const metrics = receivablesMetrics[0] || {}
  const totalPendingAmount = Number(metrics.total_pending || 0)
  const totalOverdueAmount = Number(metrics.total_overdue || 0)
  const delinquencyPercent = totalPendingAmount > 0 ? (totalOverdueAmount / totalPendingAmount) * 100 : 0

  // 2. Previsão de Entrada (Próximos 15 dias)
  const forecastData = receivablesForecast.map((f: any) => ({ 
    date: formatDate(f.due_date), 
    amount: Number(f.expected_amount) 
  }))

  // 3. Top 5 Clientes Inadimplentes
  const topDefaultersList = topDefaulters.slice(0, 5)

  // 4. Vence Hoje
  const totalDueToday = Number(metrics.total_due_today || 0)
  const countDueToday = Number(metrics.count_due_today || 0)

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-6 xl:grid-cols-2">
      {/* 1. Termômetro de Inadimplência */}
      <div className="bg-white min-w-0 p-3.5 rounded-2xl shadow-sm border border-slate-200 sm:p-6">
        <h3 className="text-base font-bold leading-tight text-slate-900 mb-3 sm:text-lg sm:mb-4 flex items-center gap-2">
          <AlertTriangle className="text-rose-500" />
          Termômetro de Inadimplência
        </h3>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words text-[20px] font-bold leading-tight text-slate-900 sm:text-4xl">{formatPercent(delinquencyPercent)}</p>
            <p className="text-xs text-slate-500 sm:text-sm">do total a receber em atraso</p>
          </div>
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-[6px] sm:border-8 border-slate-100 sm:h-24 sm:w-24">
            <div className="absolute inset-0 rounded-full border-[6px] border-rose-500 sm:border-8" style={{ clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%)`, transform: `rotate(${delinquencyPercent * 3.6}deg)` }}></div>
            <span className="text-xs font-bold text-rose-600 sm:text-base">{formatPercent(delinquencyPercent, true, 0)}</span>
          </div>
        </div>
      </div>

      {/* 4. Vence Hoje */}
      <div className="bg-white min-w-0 p-3.5 rounded-2xl shadow-sm border border-slate-200 sm:p-6">
        <h3 className="text-base font-bold leading-tight text-slate-900 mb-3 sm:text-lg sm:mb-4 flex items-center gap-2">
          <Calendar className="text-amber-500" />
          Vence Hoje
        </h3>
        <p className="break-words text-[20px] font-bold leading-tight text-slate-900 sm:text-4xl">{countDueToday} títulos</p>
        <p className="break-words text-base font-bold text-amber-600 sm:text-2xl">{formatCurrency(totalDueToday)}</p>
      </div>

      {/* 2. Previsão de Entrada */}
      <div className="bg-white min-w-0 p-3.5 rounded-2xl shadow-sm border border-slate-200 col-span-2 sm:p-6 xl:col-span-2">
        <h3 className="text-base font-bold leading-tight text-slate-900 mb-3 sm:text-lg sm:mb-4 flex items-center gap-2">
          <TrendingUp className="text-emerald-500" />
          Previsão de Entrada (Próximos 15 dias)
        </h3>
        <div className="h-52 min-h-52 w-full min-w-0 sm:h-64 sm:min-h-64">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 208 }}>
            <BarChart data={forecastData}>
              <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} interval="preserveStartEnd" />
              <YAxis width={52} tick={{ fontSize: 11 }} tickFormatter={(value: any) => `R$ ${Number(value) >= 1000 ? `${(Number(value) / 1000).toFixed(0)}k` : Number(value)}`} />
              <Tooltip formatter={(value: any) => formatCurrency(Number(value) || 0)} />
              <Bar dataKey="amount" fill="#10b981" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 3. Top 5 Clientes Inadimplentes */}
      <div className="bg-white min-w-0 p-3.5 rounded-2xl shadow-sm border border-slate-200 col-span-2 sm:p-6 xl:col-span-2">
        <h3 className="text-base font-bold leading-tight text-slate-900 mb-3 sm:text-lg sm:mb-4 flex items-center gap-2">
          <Users className="text-slate-500" />
          Top 5 Clientes Inadimplentes
        </h3>
        <div className="space-y-2.5 sm:space-y-4">
          {topDefaultersList.map((d: any, idx) => (
            <div key={idx} className="flex justify-between items-center gap-3 p-3 bg-slate-50 rounded-xl sm:p-4">
              <span className="min-w-0 truncate font-medium text-slate-900">{d.client_name}</span>
              <span className="shrink-0 whitespace-nowrap text-sm font-bold text-rose-600 sm:text-base">{formatCurrency(d.total_overdue_amount)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
