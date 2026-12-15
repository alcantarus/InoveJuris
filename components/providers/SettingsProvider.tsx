'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { getAppEnv } from '@/lib/env';
import { normalizeSessionTimeout } from '@/lib/session-timeout';

interface SystemSettings {
  session_timeout: {
    enabled: boolean;
    /** Valor canônico em segundos (30 s a 1800 s). */
    seconds: number;
    warning_seconds: number;
    /** Compatibilidade com clientes antigos. */
    minutes: number;
    warning_minutes: number;
  };
  maintenance_mode: {
    enabled: boolean;
    message?: string;
  };
  general_preferences: {
    timezone: string;
    date_format: string;
  };
  appearance: {
    theme: 'light';
    primary_color: string;
  };
  dashboard_goals: {
    monthly_revenue: number;
    win_rate_target: number;
    lead_time_target: number;
  };
  smtp_config: {
    host: string;
    port: number;
    user: string;
    /**
     * A senha nunca chega ao navegador. `has_password` apenas indica se ja
     * existe um segredo salvo no servidor.
     */
    has_password?: boolean;
    secure?: boolean;
    from_email?: string;
  };
  webhooks: any[];
  [key: string]: any;
}

interface SettingsContextType {
  settings: SystemSettings;
  loading: boolean;
  updateSetting: (key: string, value: any) => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const defaultSettings: SystemSettings = {
  session_timeout: { enabled: false, seconds: 1800, warning_seconds: 300, minutes: 30, warning_minutes: 5 },
  maintenance_mode: { enabled: false },
  general_preferences: { timezone: 'America/Sao_Paulo', date_format: 'DD/MM/YYYY' },
  appearance: { theme: 'light', primary_color: 'blue' },
  dashboard_goals: { 
    monthly_revenue: 150000, 
    win_rate_target: 80, 
    lead_time_target: 45 
  },
  smtp_config: { host: '', port: 587, user: '', has_password: false, secure: false, from_email: '' },
  webhooks: [],
  last_backup_date: null,
  office_logo: '',
  receipt_signature_config: {
    image: '',
    signerName: 'Anderson Alcântara Silva',
    officeName: 'Alcântara Advocacia',
    applySignature: true,
  }
};

const SettingsContext = createContext<SettingsContextType>({
  settings: defaultSettings,
  loading: true,
  updateSetting: async () => {},
  refreshSettings: async () => {},
});

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<SystemSettings>(defaultSettings);
  const [loading, setLoading] = useState(true);

  // Dedupe de requisições em voo. Sem isso, mount + callback do Realtime
  // podiam disparar a mesma consulta duas vezes numa janela curta (a
  // segunda consulta aparecia em pg_stat_statements com 2 chamadas).
  const inFlightRef = useRef<Promise<void> | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      // A leitura passa pelo servidor. `system_settings` nao tem mais SELECT
      // para anon/authenticated: a rota usa service_role, filtra o ambiente
      // pelo cookie e remove segredos (senha SMTP, tokens OAuth).
      const response = await fetch('/api/settings', {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });

      const isJson = response.headers.get('content-type')?.includes('application/json') ?? false;
      const payload: any = isJson ? await response.json().catch(() => null) : null;

      if (!response.ok || !payload?.settings) {
        const contentType = response.headers.get('content-type') || 'sem content-type'
        if (!payload && response.ok) {
          // 200 sem JSON: normalmente é a página de login em HTML por sessão
          // expirada. Não é erro de configurações; o SessionMonitor cuida disso.
          console.warn('[settings] resposta sem JSON (possível redirecionamento para login):', response.status, contentType)
        } else {
          console.error('Error fetching settings:', response.status, contentType, payload)
        }
        return;
      }

      const newSettings = { ...defaultSettings };

      Object.entries(payload.settings as Record<string, any>).forEach(([key, rawValue]) => {
        let value = rawValue;
        // Compatibilidade: valores antigos podem estar como string JSON.
        if (typeof value === 'string' && (value.startsWith('{') || value.startsWith('['))) {
          try {
            value = JSON.parse(value);
          } catch (e) {
            // Not JSON, keep as string
          }
        }
        (newSettings as any)[key] = value;

        // session_timeout é normalizado: aceita o formato novo (segundos) e
        // o antigo (minutos), clampa 30 s–1800 s e evita NaN/valores vazios.
        if (key === 'session_timeout') {
          const config = normalizeSessionTimeout(value);
          newSettings.session_timeout = {
            enabled: config.enabled,
            seconds: config.seconds,
            warning_seconds: config.warningSeconds,
            minutes: Number((config.seconds / 60).toFixed(3)),
            warning_minutes: Number((config.warningSeconds / 60).toFixed(3)),
          };
        }
      });

      setSettings(newSettings);
    } catch (err) {
      console.error('Error in fetchSettings:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // `force=true` ignora a promise em voo — usado quando os dados podem ter
  // mudado desde que a busca anterior começou (Realtime e rollback).
  const fetchSettings = useCallback((force = false): Promise<void> => {
    if (!force && inFlightRef.current) return inFlightRef.current;

    const promise = loadSettings().finally(() => {
      if (inFlightRef.current === promise) inFlightRef.current = null;
    });
    inFlightRef.current = promise;
    return promise;
  }, [loadSettings]);

  useEffect(() => {
    fetchSettings();

    // Subscribe to realtime changes
    // Realtime channels are NOT intercepted by the proxy, so we need to filter manually
    const channel = supabase
      .channel('system_settings_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'system_settings',
          filter: `environment=eq.${getAppEnv()}`,
        },
        () => {
          // A mudança pode ter ocorrido depois que uma busca anterior
          // começou: força uma nova leitura em vez de reaproveitar a promise.
          fetchSettings(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchSettings]);

  useEffect(() => {
    // Force light theme
    const root = window.document.documentElement;
    root.classList.remove('dark');

    // Apply primary color (as a CSS variable)
    const primaryColor = settings.appearance?.primary_color || 'blue';
    root.style.setProperty('--primary-color', `var(--color-${primaryColor}-600)`);
    root.style.setProperty('--primary-color-hover', `var(--color-${primaryColor}-700)`);
  }, [settings.appearance]);

  const updateSetting = async (key: string, value: any) => {
    try {
      // Optimistic update
      setSettings((prev) => ({ ...prev, [key]: value }));

      // A gravação passa pelo servidor: a rota valida a sessão, define o
      // environment e o updated_by, e usa a service role — o anon não tem
      // mais permissão de escrita em system_settings.
      const response = await fetch('/api/settings/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });

      const isJson = response.headers.get('content-type')?.includes('application/json') ?? false;
      const payload = isJson ? await response.json().catch(() => null) : null;

      // `!isJson` cobre o redirecionamento para /login (HTML 200) quando a
      // sessão já não existe: sem isso pareceria sucesso.
      if (!response.ok || !isJson) {
        console.error(`Error updating setting ${key}:`, payload ?? response.status);
        // Revert optimistic update by fetching from server
        fetchSettings(true);
        throw new Error(payload?.error || `Falha ao salvar a configuração ${key} (${response.status}).`);
      }

      // O estado otimista pode conter a senha digitada; recarrega para voltar
      // ao formato mascarado (`has_password`) devolvido pelo servidor.
      if (key === 'smtp_config') {
        await fetchSettings(true);
      }
    } catch (err) {
      console.error(`Error in updateSetting for ${key}:`, err);
      throw err;
    }
  };

  return (
    <SettingsContext.Provider value={{ settings, loading, updateSetting, refreshSettings: fetchSettings }}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext);
