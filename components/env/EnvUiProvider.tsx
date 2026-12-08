'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { disabledEnvUi, type EnvUiConfig } from '@/lib/env-appearance'

/**
 * Configuração da aparência da homologação disponível para os componentes de
 * cliente (sidebar, header, avatar, KPIs). O valor vem do servidor no primeiro
 * render, então não há “flash” esperando fetch.
 */
const EnvUiContext = createContext<EnvUiConfig>(disabledEnvUi())

export function EnvUiProvider({
  value,
  children,
}: {
  value: EnvUiConfig | null
  children: ReactNode
}) {
  return (
    <EnvUiContext.Provider value={value ?? disabledEnvUi()}>
      {children}
    </EnvUiContext.Provider>
  )
}

export function useEnvUi(): EnvUiConfig {
  return useContext(EnvUiContext)
}
