'use client';

import React from 'react';
import { IntegrityCheckCard } from './IntegrityCheckCard'
import { RetentionCenter } from './RetentionCenter'

export function SystemTab() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <div>
        <h3 className="text-lg font-medium leading-6 text-slate-900">Sistema & Banco de Dados</h3>
        <p className="mt-1 text-sm text-slate-500">
          Ferramentas de diagnóstico, configuração de banco de dados e conexão.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:gap-6">
        <IntegrityCheckCard />
        <RetentionCenter />
      </div>
    </div>
  );
}
