'use client';

import { useState, useEffect } from 'react';
import { Palette, Sun, UploadCloud, CheckCircle2, LayoutTemplate } from 'lucide-react';
import { useSettings } from '@/components/providers/SettingsProvider';
import { BtnAcao } from '@/components/BtnAcao';
import { SettingsCard } from './SettingsCard';
import { SettingsPill } from './SettingsPill';
import { ThemeLayoutSelector } from './ThemeLayoutSelector';
import {
  DEFAULT_LAYOUT_THEME,
  isLayoutThemeId,
  type LayoutThemeId,
} from './theme-layouts';

const THEME_STORAGE_KEY = 'ij_ui_theme';

function applyLayoutTheme(id: LayoutThemeId) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // localStorage indisponível: a prévia continua funcionando em memória.
  }
  document.documentElement.setAttribute('data-theme', id);
}

export function AppearanceTab() {
  const { settings, updateSetting } = useSettings();
  const [primaryColor, setPrimaryColor] = useState(settings.appearance?.primary_color || 'indigo');
  const [layoutTheme, setLayoutTheme] = useState<LayoutThemeId>(DEFAULT_LAYOUT_THEME);
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  useEffect(() => {
    setPrimaryColor(settings.appearance?.primary_color || 'indigo');
  }, [settings]);

  useEffect(() => {
    const saved = (settings.appearance as Record<string, unknown> | undefined)?.layout_theme;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    } catch {
      stored = null;
    }

    const next: LayoutThemeId = isLayoutThemeId(saved)
      ? saved
      : isLayoutThemeId(stored)
        ? stored
        : DEFAULT_LAYOUT_THEME;

    setLayoutTheme(next);
    applyLayoutTheme(next);
  }, [settings.appearance]);

  const handleLayoutThemeChange = (id: LayoutThemeId) => {
    setLayoutTheme(id);
    applyLayoutTheme(id);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateSetting('appearance', {
        ...(settings.appearance as Record<string, unknown> | undefined),
        theme: 'light',
        primary_color: primaryColor,
        layout_theme: layoutTheme,
      });
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (error) {
      console.error('Failed to save appearance settings:', error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SettingsCard
        title="Layout / Tema"
        description="Escolha a linguagem visual da interface. A prévia é demonstrativa e não altera regras do sistema."
        icon={LayoutTemplate}
        actions={<SettingsPill tone="blue" dot>Aparência</SettingsPill>}
      >
        <ThemeLayoutSelector value={layoutTheme} onChange={handleLayoutThemeChange} />
      </SettingsCard>

      <SettingsCard
        title="Modo de Exibição"
        description="O sistema está configurado para utilizar o tema claro."
        icon={Sun}
        actions={<SettingsPill tone="green" dot>Claro</SettingsPill>}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex flex-col items-center rounded-xl border border-[#cfe2ff] bg-[#edf5ff] p-4 ring-1 ring-[#2563eb]">
            <Sun className="mb-2 h-8 w-8 text-[#2563eb]" />
            <span className="text-sm font-semibold text-[#1e3a8a]">Claro</span>
          </div>
        </div>
      </SettingsCard>

      <SettingsCard
        title="Identidade Visual (White-label)"
        description="Personalize o logotipo e as cores primárias do sistema."
        icon={Palette}
        actions={<SettingsPill tone="cyan">White-label</SettingsPill>}
      >
        <div className="space-y-6">
          <div>
            <label className="mb-2 block text-sm font-semibold text-[#16263f]">Logotipo da Empresa</label>
            <div className="mt-1 flex cursor-pointer justify-center rounded-xl border-2 border-dashed border-[#dbe4f0] px-6 pb-6 pt-5 transition-colors hover:border-[#93c5fd] hover:bg-[#f8fbff]">
              <div className="space-y-1 text-center">
                <UploadCloud className="mx-auto h-12 w-12 text-[#6f83a0]" />
                <div className="flex justify-center text-sm text-[#6f83a0]">
                  <label
                    htmlFor="file-upload"
                    className="relative cursor-pointer rounded-md bg-white font-medium text-[#2563eb] hover:text-[#1d4ed8] focus-within:outline-none focus-within:ring-2 focus-within:ring-[#2563eb] focus-within:ring-offset-2"
                  >
                    <span>Fazer upload de um arquivo</span>
                    <input id="file-upload" name="file-upload" type="file" className="sr-only" />
                  </label>
                  <p className="pl-1">ou arraste e solte</p>
                </div>
                <p className="text-xs text-[#8b9cb5]">PNG, JPG, GIF até 2MB</p>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-semibold text-[#16263f]">Cor Primária</label>
            <div className="flex items-center space-x-3">
              {[
                { name: 'indigo', color: 'bg-indigo-600' },
                { name: 'emerald', color: 'bg-emerald-600' },
                { name: 'rose', color: 'bg-rose-600' },
                { name: 'amber', color: 'bg-amber-500' },
                { name: 'slate', color: 'bg-slate-900' },
              ].map((color) => (
                <div
                  key={color.name}
                  onClick={() => setPrimaryColor(color.name)}
                  className={`h-10 w-10 cursor-pointer rounded-full ${color.color} transition-transform hover:scale-110 ${
                    primaryColor === color.name ? 'ring-2 ring-[#2563eb] ring-offset-2' : ''
                  }`}
                ></div>
              ))}
              <div className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#e3e8f2] bg-white hover:bg-[#f8fbff]">
                <Palette className="h-4 w-4 text-[#6f83a0]" />
              </div>
            </div>
          </div>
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
          className="rounded-xl bg-indigo-600 px-6 py-2 font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? 'Salvando...' : 'Salvar Alterações'}
        </BtnAcao>
      </div>
    </div>
  );
}
