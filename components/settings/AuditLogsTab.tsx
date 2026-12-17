'use client';

import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { Card } from '../ui/Card';
import { Search, Filter, Download, User, Settings, Database, ShieldAlert, Clock, ArrowRight } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { removeAccents } from '@/lib/utils';
import { BTN_OUTLINE } from '@/lib/button-styles';

interface AuditLog {
  id: number;
  table_name: string;
  record_id: number;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  old_data: any;
  new_data: any;
  changed_fields: any;
  performed_by: number | null;
  performed_at: string;
  performer_name?: string;
}

const tableTranslations: Record<string, string> = {
  'users': 'Usuários',
  'clients': 'Clientes',
  'processes': 'Processos',
  'contracts': 'Contratos',
  'installments': 'Financeiro',
  'products': 'Produtos',
  'indicators': 'Indicadores',
  'bank_accounts': 'Contas Bancárias',
  'financial_categories': 'Categorias Financeiras',
  'financial_transactions': 'Fluxo de Caixa',
  'law_areas': 'Área do Direito'
};

const actionTranslations: Record<string, string> = {
  'INSERT': 'Inclusão',
  'UPDATE': 'Alteração',
  'DELETE': 'Exclusão'
};

const ptBRDateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function formatDateTimeBR(value: string): string {
  const parsed = new Date(value)
  return isNaN(parsed.getTime()) ? '-' : ptBRDateTimeFormatter.format(parsed)
}

const AuditLogCardField = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-slate-600 break-words min-w-0 mt-0.5">{children}</div>
  </div>
)

