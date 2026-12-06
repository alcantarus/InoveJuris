'use client';

import { useState, useEffect } from 'react';
import { Card } from '../ui/Card';
import { Switch } from '../ui/Switch';
import { Mail, Save, Loader2, Play, Database, HardDrive, CheckCircle, Clock, AlertTriangle } from 'lucide-react';
import { useSettings } from '../providers/SettingsProvider';
import { useAuth } from '@/lib/auth';
import { BtnAcao } from '@/components/BtnAcao';
import { SettingsPill } from './SettingsPill';
import { toast } from 'sonner';
import { motion } from 'motion/react';

export function DataBackupTab() {
  const { settings, updateSetting, refreshSettings } = useSettings();
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [dbStatus, setDbStatus] = useState({ name: 'Carregando...', size: '...', isConnected: false });

  useEffect(() => {
    const fetchDbStatus = async () => {
      try {
        const response = await fetch('/api/db/status');
        if (response.ok) {
          const data = await response.json();
          setDbStatus(data);
        }
      } catch (error) {
        console.error('Error fetching db status:', error);
      }
    };
    fetchDbStatus();
  }, []);
  
  // A senha SMTP nao existe no navegador: o servidor devolve apenas
  // `has_password`. Qualquer gravacao feita aqui preserva o segredo salvo
  // quando o campo de senha vai vazio (ver /api/settings/update).
  const smtpConfig = settings.smtp_config || {
    host: '',
    port: 587,
    user: '',
    has_password: false,
    secure: false,
    from_email: '',
  };

  const [localSmtpConfig, setLocalSmtpConfig] = useState(smtpConfig);
  const [sendToEmail, setSendToEmail] = useState(false);

  const handleOAuthConnect = async (provider: 'google' | 'outlook') => {
    try {
      const response = await fetch(`/api/auth/email/url?provider=${provider}`);
      const data = await response.json();
      
      if (data.error) {
        toast.error(`Erro: ${data.error}`);
        return;
      }
      
      const width = 600;
      const height = 700;
      const left = window.screen.width / 2 - width / 2;
      const top = window.screen.height / 2 - height / 2;
      
      window.open(
        data.url,
        'oauth_popup',
        `width=${width},height=${height},left=${left},top=${top}`
      );
    } catch (error) {
      console.error('OAuth Error:', error);
      toast.error('Erro ao iniciar conexão OAuth');
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OAUTH_SUCCESS') {
        toast.success(`Conectado com sucesso: ${event.data.email}`);
        // Optionally update local state or refresh settings
        refreshSettings();
      } else if (event.data?.type === 'OAUTH_ERROR') {
        toast.error(`Erro na autenticação: ${event.data.error}`);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [refreshSettings]);

  const handleSmtpChange = (field: string, value: any) => {
    setLocalSmtpConfig((prev: any) => ({ ...prev, [field]: value }));
  };

  const saveSmtpSettings = async () => {
    try {
      setLoading(true);
      await updateSetting('smtp_config', localSmtpConfig);
      toast.success('Configurações de e-mail salvas com sucesso!');
    } catch (error) {
      toast.error('Erro ao salvar configurações.');
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const testSmtpConnection = async () => {
    try {
      setTestingConnection(true);
      const response = await fetch('/api/settings/smtp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localSmtpConfig),
      });
      
      const data = await response.json();
      
      if (response.ok) {
        toast.success('Conexão SMTP estabelecida com sucesso!');
      } else {
        const errorMessage = data.error || 'Erro desconhecido';
        
        // Check for common Outlook/Exchange authentication error
        if (errorMessage.includes('535 5.7.3') || errorMessage.includes('Authentication unsuccessful')) {
          toast.error(
            <div>
              <strong>Falha de Autenticação (Outlook/Exchange)</strong>
              <p className="text-xs mt-1">
                O servidor rejeitou a senha. Se você usa MFA (Autenticação em 2 Fatores), 
                você <strong>precisa</strong> usar uma &quot;Senha de Aplicativo&quot; (App Password) 
                em vez da sua senha normal.
              </p>
            </div>,
            { duration: 8000 } // Show for longer
          );
        } else {
          toast.error(`Falha na conexão: ${errorMessage}`);
        }
      }
    } catch (error) {
      toast.error('Erro ao testar conexão.');
      console.error(error);
    } finally {
      setTestingConnection(false);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="space-y-6"
    >
      {/* Database Status Card */}
      <Card
        title="Status do Banco de Dados"
        description="Informações sobre o estado atual do banco de dados."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <motion.div whileHover={{ scale: 1.02 }} className="flex items-center gap-3 rounded-xl border border-[#e3e8f2] bg-[#f8fafd] p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)]">
              <Database className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#6f83a0]">Nome do Banco</p>
              <p className="text-sm font-semibold text-[#16263f]">{dbStatus.name}</p>
            </div>
          </motion.div>
          <motion.div whileHover={{ scale: 1.02 }} className="flex items-center gap-3 rounded-xl border border-[#e3e8f2] bg-[#f8fafd] p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)]">
              <HardDrive className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#6f83a0]">Tamanho</p>
              <p className="text-sm font-semibold text-[#16263f]">{dbStatus.size}</p>
            </div>
          </motion.div>
          <motion.div whileHover={{ scale: 1.02 }} className="flex items-center gap-3 rounded-xl border border-[#e3e8f2] bg-[#f8fafd] p-4">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white ${dbStatus.isConnected ? 'bg-gradient-to-br from-[#16a34a] to-[#06b6d4]' : 'bg-gradient-to-br from-[#ef4444] to-[#f97316]'}`}>
              {dbStatus.isConnected ? <CheckCircle className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#6f83a0]">Status da Conexão</p>
              <SettingsPill tone={dbStatus.isConnected ? 'green' : 'red'} dot>
                {dbStatus.isConnected ? 'Conectado' : 'Desconectado'}
              </SettingsPill>
            </div>
          </motion.div>
          <motion.div whileHover={{ scale: 1.02 }} className="flex items-center gap-3 rounded-xl border border-[#e3e8f2] bg-[#f8fafd] p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)]">
              <Clock className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#6f83a0]">Último Backup</p>
              {settings.backup_status ? (
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-[#16263f]">{new Date(settings.backup_status.last_backup_date).toLocaleString()}</span>
                  <SettingsPill tone={settings.backup_status.status === 'SUCCESS' ? 'green' : 'red'}>
                    {settings.backup_status.status === 'SUCCESS' ? 'Sucesso' : `Falha: ${settings.backup_status.error_message || 'Erro desconhecido'}`}
                  </SettingsPill>
                </div>
              ) : (
                <p className="text-sm font-semibold text-[#16263f]">Nenhum backup realizado</p>
              )}
            </div>
          </motion.div>
        </div>
      </Card>

      {/* Backup Scheduling Card */}
      <Card
        title="Agendamento de Back-Up"
        description="Configure os dias e horários para a realização automática dos backups do sistema."
      >
        <div className="space-y-6">
          <div className="sm:col-span-6 pt-6">
            <div className="flex justify-between items-center mb-4">
              <h4 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#6f83a0]">Regras de Agendamento</h4>
              <BtnAcao
                slug="settings.update"
                onClick={() => {
                  const currentSchedules = settings.backup_schedules || [];
                  updateSetting('backup_schedules', [...currentSchedules, { id: Date.now(), days: [], time: '02:00' }]);
                }}
                className="text-sm text-blue-600 hover:text-blue-800 font-medium"
              >
                + Adicionar Regra
              </BtnAcao>
            </div>
            
            <div className="space-y-4">
              {(settings.backup_schedules || []).map((schedule: any, index: number) => (
                <div key={schedule.id} className="space-y-3 rounded-xl border border-[#e3e8f2] bg-[#f8fafd] p-4">
                  <div className="flex justify-between items-center">
                    <label className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#6f83a0]">Regra {index + 1}</label>
                    <BtnAcao
                      slug="settings.update"
                      onClick={() => {
                        const currentSchedules = settings.backup_schedules || [];
                        updateSetting('backup_schedules', currentSchedules.filter((s: any) => s.id !== schedule.id));
                      }}
                      className="text-red-500 hover:text-red-700 text-xs"
                    >
                      Remover
                    </BtnAcao>
                  </div>
                  
                  <div className="flex flex-wrap gap-2">
                    {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((dia, dIndex) => {
                      const dayIndex = dIndex.toString();
                      const isSelected = (schedule.days || []).includes(dayIndex);
                      return (
                        <BtnAcao
                          slug="settings.update"
                          key={dia}
                          onClick={() => {
                            const currentSchedules = settings.backup_schedules || [];
                            const newSchedules = currentSchedules.map((s: any) => {
                              if (s.id === schedule.id) {
                                const newDays = isSelected 
                                  ? s.days.filter((d: string) => d !== dayIndex)
                                  : [...s.days, dayIndex];
                                return { ...s, days: newDays };
                              }
                              return s;
                            });
                            updateSetting('backup_schedules', newSchedules);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            isSelected ? 'bg-gradient-to-br from-[#2563eb] to-[#06b6d4] text-white shadow-[0_6px_14px_-6px_rgba(37,99,235,0.55)]' : 'bg-white border border-[#e3e8f2] text-[#556a80] hover:border-[#cfe2ff] hover:text-[#2563eb]'
                          }`}
                        >
                          {dia}
                        </BtnAcao>
                      );
                    })}
                  </div>
                  
                  <input
                    type="time"
                    value={schedule.time}
                    onChange={(e) => {
                      const currentSchedules = settings.backup_schedules || [];
                      const newSchedules = currentSchedules.map((s: any) => 
                        s.id === schedule.id ? { ...s, time: e.target.value } : s
                      );
                      updateSetting('backup_schedules', newSchedules);
                    }}
                    className="block w-32 rounded-lg border border-[#e3e8f2] px-2 py-1 text-sm text-[#16263f]"
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="sm:col-span-6 flex items-center justify-end pt-4 border-t border-[#eef2f8]">
            <BtnAcao
              slug="settings.update"
              onClick={async () => {
                setLoading(true);
                try {
                  await updateSetting('backup_schedules', settings.backup_schedules);
                  toast.success('Configurações de backup salvas com sucesso!');
                } catch (error) {
                  toast.error('Erro ao salvar configurações.');
                  console.error(error);
                } finally {
                  setLoading(false);
                }
              }}
              disabled={loading}
              className="inline-flex items-center rounded-xl bg-gradient-to-br from-[#2563eb] to-[#06b6d4] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_-10px_rgba(37,99,235,0.6)] transition hover:from-[#1d4ed8] hover:to-[#0891b2] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Salvando...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Salvar Configurações
                </>
              )}
            </BtnAcao>
          </div>
        </div>
      </Card>
    </motion.div>
  );
}
