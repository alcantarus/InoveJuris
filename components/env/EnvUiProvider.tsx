'use client'

import { createContext, useContext, type ReactNode } from 'react'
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
  return (
    <EnvUiContext.Provider value={demoMode ? HOMOLOGACAO_UI : (value ?? disabledEnvUi())}>
      {children}
    </EnvUiContext.Provider>
  )
}

export function useEnvUi(): EnvUiConfig {
  return useContext(EnvUiContext)
}
