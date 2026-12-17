'use client'

import React, { useEffect, useRef, useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts'
import { motion } from 'motion/react'
import { Eye, EyeOff, BarChart3 } from 'lucide-react'
import { cn, formatCurrency, formatCurrencyWith, formatPercent, formatPercentValue } from '@/lib/utils'
import { usePrivacy } from '@/components/providers/PrivacyProvider'
import { useAuth } from '@/lib/auth'
import type { User } from '@/lib/auth'
import { BTN_ICON } from '@/lib/button-styles'

const COLORS = ['#2563eb', '#06b6d4', '#38bdf8', '#93c5fd', '#f59e0b', '#10b981']

// Gráficos abaixo da dobra só são montados quando chegam perto da viewport.
// O placeholder mantém a altura para evitar salto de layout.
const DeferredBlock = ({ children, minHeight = 420 }: { children: React.ReactNode; minHeight?: number }) => {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (visible) return
    const node = ref.current
    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '800px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [visible])

  return (
    <div ref={ref}>
      {visible ? children : (
        <div className="animate-pulse rounded-[18px] bg-slate-100/70" style={{ minHeight }} />
      )}
    </div>
  )
}

interface DashboardChartsProps {
  user: User | null
  mixData: any[]
  revenueChartData: any[]
  cashFlowProjectionData: any[]
  profitabilityByArea: any[]
  areaChartData: any[]
  statusChartData: any[]
  instStatusChartData: any[]
  inssSuccessData: any[]
  leadTime: number
  winRate: number
  inssSuccessRate: number
  inssSuccessCount: number
}

export default function DashboardCharts({
  mixData,
  revenueChartData,
  cashFlowProjectionData,
  profitabilityByArea,
  areaChartData,
  statusChartData,
  instStatusChartData,
  inssSuccessData,
  leadTime,
  winRate,
  inssSuccessRate,
  inssSuccessCount,
}: DashboardChartsProps) {
  const { can } = useAuth()
  const { isVisible, toggleVisibility } = usePrivacy()

  return (
    <>
        <DeferredBlock minHeight={420}>

        {/* Charts Row 1: Revenue & Mix */}
        <div className="grid grid-cols-1 gap-3 sm:gap-6 xl:grid-cols-3">
          {/* Revenue Evolution */}
          {can('contracts.read') && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6 xl:col-span-2"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-6">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">Evolução da Receita (Últimos 6 meses)</h3>
                  <button 
                    onClick={(e) => { e.preventDefault(); toggleVisibility('dashboard_revenue_evolution'); }} 
                    className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                    title={isVisible('dashboard_revenue_evolution') ? "Ocultar valor" : "Mostrar valor"}
                  >
                    {isVisible('dashboard_revenue_evolution') ? <Eye size={16} /> : <EyeOff size={16} />}
                  </button>
                </div>
                <div className="flex items-center gap-4 text-xs font-medium text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-blue-600" />
                    <span>Realizado</span>
                  </div>
                </div>
              </div>
              <div className={cn("h-[200px] min-h-[200px] w-full min-w-0 transition-all duration-300 sm:h-[300px] sm:min-h-[300px]", !isVisible('dashboard_revenue_evolution') && "blur-sm pointer-events-none")}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                  <AreaChart data={revenueChartData}>
                    <defs>
                      <linearGradient id="colorReceita" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.1}/>
                        <stop offset="95%" stopColor="#06b6d4" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f8fafc" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} minTickGap={16} interval="preserveStartEnd" />
                    <YAxis width={52} axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} tickFormatter={(value) => formatCurrencyWith(value, n => `R$ ${n/1000}k`)} />
                    <Tooltip 
                      cursor={{ stroke: '#10b981', strokeWidth: 1 }}
                      contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 25px -5px rgb(0 0 0 / 0.1)' }}
                      formatter={(value: any) => formatCurrency(Number(value), isVisible('dashboard_revenue_evolution'))}
                    />
                    <Area type="monotone" dataKey="receita" name="Receita" stroke="#2563eb" strokeWidth={3} fillOpacity={1} fill="url(#colorReceita)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </motion.div>
          )}

          {/* Mix de Contratos */}
          {can('contracts.read') && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.1 }}
              className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6"
            >
              <h3 className="mb-3 text-base font-bold leading-tight text-slate-900 sm:text-lg sm:mb-6">Composição de Carteira</h3>
              <div className="relative h-[220px] min-h-[220px] w-full min-w-0 sm:h-[300px] sm:min-h-[300px]">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                  <PieChart>
                    <Pie
                      data={mixData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {mixData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip 
                      contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                    />
                    <Legend verticalAlign="bottom" iconType="circle" wrapperStyle={{ fontSize: 12, lineHeight: '18px' }} />
                  </PieChart>
                </ResponsiveContainer>
                {mixData.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-sm">
                    Sem dados
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </div>

        </DeferredBlock>

        <DeferredBlock minHeight={420}>

        {/* Charts Row 2: Cash Flow & Profitability */}
        <div className="grid grid-cols-1 gap-3 sm:gap-6 xl:grid-cols-3">
          {/* Cash Flow Projection */}
          {can('cashflow.read') && (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
              className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-6">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">Previsão de recebimentos (12 meses)</h3>
                  <button 
                    onClick={(e) => { e.preventDefault(); toggleVisibility('dashboard_cashflow_projection'); }} 
                    className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                    title={isVisible('dashboard_cashflow_projection') ? "Ocultar valor" : "Mostrar valor"}
                  >
                    {isVisible('dashboard_cashflow_projection') ? <Eye size={16} /> : <EyeOff size={16} />}
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <div className="flex items-center gap-1">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <span>Parcelas previstas</span>
                  </div>
                </div>
              </div>
              <div className="h-[200px] min-h-[200px] w-full min-w-0 sm:h-[300px] sm:min-h-[300px]">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                  <BarChart data={cashFlowProjectionData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11 }} minTickGap={16} interval="preserveStartEnd" />
                    <YAxis width={52} axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11 }} tickFormatter={(value) => formatCurrencyWith(value, n => `R$ ${n/1000}k`)} />
                    <Tooltip 
                      cursor={{ fill: '#f8fafc' }}
                      contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                      formatter={(value: any) => formatCurrency(value, isVisible('dashboard_cashflow_projection'))}
                    />
                    <Bar dataKey="recorrente" name="Parcelas previstas" stackId="a" fill="#2563eb" radius={[0, 0, 0, 0]} barSize={30} />
                    
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </motion.div>
          )}

          {/* Profitability by Area */}
          {can('contracts.read') && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6 xl:col-span-2"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-[#edf5ff] text-blue-700 rounded-lg">
                    <BarChart3 size={20} />
                  </div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">Rentabilidade por Área</h3>
                    <button 
                      onClick={(e) => { e.preventDefault(); toggleVisibility('dashboard_profitability'); }} 
                      className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
                      title={isVisible('dashboard_profitability') ? "Ocultar valor" : "Mostrar valor"}
                    >
                      {isVisible('dashboard_profitability') ? <Eye size={16} /> : <EyeOff size={16} />}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-500">Volume financeiro total por área de atuação</p>
              </div>
              <div className="h-[200px] min-h-[200px] w-full min-w-0 sm:h-[300px] sm:min-h-[300px]">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                  <BarChart data={profitabilityByArea} layout="vertical" margin={{ left: 0, right: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" hide />
                    <YAxis 
                      dataKey="name" 
                      type="category" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fill: '#64748b', fontSize: 11, fontWeight: 600 }}
                      width={84}
                    />
                    <Tooltip 
                      cursor={{ fill: '#f8fafc' }}
                      contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                      formatter={(value: any) => formatCurrency(value, isVisible('dashboard_profitability'))}
                    />
                    <Bar dataKey="value" name="Rentabilidade" fill="#2563eb" radius={[0, 4, 4, 0]} barSize={24}>
                      {profitabilityByArea.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </motion.div>
          )}
        </div>

        </DeferredBlock>

        <DeferredBlock minHeight={420}>

        {/* Charts Row 3: Distribution */}
        <div className="grid grid-cols-1 gap-3 sm:gap-6 xl:grid-cols-3">
          {/* Law Area Distribution */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6"
          >
            <h3 className="mb-3 text-base font-bold leading-tight text-slate-900 sm:text-lg sm:mb-6">Contratos por Área</h3>
            <div className="h-[200px] min-h-[200px] w-full min-w-0 sm:h-[300px] sm:min-h-[300px]">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                <BarChart data={areaChartData} layout="vertical" margin={{ left: 0, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" hide />
                  <YAxis 
                    dataKey="name" 
                    type="category" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    width={84}
                  />
                  <Tooltip 
                    cursor={{ fill: '#f8fafc' }}
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                  />
                  <Bar dataKey="value" name="Contratos" fill="#2563eb" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </motion.div>

          {/* Process Status Distribution */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6"
          >
            <h3 className="mb-3 text-base font-bold leading-tight text-slate-900 sm:text-lg sm:mb-6">Status dos Processos</h3>
            <div className="h-[200px] min-h-[200px] w-full min-w-0 sm:h-[300px] sm:min-h-[300px]">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                <BarChart data={statusChartData} layout="vertical" margin={{ left: 0, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" hide />
                  <YAxis 
                    dataKey="name" 
                    type="category" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    width={84}
                  />
                  <Tooltip 
                    cursor={{ fill: '#f8fafc' }}
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                  />
                  <Bar dataKey="value" name="Processos" fill="#06b6d4" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </motion.div>

          {/* Installment Status Distribution */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6"
          >
            <h3 className="mb-3 text-base font-bold leading-tight text-slate-900 sm:text-lg sm:mb-6">Status das Parcelas</h3>
            <div className="h-[200px] min-h-[200px] w-full min-w-0 sm:h-[300px] sm:min-h-[300px]">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                <PieChart>
                  <Pie
                    data={instStatusChartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {instStatusChartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip 
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                  />
                  <Legend verticalAlign="bottom" iconType="circle" wrapperStyle={{ fontSize: 12, lineHeight: '18px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </motion.div>
        </div>

        </DeferredBlock>

        <DeferredBlock minHeight={420}>

        {/* Charts Row 4: Efficiency & INSS Success */}
        <div className="grid grid-cols-1 gap-3 sm:gap-6 xl:grid-cols-3">
          {/* Efficiency & Performance */}
          <div className="grid grid-cols-1 gap-3 sm:gap-6 xl:col-span-2">
            <div className="grid grid-cols-2 gap-2.5 sm:gap-6">
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] flex flex-col justify-between sm:p-6"
              >
                <div>
                  <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-1">Tempo médio de encerramento</h3>
                  <p className="text-xs text-slate-400 mb-4">Tempo médio para encerramento</p>
                  <div className="flex items-end gap-2">
                    <span className="text-[22px] font-bold leading-none sm:text-4xl text-slate-900">{leadTime.toFixed(0)}</span>
                    <span className="text-sm font-medium text-slate-500 sm:text-lg">dias</span>
                  </div>
                </div>
                <div className="mt-4 pt-4 border-t sm:mt-6 sm:pt-6 border-slate-100">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-500">Referência interna</span>
                    <span className="text-emerald-600">365 dias</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                    <div 
                      className="h-full bg-blue-500 transition-all duration-1000" 
                      style={{ width: `${Math.min((leadTime / 365) * 100, 100)}%` }} 
                    />
                  </div>
                </div>
              </motion.div>

              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 }}
                className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] flex flex-col justify-between sm:p-6"
              >
                <div>
                  <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-1">Taxa de Sucesso</h3>
                  <p className="text-xs text-slate-400 mb-4">Processos com êxito</p>
                  <div className="flex items-end gap-2">
                    <span className="text-[22px] font-bold leading-none sm:text-4xl text-emerald-600">{formatPercentValue(winRate)}</span>
                    <span className="text-sm font-medium text-emerald-500 sm:text-lg">%</span>
                  </div>
                </div>
                <div className="mt-4 pt-4 border-t sm:mt-6 sm:pt-6 border-slate-100">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-500">Referência</span>
                    <span className="text-slate-400">65%</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                    <div 
                      className="h-full bg-emerald-500 transition-all duration-1000" 
                      style={{ width: `${winRate}%` }} 
                    />
                  </div>
                </div>
              </motion.div>
            </div>
          </div>

          {/* INSS Success Rate */}
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="relative overflow-hidden rounded-[18px] border border-[#e3e8f2] bg-white p-3.5 shadow-[0_10px_30px_rgba(20,35,70,.06)] sm:p-6"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-6">
              <h3 className="text-base font-bold leading-tight text-slate-900 sm:text-lg">Taxa de Êxito INSS</h3>
              <div className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-lg">
                {formatPercent(inssSuccessRate)}
              </div>
            </div>
            <div className="relative h-[180px] min-h-[180px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 320, height: 200 }}>
                <PieChart>
                  <Pie
                    data={inssSuccessData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    <Cell fill="#10b981" />
                    <Cell fill="#f43f5e" />
                  </Pie>
                  <Tooltip 
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                  />
                  <Legend verticalAlign="bottom" iconType="circle" wrapperStyle={{ fontSize: 12, lineHeight: '18px' }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-xl font-bold text-slate-900 sm:text-2xl">{inssSuccessCount}</span>
                <span className="text-[10px] font-bold text-slate-400 uppercase">Deferidos</span>
              </div>
            </div>
          </motion.div>
        </div>

        </DeferredBlock>
    </>
  )
}
