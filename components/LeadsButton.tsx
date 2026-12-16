'use client'

import React from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { MessageSquare } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/utils'

// Telas publicas ou fora do dashboard autenticado: nunca mostrar o botao.
// Cobre /login (incluindo a selecao de empresa), /setup e links publicos.
const HIDDEN_ROUTE = /^\/(?:login|setup|onboarding|portal)(?:\/|$)/

export function LeadsButton() {
  const { user, loading, can } = useAuth()
  const pathname = usePathname()
  // Homologacao/CRUD usa a chave; producao em flags cai na flag legada.
  const canAccessLeads = can('leads.read')

  // So aparece depois do login; nunca na selecao de empresa, setup ou links publicos.
  if (loading || !user) return null
  if (pathname && HIDDEN_ROUTE.test(pathname)) return null

  return (
    <Link
      href={canAccessLeads ? "/leads" : "#"}
      className={cn(
        "fixed bottom-[max(5rem,calc(env(safe-area-inset-bottom)+4.5rem))] right-[max(1rem,env(safe-area-inset-right))] z-50 grid h-12 w-12 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 p-3 text-white shadow-lg shadow-blue-600/30 transition-all hover:scale-105 hover:brightness-110 sm:bottom-24 sm:right-6 sm:h-14 sm:w-14",
        !canAccessLeads && "opacity-50 pointer-events-none cursor-not-allowed grayscale"
      )}
      title={canAccessLeads ? "Gestão de Leads" : "Permissão negada"}
    >
      <MessageSquare size={24} />
    </Link>
  )
}
