import React from 'react';
import { cn, formatCurrency } from '@/lib/utils';
import { usePrivacyVersion } from '@/lib/usePrivacyVersion';
import { AlertOctagon, ChevronRight } from 'lucide-react';
import { motion } from 'motion/react';
import { BTN_PRIMARY } from '@/lib/button-styles';

export const DefaultRiskCard = ({ riskAmount, count, onAction }: { riskAmount: number, count: number, onAction: () => void }) => {
  usePrivacyVersion();
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white p-3.5 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition-all sm:p-6"
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="flex min-w-0 items-center gap-2 text-lg font-bold text-slate-900">
          <AlertOctagon className="text-rose-500" size={20} />
          Risco de Inadimplência
        </h3>
        <span className="text-[20px] font-black sm:text-2xl text-rose-600">{count}</span>
      </div>
      <p className="mb-4 break-words text-sm text-slate-500">Total em risco: {formatCurrency(riskAmount)}</p>
      <button 
        onClick={onAction}
        className={`${BTN_PRIMARY} w-full`}
      >
        <span>Iniciar Renegociação</span>
        <ChevronRight size={16} />
      </button>
    </motion.div>
  );
};
