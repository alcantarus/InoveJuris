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
        "fixed bottom-24 right-6 bg-indigo-600 text-white p-4 rounded-full shadow-lg shadow-indigo-600/30 hover:bg-indigo-700 transition-all hover:scale-105 z-50 flex items-center justify-center",
        !canAccessLeads && "opacity-50 pointer-events-none cursor-not-allowed grayscale"
      )}
      title={canAccessLeads ? "Gestão de Leads" : "Permissão negada"}
    >
      <MessageSquare size={24} />
    </Link>
  )
}
