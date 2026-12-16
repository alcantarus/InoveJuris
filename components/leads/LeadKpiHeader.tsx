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
    <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
      <KpiCard title="Leads Ativos" value={activeLeads} icon={Users} color="text-blue-600" />
      <KpiCard title="Taxa de Conversão" value={formatPercent(conversionRate, true, 0)} icon={Target} color="text-emerald-600" />
      <KpiCard title="Tempo Médio Resposta" value="2h" icon={Clock} color="text-amber-600" />
    </div>
  )
}

function KpiCard({ title, value, icon: Icon, color }: { title: string, value: string | number, icon: any, color: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 shadow-sm flex items-center gap-4">
      <div className={cn("p-3 rounded-xl bg-slate-100", color)}>
        <Icon size={24} />
      </div>
      <div>
        <div className="text-sm text-slate-500 font-medium">{title}</div>
        <div className="text-2xl font-bold text-slate-900">{value}</div>
      </div>
    </div>
  )
}
