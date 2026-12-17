import React, { useState, useEffect } from 'react';
import { cn, formatCurrency } from '@/lib/utils';
import { usePrivacyVersion } from '@/lib/usePrivacyVersion';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import { Modal } from '@/components/Modal';
import { supabase } from '@/lib/supabase';
import { getAppEnv } from '@/lib/env';
import { awaitSessionReady, getSessionOrganizationId } from '@/lib/session-token';
import { forecastInstallmentBalances } from '@/lib/cashflow-home';
import { installmentPathLabel } from '@/lib/contratos-synapse';
import { BTN_ICON, BTN_PRIMARY } from '@/lib/button-styles';

export const LiquidityGapCard = ({ gap, isVisible, toggleVisibility }: { gap: number, isVisible: boolean, toggleVisibility: () => void }) => {
  usePrivacyVersion();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<any[]>([]);
  const isNegative = gap < 0;

  const fetchDetails = async () => {
    setLoading(true);
    try {
      const today = new Date();
      const nextWeek = new Date();
      nextWeek.setDate(today.getDate() + 7);
      
      await awaitSessionReady();
      const organizationId = getSessionOrganizationId();
      let q = supabase
        .from('installments')
        .select('*, contracts(clients(name))')
        .eq('environment', getAppEnv())
        .in('status', ['Aberto', 'Aberta', 'Parcial', 'Prorrogada', 'Prorrogado', 'Atrasada', 'Atrasado', 'Estornado', 'Estornada'])
        .gte('dueDate', today.toISOString().split('T')[0])
        .lte('dueDate', nextWeek.toISOString().split('T')[0]);
      if (organizationId) q = q.eq('organization_id', organizationId);
      const { data, error } = await q;

      if (error) throw error;
      // Só a folha ativa da árvore residual entra na projeção.
      const balances = forecastInstallmentBalances(data || []);
      setDetails((data || [])
        .map((inst: any) => ({ ...inst, saldoFolha: balances.get(Number(inst.id)) || 0 }))
        .filter((inst: any) => inst.saldoFolha > 0.005));
    } catch (err) {
      console.error('Erro ao buscar detalhes:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isModalOpen) {
      fetchDetails();
    }
  }, [isModalOpen]);
  
  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className={cn(
          "bg-white p-3.5 rounded-3xl border shadow-sm transition-all sm:p-6",
          isNegative ? "border-rose-200" : "border-emerald-200"
        )}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <AlertCircle className={isNegative ? "text-rose-500" : "text-emerald-500"} size={20} />
            Gap de Liquidez (7 dias)
          </h3>
          <button 
            onClick={toggleVisibility}
            className={BTN_ICON}
            title={isVisible ? "Ocultar valor" : "Mostrar valor"}
          >
            {isVisible ? <Eye size={18} /> : <EyeOff size={18} />}
          </button>
        </div>
        <p className={cn("text-[20px] font-bold sm:text-2xl text-slate-900 mb-2 break-words", !isVisible && "font-mono")}>
          {isVisible ? formatCurrency(gap) : '••••••'}
        </p>
        <p className={cn("text-sm font-medium", isNegative ? "text-rose-600" : "text-emerald-600")}>
          {isNegative ? "Atenção: Déficit projetado" : "Fluxo positivo projetado"}
        </p>
        <button 
          onClick={() => setIsModalOpen(true)}
          className={`${BTN_PRIMARY} mt-4 w-full`}
        >
          {isNegative ? "Agendar Cobranças" : "Ver Projeção"}
        </button>
      </motion.div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Projeção de Liquidez (7 dias)"
      >
        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="animate-spin text-blue-600" size={32} />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 bg-slate-50 rounded-xl">
              <p className="text-sm font-semibold text-slate-900">Saldo Projetado:</p>
              <p className={cn("break-words text-[20px] font-bold sm:text-2xl", isNegative ? "text-rose-600" : "text-emerald-600")}>
                {formatCurrency(gap)}
              </p>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold text-slate-900">Detalhamento (Próximos 7 dias):</p>
              {details.length > 0 ? (
                <div className="max-h-[300px] overflow-y-auto space-y-2">
                  {details.map((inst: any) => (
                    <div key={inst.id} className="flex justify-between items-center gap-3 p-3 bg-white border border-slate-100 rounded-lg text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">{inst.contracts?.clients?.name || 'Cliente'}</p>
                        <p className="text-xs text-slate-500">Parcela {installmentPathLabel(inst)} · Vencimento: {new Date(inst.dueDate).toLocaleDateString('pt-BR')}</p>
                      </div>
                      <p className="shrink-0 whitespace-nowrap font-bold text-slate-900">{formatCurrency(Number(inst.saldoFolha || 0))}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500 italic">Nenhuma parcela prevista para os próximos 7 dias.</p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};