export function AuditLogsTab() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const fetchLogs = async () => {
      if (!isSupabaseConfigured) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('audit_logs')
        .select('*, performer:performed_by(name)')
        .order('performed_at', { ascending: false })
        .limit(50);

      if (error) {
        console.error('Error fetching audit logs:', error);
      } else {
        const formattedLogs = data?.map((log: any) => ({
          ...log,
          performer_name: log.performer?.name || 'Sistema'
        })) || [];
        setLogs(formattedLogs);
      }
      setLoading(false);
    };

    fetchLogs();
  }, []);

  const logsWithSearchFields = useMemo(() => logs.map(log => {
    const table = tableTranslations[log.table_name] || log.table_name;
    const action = actionTranslations[log.action] || log.action;
    return {
      log,
      searchFields: [table, action, log.performer_name || '']
        .map(value => removeAccents(value.toLowerCase())),
    };
  }), [logs]);

  const filteredLogs = useMemo(() => {
    const search = removeAccents(searchTerm).toLowerCase();
    if (!search) return logs;
    return logsWithSearchFields
      .filter(entry => entry.searchFields.some(field => field.includes(search)))
      .map(entry => entry.log);
  }, [logsWithSearchFields, searchTerm, logs]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card
        title="Logs de Auditoria"
        description="Rastreie todas as atividades importantes realizadas no sistema."
      >
        <div className="flex flex-col sm:flex-row justify-between items-center mb-4 sm:mb-6 space-y-4 sm:space-y-0 sm:space-x-4">
          <div className="relative w-full sm:max-w-sm">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-slate-600" />
            </div>
            <input
              type="text"
              className="block min-h-[44px] w-full min-w-0 pl-10 sm:text-sm border-slate-300 rounded-md py-2 px-3 border focus:ring-blue-500 focus:border-blue-500 bg-white md:min-h-0"
              placeholder="Buscar por usuário, ação ou tabela..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex space-x-2 w-full sm:w-auto">
            <button className={BTN_OUTLINE + ' w-full sm:w-auto min-h-[44px] md:min-h-0'}>
              <Filter className="h-4 w-4" />
              Filtrar
            </button>
            <button className={BTN_OUTLINE + ' w-full sm:w-auto min-h-[44px] md:min-h-0'}>
              <Download className="h-4 w-4" />
              Exportar
            </button>
          </div>
        </div>

        <div className="overflow-hidden shadow ring-1 ring-black ring-opacity-5 md:rounded-lg">
          {loading ? (
            <div className="p-4 sm:p-12 flex justify-center bg-white">
              <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="p-4 sm:p-12 text-center text-slate-500 bg-white">
              <Database className="mx-auto mb-3 text-slate-300" size={32} />
              <p>Nenhum registro de auditoria encontrado.</p>
            </div>
          ) : (
            <>
            <table className="min-w-full divide-y divide-slate-300 hidden md:table">
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className="py-3.5 pl-4 pr-3 text-left text-sm font-semibold text-slate-900 sm:pl-6">Ação</th>
                  <th scope="col" className="px-3 py-3.5 text-left text-sm font-semibold text-slate-900">Tabela</th>
                  <th scope="col" className="px-3 py-3.5 text-left text-sm font-semibold text-slate-900">Usuário</th>
                  <th scope="col" className="px-3 py-3.5 text-left text-sm font-semibold text-slate-900">Data/Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                    <td className="whitespace-nowrap py-4 pl-4 pr-3 text-sm sm:pl-6">
                      <div className={`inline-flex items-center px-2 py-1 rounded-md text-xs font-bold ${
                        log.action === 'INSERT' ? 'bg-emerald-100 text-emerald-700' :
                        log.action === 'UPDATE' ? 'bg-amber-100 text-amber-700' :
                        'bg-rose-100 text-rose-700'
                      }`}>
                        {actionTranslations[log.action] || log.action}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-sm text-slate-900 font-medium">
                      {tableTranslations[log.table_name] || log.table_name}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-sm text-slate-600">
                      <div className="flex items-center gap-2">
                        <User size={14} className="text-slate-400" />
                        {log.performer_name}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-sm text-slate-600">
                      <div className="flex items-center gap-2">
                        <Clock size={14} className="text-slate-400" />
                        {formatDateTimeBR(log.performed_at)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="md:hidden divide-y divide-slate-100 bg-white">
              {filteredLogs.map((log) => (
                <div key={log.id} className="p-4 space-y-3">
                  <AuditLogCardField label="Ação">
                    <span className={`inline-flex items-center px-2 py-1 rounded-md text-xs font-bold ${
                      log.action === 'INSERT' ? 'bg-emerald-100 text-emerald-700' :
                      log.action === 'UPDATE' ? 'bg-amber-100 text-amber-700' :
                      'bg-rose-100 text-rose-700'
                    }`}>
                      {actionTranslations[log.action] || log.action}
                    </span>
                  </AuditLogCardField>
                  <AuditLogCardField label="Tabela">
                    <span className="font-medium text-slate-900">{tableTranslations[log.table_name] || log.table_name}</span>
                  </AuditLogCardField>
                  <AuditLogCardField label="Usuário">
                    <div className="flex items-start gap-2">
                      <User size={14} className="text-slate-400 shrink-0 mt-0.5" />
                      <span className="break-all min-w-0">{log.performer_name}</span>
                    </div>
                  </AuditLogCardField>
                  <AuditLogCardField label="Data/Hora">
                    <div className="flex items-start gap-2">
                      <Clock size={14} className="text-slate-400 shrink-0 mt-0.5" />
                      <span className="break-words min-w-0">{formatDateTimeBR(log.performed_at)}</span>
                    </div>
                  </AuditLogCardField>
                </div>
              ))}
            </div>
            </>
          )}
        </div>
        
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-600">
            Mostrando {filteredLogs.length} de {logs.length} registros recentes
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a 
              href="/auditoria" 
              className="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700 md:min-h-0"
            >
              Ver todos os logs
              <ArrowRight size={14} />
            </a>
            <div className="flex flex-1 gap-2 sm:flex-none [&_button]:flex-1 sm:[&_button]:flex-none">
              <button className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'} disabled>Anterior</button>
              <button className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'} disabled>Próxima</button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
