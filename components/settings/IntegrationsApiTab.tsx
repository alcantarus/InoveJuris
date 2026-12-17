'use client';

import { useState, useEffect, type ReactNode } from 'react';
import { Card } from '../ui/Card';
import { Switch } from '../ui/Switch';
import { Mail, Webhook, Key, Copy, CheckCircle2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useSettings } from '@/components/providers/SettingsProvider';
import { BtnAcao } from '@/components/BtnAcao';
import { GoogleIntegrationSection } from '@/components/settings/GoogleIntegrationSection';
import { BTN_DANGER, BTN_DANGER_SOFT, BTN_ICON, BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY_SM } from '@/lib/button-styles';

// Fonte única das linhas da matriz, usada pela tabela desktop e pelos cards mobile.
const notificationEvents = [
  { event: 'Novo Usuário Cadastrado', email: true, sistema: true, sms: false },
  { event: 'Erro no Backup', email: true, sistema: true, sms: true },
  { event: 'Relatório Gerado', email: false, sistema: true, sms: false }
];

const NotificationCardField = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-slate-600 break-words min-w-0 mt-0.5">{children}</div>
  </div>
)

export function IntegrationsApiTab() {
  const { settings, updateSetting } = useSettings();
  // A senha nunca vem do servidor. O campo comeca vazio e, em branco,
  // significa "manter a senha ja salva".
  const [smtp, setSmtp] = useState({
    host: settings.smtp_config?.host || '',
    port: settings.smtp_config?.port?.toString() || '587',
    user: settings.smtp_config?.user || '',
    pass: ''
  });
  const [showSuccess, setShowSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);

  useEffect(() => {
    if (settings.smtp_config) {
      setSmtp((prev) => ({
        host: settings.smtp_config.host || '',
        port: settings.smtp_config.port?.toString() || '587',
        user: settings.smtp_config.user || '',
        // Mantem o que o usuario digitou; nao reidrata segredo.
        pass: prev.pass
      }));
    }
  }, [settings.smtp_config]);

  const handleTestSmtp = async () => {
    setIsTesting(true);
    try {
      const response = await fetch('/api/settings/smtp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: smtp.host,
          port: parseInt(smtp.port, 10),
          user: smtp.user,
          // Em branco: o servidor usa a senha ja salva.
          password: smtp.pass,
        }),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(payload?.error || `Falha ao testar SMTP (${response.status}).`);
      }

      toast.success('Conexão SMTP estabelecida com sucesso!');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao testar conexão.');
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveSmtp = async () => {
    setIsSaving(true);
    try {
      await updateSetting('smtp_config', {
        ...settings.smtp_config,
        host: smtp.host,
        port: parseInt(smtp.port, 10),
        user: smtp.user,
        // Em branco = preservar a senha que ja esta no servidor.
        password: smtp.pass.trim()
      });
      setSmtp((prev) => ({ ...prev, pass: '' }));
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (error) {
      console.error('Error saving SMTP settings:', error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Integrações › Google: some sozinha para quem não tem permissão. */}
      <GoogleIntegrationSection />

      <Card
        title="Configuração de E-mail (SMTP)"
        description="Configure o servidor para envio de e-mails do sistema."
      >
        <div className="space-y-4">
          <form
            className="space-y-4"
            onSubmit={(e) => { e.preventDefault(); void handleSaveSmtp() }}
          >
          <div className="grid grid-cols-1 gap-y-4 sm:gap-y-6 sm:grid-cols-2 sm:gap-x-8">
            <div>
              <label htmlFor="smtp-host" className="block text-sm font-medium text-slate-700">Servidor SMTP</label>
              <input 
                type="text" 
                id="smtp-host" 
                className="mt-1 block min-h-[44px] w-full min-w-0 sm:text-sm border-slate-300 rounded-md py-2 px-3 border focus:ring-blue-500 focus:border-blue-500 bg-white md:min-h-0" 
                placeholder="smtp.gmail.com" 
                value={smtp.host}
                onChange={(e) => setSmtp({ ...smtp, host: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="smtp-port" className="block text-sm font-medium text-slate-700">Porta</label>
              <input 
                type="number" 
                id="smtp-port" 
                className="mt-1 block min-h-[44px] w-full min-w-0 sm:text-sm border-slate-300 rounded-md py-2 px-3 border focus:ring-blue-500 focus:border-blue-500 bg-white md:min-h-0" 
                placeholder="587" 
                value={smtp.port}
                onChange={(e) => setSmtp({ ...smtp, port: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="smtp-user" className="block text-sm font-medium text-slate-700">Usuário</label>
              <input 
                type="text" 
                id="smtp-user" name="username" autoComplete="username" 
                className="mt-1 block min-h-[44px] w-full min-w-0 sm:text-sm border-slate-300 rounded-md py-2 px-3 border focus:ring-blue-500 focus:border-blue-500 bg-white md:min-h-0" 
                placeholder="seuemail@empresa.com" 
                value={smtp.user}
                onChange={(e) => setSmtp({ ...smtp, user: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="smtp-pass" className="block text-sm font-medium text-slate-700">Senha</label>
              <input 
                type="password" 
                id="smtp-pass" name="password" 
                className="mt-1 block min-h-[44px] w-full min-w-0 sm:text-sm border-slate-300 rounded-md py-2 px-3 border focus:ring-blue-500 focus:border-blue-500 bg-white md:min-h-0" 
                placeholder={settings.smtp_config?.has_password ? 'Senha salva — deixe em branco para manter' : 'Informe a senha'}
                value={smtp.pass}
                onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })}
                autoComplete="new-password"
              />
              {settings.smtp_config?.has_password && (
                <p className="mt-1 text-xs text-slate-500">
                  Ja existe uma senha salva no servidor. Preencha apenas para troca-la.
                </p>
              )}
            </div>
          </div>
          <div className="pt-4 flex items-center justify-between border-t border-slate-100">
            <BtnAcao
              slug="settings.update"
              type="button"
              onClick={handleTestSmtp}
              disabled={isTesting}
              className={BTN_OUTLINE + ' min-h-[44px] md:min-h-0'}
            >
              <Mail className="h-4 w-4 mr-2" />
              {isTesting ? 'Testando...' : 'Testar Conexão SMTP'}
            </BtnAcao>
            <div className="flex items-center gap-3">
              {showSuccess && (
                <span className="flex items-center text-sm text-emerald-600 animate-in fade-in slide-in-from-right-2">
                  <CheckCircle2 className="w-4 h-4 mr-1" />
                  Salvo!
                </span>
              )}
              <BtnAcao
                slug="settings.update"
                type="button"
                onClick={handleSaveSmtp}
                disabled={isSaving}
                className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}
              >
                {isSaving ? 'Salvando...' : 'Salvar'}
              </BtnAcao>
            </div>
          </div>
          </form>
        </div>
      </Card>

    </div>
  );
}
