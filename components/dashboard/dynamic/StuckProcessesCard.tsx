import React from 'react';
import { cn } from '@/lib/utils';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { motion } from 'motion/react';
import { BTN_PRIMARY } from '@/lib/button-styles';

export const StuckProcessesCard = ({ count, onAction }: { count: number, onAction: () => void }) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white p-3.5 rounded-3xl border border-slate-200 shadow-sm hover:shadow-md transition-all sm:p-6"
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="flex min-w-0 items-center gap-2 text-lg font-bold text-slate-900">
          <AlertTriangle className="text-amber-500" size={20} />
          Processos Estagnados
        </h3>
        <span className="text-[20px] font-black sm:text-2xl text-amber-600">{count}</span>
      </div>
      <p className="text-sm text-slate-500 mb-4">Processos sem movimentação há mais de 30 dias.</p>
      <button 
        onClick={onAction}
        className={`${BTN_PRIMARY} w-full`}
      >
        <span>Ver Processos</span>
        <ChevronRight size={16} />
      </button>
    </motion.div>
  );
};
