'use client';

import React, { useState } from 'react';
import { IntegrityCheckCard } from './IntegrityCheckCard'
import { Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { BtnAcao } from '@/components/BtnAcao';
import { BTN_DANGER_SOFT } from '@/lib/button-styles';

export function SystemTab() {
  const [auditStartDate, setAuditStartDate] = useState('');
  const [auditEndDate, setAuditEndDate] = useState('');
  const [cleaningAudit, setCleaningAudit] = useState(false);

  const handleCleanAudit = async () => {
    if (!auditStartDate || !auditEndDate) {
      toast.error('Selecione as datas de início e fim.');
      return;
    }

    if (new Date(auditStartDate) > new Date(auditEndDate)) {
      toast.error('A data de início não pode ser maior que a data de fim.');
      return;
    }

    if (!confirm('Tem certeza que deseja excluir os logs de auditoria neste período? Esta ação é irreversível.')) {
      return;
    }

    try {
      setCleaningAudit(true);
      const response = await fetch('/api/settings/audit/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: auditStartDate, endDate: auditEndDate }),
      });

      const data = await response.json();

      if (response.ok) {
        toast.success(`Sucesso! ${data.count} registros foram excluídos.`);
        setAuditStartDate('');
        setAuditEndDate('');
      } else {
        toast.error(`Erro: ${data.error || 'Falha ao limpar logs.'}`);
      }
    } catch (error) {
      console.error('Error cleaning audit logs:', error);
      toast.error('Erro ao conectar com o servidor.');
    } finally {
      setCleaningAudit(false);
    }
  };



  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-medium leading-6 text-slate-900">Sistema & Banco de Dados</h3>
        <p className="mt-1 text-sm text-slate-500">
          Ferramentas de diagnóstico, configuração de banco de dados e conexão.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6">
        <IntegrityCheckCard />

        {/* Audit Cleanup */}
        <div className="bg-white shadow sm:rounded-lg border-l-4 border-amber-500">
          <div className="px-4 py-5 sm:p-6">
            <h3 className="text-base font-semibold leading-6 text-slate-900 flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-amber-600" />
              Limpeza de Logs de Auditoria
            </h3>
            <div className="mt-2 max-w-xl text-sm text-slate-500">
              <p>
                Exclua registros antigos da tabela de auditoria para liberar espaço e otimizar o banco de dados.
                <strong className="block mt-1 text-amber-600">Atenção: Esta ação é irreversível.</strong>
              </p>
            </div>
            
            <div className="mt-5 grid grid-cols-1 gap-y-6 gap-x-4 sm:grid-cols-6">
              <div className="sm:col-span-3">
                <label htmlFor="audit-start-date" className="block text-sm font-medium leading-6 text-slate-900">
                  Data Início
                </label>
                <div className="mt-2">
                  <input
                    type="date"
                    id="audit-start-date"
                    value={auditStartDate}
                    onChange={(e) => setAuditStartDate(e.target.value)}
                    className="block w-full rounded-md border-0 py-1.5 text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-blue-600 sm:text-sm sm:leading-6"
                  />
                </div>
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="audit-end-date" className="block text-sm font-medium leading-6 text-slate-900">
                  Data Fim
                </label>
                <div className="mt-2">
                  <input
                    type="date"
                    id="audit-end-date"
                    value={auditEndDate}
                    onChange={(e) => setAuditEndDate(e.target.value)}
                    className="block w-full rounded-md border-0 py-1.5 text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-blue-600 sm:text-sm sm:leading-6"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5">
              <BtnAcao
                slug="audit.delete"
                onClick={handleCleanAudit}
                disabled={cleaningAudit || !auditStartDate || !auditEndDate}
                className={BTN_DANGER_SOFT}
              >
                {cleaningAudit ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Limpando...
                  </>
                ) : (
                  <>
                    <Trash2 className="mr-2 h-4 w-4" />
                    Excluir Logs no Período
                  </>
                )}
              </BtnAcao>
            </div>
          </div>
        </div>


      </div>
    </div>
  );
}
