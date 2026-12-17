'use client'

import React, { useEffect, useState, useMemo } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { Sidebar } from '@/components/Sidebar'
import { useAuth } from '@/lib/auth'
import { useEnvUi } from '@/components/env/EnvUiProvider'
import { MENU_PERMISSION } from '@/lib/permissions'
import { ShieldAlert, Search } from 'lucide-react'

import { GPSNotificationChecker } from '@/components/GPSNotificationChecker'
import { GlobalPrivacyToggle } from '@/components/GlobalPrivacyToggle'
import { NotificationBell } from '@/components/NotificationBell'
import { WorkspaceTabs } from '@/components/WorkspaceTabs'
import { SynapseGlyphs } from '@/components/SynapseGlyphs'
import { UserMenu } from '@/components/UserMenu'
import { BTN_PRIMARY } from '@/lib/button-styles'

const SIDEBAR_PREF_KEY = 'ij:sidebar:collapsed'

// Antes do primeiro paint no navegador (sem flash de sidebar expandida ao
// trocar de mÃ³dulo), mas sem quebrar o render no servidor.
const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { user, loading, can, permissionsReady } = useAuth()
  const envUi = useEnvUi()
  const router = useRouter()
  const pathname = usePathname()

  // Estado Ãºnico da sidebar: o layout Ã© o dono da preferÃªncia (persistida),
  // e a Sidebar apenas a recebe. Antes, um CustomEvent avisava o layout e o
  // estado podia se perder entre navegaÃ§Ãµes/recarregamentos.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  useIsomorphicLayoutEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem(SIDEBAR_PREF_KEY) === '1')
    } catch {
      /* armazenamento indisponÃ­vel: segue expandida */
    }
  }, [])

  const toggleSidebar = React.useCallback(() => {
    setSidebarCollapsed((previous) => {
      const next = !previous
      try {
        window.localStorage.setItem(SIDEBAR_PREF_KEY, next ? '1' : '0')
      } catch {
        /* armazenamento indisponÃ­vel: recolhe sÃ³ nesta sessÃ£o */
      }
      return next
    })
  }, [])

  const hasPermission = useMemo(() => {
    if (!user) return null
    const slug =
      MENU_PERMISSION[pathname] ||
      Object.entries(MENU_PERMISSION).find(
        ([path]) => path !== '/' && pathname.startsWith(path)
      )?.[1]
    if (!slug) return true
    // CRUD é a única fonte. Enquanto a lista carrega, não bloqueia (evita
    // "Acesso Negado" piscando).
    if (!permissionsReady) return true
    return can(slug)
  }, [user, pathname, can, permissionsReady])

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login')
    }
  }, [user, loading, router])

  if (loading || !user || hasPermission === null) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
      </div>
    )
  }

  const initials =
    user?.name
      ?.split(' ')
      .map((part: string) => part.charAt(0))
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'U'

  if (hasPermission === false) {
    return (
      <div className="min-h-dvh">
        <Sidebar collapsed={sidebarCollapsed} onToggleCollapsed={toggleSidebar} />
        <div className={sidebarCollapsed ? 'flex min-h-dvh min-w-0 flex-col transition-[margin] duration-300 ease-in-out lg:ml-20' : 'flex min-h-dvh min-w-0 flex-col transition-[margin] duration-300 ease-in-out lg:ml-64'}>
          <main className="flex flex-1 items-center justify-center p-4 pt-[calc(4.5rem+env(safe-area-inset-top))] md:p-6 lg:p-8 lg:pt-8">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm sm:p-8">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-rose-50 text-rose-600">
                <ShieldAlert size={32} />
              </div>
              <h2 className="mb-2 text-2xl font-bold text-slate-900">Acesso Negado</h2>
              <p className="mb-6 text-slate-600">
                VocÃª nÃ£o tem permissÃ£o para acessar este mÃ³dulo. Entre em contato com o administrador para solicitar acesso.
              </p>
              <button
                onClick={() => router.push('/')}
                className={BTN_PRIMARY}
              >
                Voltar ao InÃ­cio
              </button>
            </div>
          </main>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh">
      <GPSNotificationChecker />
      <SynapseGlyphs />
      <Sidebar collapsed={sidebarCollapsed} onToggleCollapsed={toggleSidebar} />
      <div className={sidebarCollapsed ? 'flex min-h-dvh min-w-0 flex-col transition-[margin] duration-300 ease-in-out lg:ml-20' : 'flex min-h-dvh min-w-0 flex-col transition-[margin] duration-300 ease-in-out lg:ml-64'}>
        <header className="sticky top-0 z-30 hidden h-[62px] items-stretch gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:flex">
          <WorkspaceTabs />
          <div className="ml-auto flex items-center gap-2">
            <GlobalPrivacyToggle compact />
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('open-global-search'))}
              className="flex h-9 w-[220px] items-center gap-2 rounded-[10px] border border-slate-200 bg-slate-50 px-3 text-left text-xs text-slate-400 transition-colors hover:border-slate-300 hover:bg-white"
              title="Busca global (Ctrl+K)"
            >
              <Search size={14} />
              <span className="truncate">Buscar no sistema...</span>
              <kbd className="ml-auto rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[9px] font-bold text-slate-400">
                Ctrl K
              </kbd>
            </button>
            {envUi.headerChip && (
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-700">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Dados fictícios
              </span>
            )}
            <NotificationBell />
            <UserMenu initials={initials} />
          </div>
        </header>
        <main className="mt-[calc(3.5rem+env(safe-area-inset-top))] flex-1 p-3 pb-[max(6.5rem,calc(4.5rem+env(safe-area-inset-bottom)))] sm:p-4 sm:pb-24 md:p-6 md:pb-24 lg:mt-0 lg:p-8">
          <div className="mx-auto w-full min-w-0 max-w-7xl">
            <div className="mb-3 flex justify-end lg:hidden">
              <GlobalPrivacyToggle compact />
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}

