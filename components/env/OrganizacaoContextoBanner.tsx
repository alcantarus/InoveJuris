'use client'

import { FlaskConical } from 'lucide-react'
import { useAuth } from '@/lib/auth'

/**
 * Faixa persistente quando a organização ativa é de demonstração. A aparência
 * de homologação já vem do EnvUiProvider; esta faixa diz QUAL organização é,
 * para não restar dúvida entre produção e demonstração.
 */
export function OrganizacaoContextoBanner() {
  const { demoMode, organizations, activeOrganizationId } = useAuth()
  if (!demoMode) return null

  const org = organizations.find((o) => o.id === activeOrganizationId)

  return (
    <div
      role="status"
      className="sticky top-0 z-[60] flex items-center justify-center gap-2 border-b border-amber-300 bg-gradient-to-r from-amber-400 via-amber-300 to-amber-400 px-3 py-1.5 text-[11px] font-bold text-amber-950"
    >
      <FlaskConical size={13} className="shrink-0" />
      <span className="truncate">
        {org?.name || 'Organização de demonstração'} · Ambiente de homologação
      </span>
      <span className="hidden shrink-0 rounded-full border border-amber-900/20 bg-white/40 px-2 py-0.5 uppercase tracking-wide sm:inline">
        Demonstração
      </span>
    </div>
  )
}
