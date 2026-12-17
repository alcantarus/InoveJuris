'use client';

import { useState, useEffect } from 'react';
import { Switch } from '../ui/Switch';
import { Globe, Clock, AlertTriangle, CheckCircle2, SlidersHorizontal } from 'lucide-react';
import { useSettings } from '@/components/providers/SettingsProvider';
import { LogoUpload } from './LogoUpload';
import { BtnAcao } from '@/components/BtnAcao';
import { BTN_PRIMARY } from '@/lib/button-styles';
import { SettingsCard } from './SettingsCard';
import { SettingsPill } from './SettingsPill';

export function GeneralTab() {
  const { settings, updateSetting } = useSettings();

  const [timezone, setTimezone] = useState(settings.general_preferences.timezone);
  const [dateFormat, setDateFormat] = useState(settings.general_preferences.date_format);
  const [maintenanceMode, setMaintenanceMode] = useState(settings.maintenance_mode.enabled);
  const [maintenanceMessage, setMaintenanceMessage] = useState(settings.maintenance_mode.message || '');
  const [showSuccess, setShowSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setTimezone(settings.general_preferences.timezone);
    setDateFormat(settings.general_preferences.date_format);
    setMaintenanceMode(settings.maintenance_mode.enabled);
    setMaintenanceMessage(settings.maintenance_mode.message || '');
  }, [settings]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateSetting('general_preferences', {
        timezone,
        date_format: dateFormat
      });
      await updateSetting('maintenance_mode', {
        enabled: maintenanceMode,
        message: maintenanceMessage.trim()
      });

      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (error) {
      console.error('Failed to save settings:', error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <SettingsCard
        title="Preferências Regionais"
        description="Configurações de fuso horário, idioma e formatos de data."
        icon={SlidersHorizontal}
        actions={<SettingsPill tone="blue">Regional</SettingsPill>}
      >
        <div className="grid grid-cols-1 gap-y-4 sm:gap-y-6 sm:grid-cols-2 sm:gap-x-8">
          <LogoUpload />

          <div>
            <label htmlFor="timezone" className="block text-sm font-semibold text-[#16263f]">Fuso Horário</label>
            <div className="relative mt-2 rounded-xl shadow-sm">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Globe className="h-4 w-4 text-[#6f83a0]" />
              </div>
              <select
                id="timezone"
                className="block min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-10 pr-3 text-sm text-[#16263f] transition focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10 md:min-h-0"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                <option>America/Sao_Paulo (GMT-03:00)</option>
                <option>America/Manaus (GMT-04:00)</option>
                <option>UTC (GMT+00:00)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="dateformat" className="block text-sm font-semibold text-[#16263f]">Formato de Data</label>
            <div className="relative mt-2 rounded-xl shadow-sm">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Clock className="h-4 w-4 text-[#6f83a0]" />
              </div>
              <select
                id="dateformat"
                className="block min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white py-2.5 pl-10 pr-3 text-sm text-[#16263f] transition focus:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10 md:min-h-0"
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value)}
              >
                <option>DD/MM/YYYY (31/12/2026)</option>
                <option>MM/DD/YYYY (12/31/2026)</option>
                <option>YYYY-MM-DD (2026-12-31)</option>
              </select>
            </div>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Modo de Manutenção"
        description="Bloqueia o acesso de usuários comuns ao sistema enquanto você realiza atualizações críticas."
        icon={AlertTriangle}
        actions={
          <SettingsPill tone={maintenanceMode ? 'amber' : 'green'} dot>
            {maintenanceMode ? 'Ativo' : 'Inativo'}
          </SettingsPill>
        }
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="flex-shrink-0">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fff7e6]">
                <AlertTriangle className="h-5 w-5 text-[#d97706]" />
              </div>
            </div>
            <div>
              <p className="text-sm font-semibold text-[#16263f]">Ativar Modo de Manutenção</p>
              <p className="text-sm text-[#6f83a0]">Apenas administradores poderão fazer login.</p>
            </div>
          </div>
          <Switch
            initialChecked={maintenanceMode}
            onChange={setMaintenanceMode}
          />
        </div>
        <div className="mt-4">
          <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.14em] text-[#7f95b1]" htmlFor="maintenance-message">
            Mensagem exibida aos usuários
          </label>
          <textarea
            id="maintenance-message"
            rows={2}
            value={maintenanceMessage}
            onChange={(e) => setMaintenanceMessage(e.target.value)}
            placeholder="O InoveJuris está em atualização. Voltamos em breve."
            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#e3e8f2] bg-white px-3.5 py-2.5 text-sm text-[#16263f] outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-500/10"
          />
          <p className="mt-1 text-[11px] text-[#6f83a0]">
            Aplicada no login: usuários comuns recebem esta mensagem; superadministradores continuam entrando.
          </p>
        </div>
      </SettingsCard>

      <div className="flex items-center justify-end gap-3">
        {showSuccess && (
          <SettingsPill tone="green" dot className="animate-in fade-in slide-in-from-right-2">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Configurações salvas!
          </SettingsPill>
        )}
        <BtnAcao
          slug="settings.update"
          onClick={handleSave}
          disabled={isSaving}
          className={BTN_PRIMARY + ' min-h-[44px] md:min-h-0'}
        >
          {isSaving ? 'Salvando...' : 'Salvar'}
        </BtnAcao>
      </div>
    </div>
  );
}
