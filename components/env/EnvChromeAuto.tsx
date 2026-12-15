'use client'

import type { EnvUiConfig } from '@/lib/env-appearance'
import { useAuth } from '@/lib/auth'
import { EnvChrome } from './EnvChrome'
import { useEnvUi } from './EnvUiProvider'

/**
 * EnvChrome com o ambiente da ORGANIZAÇÃO ativa: quando ela é de demonstração,
 * renderiza a estrutura completa de homologação definida em
 * Configurações/Identidade de Ambiente, mesmo que o deploy seja de produção.
 */
export function EnvChromeAuto({
  env,
  ui,
}: {
  env: 'production' | 'test'
  ui: EnvUiConfig | null
}) {
  const { demoMode } = useAuth()
  const contexto = useEnvUi()
  return <EnvChrome env={demoMode ? 'test' : env} ui={demoMode ? contexto : ui} />
}
