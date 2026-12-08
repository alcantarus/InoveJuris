'use client'

import { usePathname } from 'next/navigation'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { EnvEntryToast } from './EnvEntryToast'
import type { EnvUiConfig } from '@/lib/env-appearance'

const RIBBON_TEXT = 'Ambiente de homologação · dados fictícios · não lance informações reais'
const WATERMARK_LINES = 8

/**
 * Camadas visuais do ambiente renderizadas no servidor (sem `mounted`):
 * faixa de texto, moldura, cantoneiras, marca d’água e toast. As camadas
 * puramente CSS (tema, listras, faixa de 5px, sidebar) são aplicadas pelo
 * atributo `data-env-ui` no <html>.
 */
export function EnvChrome({
  env,
  ui,
}: {
  env: 'production' | 'test'
  ui: EnvUiConfig | null
}) {
  const pathname = usePathname()

  // No login o ambiente ainda não foi escolhido.
  if (pathname === '/login') return null

  if (env === 'production') {
    return (
      <div className="fixed bottom-4 right-4 z-[1000] hidden h-6 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 shadow-sm sm:flex">
        <ShieldCheck size={11} />
        Produção
      </div>
    )
  }

  if (!ui) return null

  return (
    <>
      {ui.frame && <div className="env-frame" aria-hidden="true" />}
      {ui.hazard && (
        <>
          <div className="env-hazard env-hazard-tr" aria-hidden="true" />
          <div className="env-hazard env-hazard-bl" aria-hidden="true" />
        </>
      )}

      {ui.watermark && (
        <div className="env-watermark" aria-hidden="true">
          <div className="env-watermark-text">
            {Array.from({ length: WATERMARK_LINES }).map((_, index) => (
              <span key={index}>Homologação · dados fictícios · Homologação · dados fictícios</span>
            ))}
          </div>
        </div>
      )}

      {ui.ribbon && (
        <div className="env-ribbon" role="status">
          <AlertTriangle size={11} aria-hidden="true" />
          <span>{RIBBON_TEXT}</span>
        </div>
      )}

      {ui.toast && <EnvEntryToast />}
    </>
  )
}
