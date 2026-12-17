'use client'

import React, { useRef } from 'react'
import { motion } from 'motion/react'
import { Users, DollarSign, Clock, BarChart3, Eye, EyeOff } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import { AutoResizeText } from '@/components/ui/AutoResizeText'
import { BTN_ICON } from '@/lib/button-styles'
import { useAuth } from '@/lib/auth'

interface DashboardExtraCardsProps {
  data: any;
  isVisible: (key: string) => boolean;
  toggleVisibility: (key: string) => void;
  user: any;
}

import { getAppEnv } from '@/lib/env'
import { forecastInstallmentBalances } from '@/lib/cashflow-home'
// ... (outros imports)

export default function DashboardExtraCards({ data, isVisible, toggleVisibility }: DashboardExtraCardsProps) {
  usePrivacyVersion()
  const { can } = useAuth()
  const newClientsRef = useRef<HTMLDivElement>(null);
  const financeRef = useRef<HTMLDivElement>(null);
  const workloadRef = useRef<HTMLDivElement>(null);
  const cycleTimeRef = useRef<HTMLDivElement>(null);
  
  const currentEnv = getAppEnv();

  // Calculations
  const newClientsCount = data.clients.filter((c: any) => (!c.rolesKnown || !c.roles || c.roles.includes('cliente')) && new Date(c.created_at).getMonth() === new Date().getMonth()).length;
  
  const totalReceived = data.transactions.reduce((acc: number, t: any) => acc + (Number(t.amount) || 0), 0);
  const scopedInstallments = data.installments.filter(
    (t: any) => t.environment === currentEnv)
  const installmentBalances = forecastInstallmentBalances(scopedInstallments)
  const totalReceivable = scopedInstallments
    .reduce((acc: number, t: any) => acc + (installmentBalances.get(Number(t.id)) || 0), 0);

  // Workload by User
  const workload: Record<string, number> = {};
  data.processes.forEach((p: any) => {
    const user = p.created_by || 'Não atribuído';
    workload[user] = (workload[user] || 0) + 1;
  });

  // Cycle Time (simplified)
  const completedProcesses = data.processes.filter((p: any) => p.status === 'Arquivado' && p.created_at && p.last_update);
  const totalCycleTime = completedProcesses.reduce((acc: number, p: any) => {
    return acc + (new Date(p.last_update).getTime() - new Date(p.created_at).getTime());
  }, 0);
  const avgCycleTime = completedProcesses.length > 0 ? (totalCycleTime / completedProcesses.length) / (1000 * 60 * 60 * 24) : 0;

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-6 xl:grid-cols-4">
      {/* Novos Clientes */}
      {can('clients.read') && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-white min-w-0 p-3.5 rounded-2xl border border-slate-200 shadow-sm sm:p-6" ref={newClientsRef}>
          <div className="flex items-start justify-between gap-1 mb-3 sm:mb-4">
            <h3 className="text-[11px] font-bold leading-tight text-slate-500 uppercase tracking-wide sm:text-sm sm:tracking-wider">Novos Clientes (Mês)</h3>
            <div className="flex items-center gap-2">
              <button 
                onClick={() => toggleVisibility('dashboard_new_clients')}
                className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
              >
                {isVisible('dashboard_new_clients') ? <Eye size={18} /> : <EyeOff size={18} />}
              </button>
              <Users className="hidden shrink-0 text-blue-500 min-[420px]:block" size={20} />
            </div>
          </div>
          <div className="text-[22px] font-bold leading-none text-slate-900 sm:text-3xl overflow-hidden whitespace-nowrap">
            <AutoResizeText 
              text={isVisible('dashboard_new_clients') ? newClientsCount.toString() : '••'} 
              className="font-bold text-slate-900"
              containerRef={newClientsRef}
            />
          </div>
        </motion.div>
      )}

      {/* Resumo Financeiro */}
      {can('receivables.read') && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-white min-w-0 p-3.5 rounded-2xl border border-slate-200 shadow-sm sm:p-6" ref={financeRef}>
          <div className="flex items-start justify-between gap-1 mb-3 sm:mb-4">
            <h3 className="text-[11px] font-bold leading-tight text-slate-500 uppercase tracking-wide sm:text-sm sm:tracking-wider">Resumo Financeiro</h3>
            <button 
              onClick={() => toggleVisibility('dashboard_finance')}
              className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
            >
              {isVisible('dashboard_finance') ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
          </div>
          <div className="flex justify-between gap-2 sm:gap-4">
            <div className="min-w-0 flex-1 overflow-hidden whitespace-nowrap">
              <p className="text-xs text-slate-500">Recebido</p>
              <AutoResizeText 
                text={formatCurrency(totalReceived, isVisible('dashboard_finance'))}
                className="text-[15px] font-bold text-emerald-600 sm:text-lg"
                containerRef={financeRef}
              />
            </div>
            <div className="min-w-0 flex-1 overflow-hidden whitespace-nowrap">
              <p className="text-xs text-slate-500">A Receber</p>
              <AutoResizeText 
                text={formatCurrency(totalReceivable, isVisible('dashboard_finance'))}
                className="text-[15px] font-bold text-blue-600 sm:text-lg"
                containerRef={financeRef}
              />
            </div>
          </div>
        </motion.div>
      )}

      {/* Carga de Trabalho */}
      {can('processes.read') && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-white min-w-0 p-3.5 rounded-2xl border border-slate-200 shadow-sm sm:p-6" ref={workloadRef}>
          <div className="flex items-start justify-between gap-1 mb-3 sm:mb-4">
            <h3 className="text-[11px] font-bold leading-tight text-slate-500 uppercase tracking-wide sm:text-sm sm:tracking-wider">Carga de Trabalho</h3>
            <div className="flex items-center gap-2">
              <button 
                onClick={() => toggleVisibility('dashboard_workload')}
                className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
              >
                {isVisible('dashboard_workload') ? <Eye size={18} /> : <EyeOff size={18} />}
              </button>
              <BarChart3 className="hidden shrink-0 text-blue-600 min-[420px]:block" size={20} />
            </div>
          </div>
          <div className="text-sm text-slate-600 overflow-hidden whitespace-nowrap">
            <AutoResizeText 
              text={isVisible('dashboard_workload') ? `${Object.keys(workload).length} usuários ativos` : '•• usuários ativos'}
              className="text-sm text-slate-600"
              containerRef={workloadRef}
            />
          </div>
        </motion.div>
      )}

      {/* Tempo Médio de Ciclo */}
      {can('processes.read') && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-white min-w-0 p-3.5 rounded-2xl border border-slate-200 shadow-sm sm:p-6" ref={cycleTimeRef}>
          <div className="flex items-start justify-between gap-1 mb-3 sm:mb-4">
            <h3 className="text-[11px] font-bold leading-tight text-slate-500 uppercase tracking-wide sm:text-sm sm:tracking-wider">Ciclo Médio (Dias)</h3>
            <div className="flex items-center gap-2">
              <button 
                onClick={() => toggleVisibility('dashboard_cycle_time')}
                className={`${BTN_ICON} grid min-h-[44px] min-w-[44px] place-items-center sm:min-h-0 sm:min-w-0`}
              >
                {isVisible('dashboard_cycle_time') ? <Eye size={18} /> : <EyeOff size={18} />}
              </button>
              <Clock className="hidden shrink-0 text-amber-500 min-[420px]:block" size={20} />
            </div>
          </div>
          <div className="text-[22px] font-bold leading-none text-slate-900 sm:text-3xl overflow-hidden whitespace-nowrap">
            <AutoResizeText 
              text={isVisible('dashboard_cycle_time') ? avgCycleTime.toFixed(0) : '••'}
              className="font-bold text-slate-900"
              containerRef={cycleTimeRef}
            />
          </div>
        </motion.div>
      )}
    </div>
  )
}
