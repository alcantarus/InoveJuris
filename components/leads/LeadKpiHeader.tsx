import React from 'react'
import { Users, Clock, Target } from 'lucide-react'
import { cn, formatPercent } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'

interface KpiProps {
  leads: any[]
}

export function LeadKpiHeader({ leads }: KpiProps) {
  usePrivacyVersion()
  // Simple calculation for MVP
  const activeLeads = leads.filter(l => l.status === 'Em Atendimento' || l.status === 'Stand-by').length
  const atendidio = leads.filter(l => l.status === 'Atendido').length
  const total = leads.length
  const conversionRate = total > 0 ? Math.round((atendidio / total) * 100) : 0
  
  return (
    <div className="mb-4 grid grid-cols-2 gap-2.5 sm:mb-6 sm:grid-cols-3 sm:gap-4">
      <KpiCard title="Leads Ativos" value={activeLeads} icon={Users} color="text-blue-600" />
      <KpiCard title="Taxa de Conversão" value={formatPercent(conversionRate, true, 0)} icon={Target} color="text-emerald-600" />
      <KpiCard title="Tempo Médio Resposta" value="2h" icon={Clock} color="text-amber-600" className="col-span-2 sm:col-span-1" />
    </div>
  )
}

function KpiCard({ title, value, icon: Icon, color, className }: { title: string, value: string | number, icon: any, color: string, className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:gap-4 sm:p-5", className)}>
      <div className={cn("shrink-0 rounded-xl bg-slate-100 p-2.5 sm:p-3", color)}>
        <Icon size={24} />
      </div>
      <div>
        <div className="text-[11px] font-medium leading-tight text-slate-500 sm:text-sm">{title}</div>
        <div className="text-xl font-bold text-slate-900 sm:text-2xl">{value}</div>
      </div>
    </div>
  )
}
