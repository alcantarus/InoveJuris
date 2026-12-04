'use client';

import { useState } from 'react';
import { Save, Search, Download, Trash2, ShieldAlert, UserCheck, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth';

export function CompliancePrivacyTab() {
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState('');

  const callSelf = async (action: 'export' | 'access_report' | 'delete_my_data') => {
    setBusy(action);
    try {
      const res = await fetch('/api/lgpd/self', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, confirm: confirmDelete, reason: 'Solicitação do titular (LGPD)' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.error || 'Falha na solicitação LGPD.');
      }

      if (action === 'delete_my_data') {
        toast.success('Solicitação processada. Sua conta foi anonimizada conforme política aplicada.');
        setConfirmDelete('');
        return;
      }

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = action === 'export' ? 'meus-dados-lgpd.json' : 'relatorio-acesso-lgpd.json';
      a.click();
      URL.revokeObjectURL(url);
      toast.success(action === 'export' ? 'Exportação gerada.' : 'Relatório de acesso gerado.');
    } catch (error: any) {
      toast.error(error?.message || 'Falha na solicitação LGPD.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-medium text-slate-900">Conformidade e Privacidade (LGPD)</h2>
        <p className="text-sm text-slate-500 mt-1">Configure as políticas de retenção de dados e gerencie as solicitações dos titulares de dados.</p>
      </div>

      <Card
        title="Políticas de Retenção de Dados"
        description="Defina regras automáticas para retenção/expurgo. (Configuração avançada por categoria ainda em evolução.)"
        footer={
          <div className="flex justify-end">
            <button className="flex items-center justify-center px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700" disabled>
              <Save className="h-4 w-4 mr-2" />
              Salvar Políticas
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-sm text-slate-600">
          <p>A limpeza automática técnica já está ativa para logs (auditoria/tentativas de login) via rotina agendada. A política formal por categoria (documentos, backups, dados de titular, contratos/financeiro) deve ser validada juridicamente antes da automação de descarte.</p>
        </div>
      </Card>

      <Card
        title="Meus dados (Titular - self-service)"
        description="Exportação e relatório de acesso da sua própria conta (sessão atual). A anonimização é irreversível e depende das funções LGPD aplicadas no banco."
      >
        <div className="space-y-4">
          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
            <div className="text-sm text-slate-700"><span className="font-medium">Usuário:</span> {user?.name || '—'} ({user?.email || '—'})</div>
            <div className="text-xs text-slate-500 mt-1">As ações são auditadas. Exportação/relatório não incluem senha/token.</div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button onClick={() => void callSelf('export')} disabled={!!busy} className="flex-1 flex items-center justify-center px-4 py-2 border border-slate-300 rounded-md shadow-sm text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50">
              {busy === 'export' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2 text-slate-600" />}
              Exportar meus dados (JSON)
            </button>
            <button onClick={() => void callSelf('access_report')} disabled={!!busy} className="flex-1 flex items-center justify-center px-4 py-2 border border-slate-300 rounded-md shadow-sm text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50">
              {busy === 'access_report' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileText className="h-4 w-4 mr-2 text-slate-600" />}
              Relatório de acesso
            </button>
          </div>

          <div className="border border-rose-200 bg-rose-50 rounded-lg p-4 space-y-3">
            <div className="flex items-start gap-2 text-rose-800 text-sm">
              <ShieldAlert className="h-4 w-4 mt-0.5" />
              <div>
                <div className="font-medium">Anonimizar minha conta (irreversível)</div>
                <div className="text-rose-700">Use apenas com validação jurídica/processo interno. Preserva referências com retenção legal conforme SQL aplicado.</div>
              </div>
            </div>
            <input
              value={confirmDelete}
              onChange={(e) => setConfirmDelete(e.target.value)}
              placeholder='Digite: ANONIMIZAR MINHA CONTA'
              className="w-full px-3 py-2 border border-rose-200 rounded-md text-sm bg-white"
            />
            <button onClick={() => void callSelf('delete_my_data')} disabled={!!busy || confirmDelete !== 'ANONIMIZAR MINHA CONTA'} className="flex items-center justify-center px-4 py-2 border border-rose-300 rounded-md shadow-sm text-sm font-medium text-rose-700 bg-white hover:bg-rose-100 disabled:opacity-50">
              {busy === 'delete_my_data' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Trash2 className="h-4 w-4 mr-2" />}
              Anonimizar minha conta
            </button>
          </div>
        </div>
      </Card>

      <Card
        title="Solicitação por titular (cliente/terceiro)"
        description="Fluxo administrativo para localizar titular e atender solicitação (exportar/anonimizar) ainda precisa ser implementado após validação jurídica."
      >
        <div className="space-y-4">
          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 opacity-70">
            <label htmlFor="search-user" className="block text-sm font-medium text-slate-700 mb-2">Buscar Cliente (CPF ou E-mail) — em desenvolvimento</label>
            <div className="flex space-x-3">
              <div className="relative flex-grow">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search className="h-4 w-4 text-slate-600" />
                </div>
                <input type="text" id="search-user" className="block w-full pl-10 sm:text-sm border-slate-300 rounded-md py-2 px-3 border" placeholder="Em breve" disabled />
              </div>
              <button className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-300" disabled>Buscar</button>
            </div>
          </div>
          <div className="text-xs text-slate-500">A versão atual cobre self-service da conta autenticada. Atendimento de DSAR de clientes/terceiros exige mapeamento de campos, base legal e procedimento operacional.</div>
        </div>
      </Card>
    </div>
  );
}
