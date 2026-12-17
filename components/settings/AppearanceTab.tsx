'use client';

import { useState, useEffect } from 'react';
import { Palette, Sun, CheckCircle2, LayoutTemplate } from 'lucide-react';
import { useSettings } from '@/components/providers/SettingsProvider';
import { BtnAcao } from '@/components/BtnAcao';
import { BTN_PRIMARY } from '@/lib/button-styles';
import { SettingsCard } from './SettingsCard';
import { SettingsPill } from './SettingsPill';
import { ThemeLayoutSelector } from './ThemeLayoutSelector'
import { LogoUpload } from './LogoUpload';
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
  const [primaryColor, setPrimaryColor] = useState(settings.appearance?.primary_color || 'blue');
  const [layoutTheme, setLayoutTheme] = useState<LayoutThemeId>(DEFAULT_LAYOUT_THEME);
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);

  useEffect(() => {
    setPrimaryColor(settings.appearance?.primary_color || 'blue');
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
    <div className="space-y-4 sm:space-y-6">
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
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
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
        <div className="space-y-4 sm:space-y-6">
          <LogoUpload />

          <div>
            <label className="mb-2 block text-sm font-semibold text-[#16263f]">Cor Primária</label>
            <div className="flex flex-wrap items-center gap-3">
              {[
                { name: 'blue', color: 'bg-blue-600' },
                { name: 'emerald', color: 'bg-emerald-600' },
                { name: 'rose', color: 'bg-rose-600' },
                { name: 'amber', color: 'bg-amber-500' },
                { name: 'slate', color: 'bg-slate-900' },
              ].map((color) => (
                <div
                  key={color.name}
                  onClick={() => setPrimaryColor(color.name)}
                  className={`h-11 w-11 shrink-0 cursor-pointer rounded-full ${color.color} transition-transform hover:scale-110 md:h-10 md:w-10 ${
                    primaryColor === color.name ? 'ring-2 ring-[#2563eb] ring-offset-2' : ''
                  }`}
                ></div>
              ))}
              <div className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#e3e8f2] bg-white hover:bg-[#f8fbff] md:h-10 md:w-10">
                <Palette className="h-4 w-4 text-[#6f83a0]" />
              </div>
            </div>
          </div>
        </div>
      </SettingsCard>

      <div className="flex flex-wrap items-center justify-end gap-3 [&_button]:w-full sm:[&_button]:w-auto">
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
