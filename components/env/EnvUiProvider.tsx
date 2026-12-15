'use client'

import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { ENV_UI_DEFAULTS, ENV_UI_LAYER_IDS, disabledEnvUi, type EnvUiConfig } from '@/lib/env-appearance'
import { useAuth } from '@/lib/auth'

/**
 * Configuração da aparência da homologação disponível para os componentes de
 * cliente (sidebar, header, avatar, KPIs). O valor vem do servidor no primeiro
 * render, então não há “flash” esperando fetch.
 */
const EnvUiContext = createContext<EnvUiConfig>(disabledEnvUi())

// Na demonstração vale a configuração salva em Identidade de Ambiente.
// ENV_UI_DEFAULTS é só o padrão quando ela não existir.
function persistirAmbiente(env: 'test' | 'production') {
  try { window.localStorage.setItem('inovejuris.active_org_env', env) } catch { /* opcional */ }
  document.cookie = `app_env=${env}; path=/; max-age=31536000; SameSite=Lax`
}

export function EnvUiProvider({
  value,
  children,
}: {
  value: EnvUiConfig | null
  children: ReactNode
}) {
  // A organização ativa manda na aparência: demo => homologação completa,
  // mesmo que o deploy esteja em produção.
  const { demoMode } = useAuth()
  // As camadas puramente CSS leem data-env/data-env-ui no <html>. Guarda os
  // valores do servidor para restaurar quando a organização ativa sai da demo.
  const serverEnv = useRef<string | undefined>(undefined)
  const serverLayers = useRef<string | undefined>(undefined)
  useEffect(() => {
    const root = document.documentElement
    if (serverEnv.current === undefined) {
      serverEnv.current = root.dataset.env
      serverLayers.current = root.dataset.envUi
    }
    if (demoMode) {
      // Respeita as camadas desligadas na Identidade de Ambiente; o núcleo
      // (faixa e selo do logo) é inegociável.
      const camadas = value ?? ENV_UI_DEFAULTS
      root.dataset.env = 'test'
      root.dataset.envUi = ENV_UI_LAYER_IDS
        .filter((id) => camadas[id] || id === 'ribbon' || id === 'logoBadge')
        .join(' ')
      persistirAmbiente('test')
      return
    }
    if (serverEnv.current) root.dataset.env = serverEnv.current
    if (serverLayers.current) root.dataset.envUi = serverLayers.current
    else delete root.dataset.envUi
    persistirAmbiente(serverEnv.current === 'test' ? 'test' : 'production')
  }, [demoMode, value])
  return (
    <EnvUiContext.Provider value={demoMode ? (value ?? ENV_UI_DEFAULTS) : (value ?? disabledEnvUi())}>
      {children}
    </EnvUiContext.Provider>
  )
}

export function useEnvUi(): EnvUiConfig {
  return useContext(EnvUiContext)
}
