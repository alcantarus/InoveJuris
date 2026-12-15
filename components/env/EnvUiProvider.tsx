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

// Aparência completa de homologação: vale sempre que a organização ativa é de
// demonstração, independentemente do ambiente em que o deploy roda.
const HOMOLOGACAO_UI: EnvUiConfig = {
  ...(Object.fromEntries(ENV_UI_LAYER_IDS.map((id) => [id, true])) as unknown as EnvUiConfig),
  v: ENV_UI_DEFAULTS.v,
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
      root.dataset.env = 'test'
      root.dataset.envUi = ENV_UI_LAYER_IDS.join(' ')
      return
    }
    if (serverEnv.current) root.dataset.env = serverEnv.current
    if (serverLayers.current) root.dataset.envUi = serverLayers.current
    else delete root.dataset.envUi
  }, [demoMode])
  return (
    <EnvUiContext.Provider value={demoMode ? HOMOLOGACAO_UI : (value ?? disabledEnvUi())}>
      {children}
    </EnvUiContext.Provider>
  )
}

export function useEnvUi(): EnvUiConfig {
  return useContext(EnvUiContext)
}
