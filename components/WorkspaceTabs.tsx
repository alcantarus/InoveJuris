'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { moduleLabel, resolveModulePath } from '@/lib/navigation'

const STORAGE_KEY = 'ij_workspace_tabs'
const MAX_TABS = 8

/**
 * Abas de trabalho da topbar (estilo SYNAPSE): os modulos visitados ficam
 * abertos na sessao, com fechamento e navegacao rapida. Nao cria dados no
 * servidor: o estado vive em sessionStorage.
 */
export function WorkspaceTabs() {
  const pathname = usePathname()
  const router = useRouter()
  const [tabs, setTabs] = useState<string[]>(['/'])

  useEffect(() => {
    let stored: string[] = []
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY)
      if (raw) stored = JSON.parse(raw)
    } catch {
      stored = []
    }
    const current = resolveModulePath(pathname)
    const next = Array.from(new Set(['/', ...stored, current])).slice(-MAX_TABS)
    setTabs(next)
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }, [pathname])

  const active = resolveModulePath(pathname)

  const close = (path: string) => {
    const next = tabs.filter((tab) => tab !== path)
    setTabs(next)
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    if (path === active) {
      router.push(next[next.length - 1] || '/')
    }
  }

  if (tabs.length <= 1) return <div className="min-w-0 flex-1" />

  return (
    <div className="flex min-w-0 flex-1 items-end gap-1 self-end overflow-x-auto pb-px scrollbar-hide">
      {tabs.map((path) => {
        const isActive = path === active
        return (
          <div
            key={path}
            className={cn(
              'relative flex h-[42px] shrink-0 items-center gap-2 rounded-t-[10px] border border-b-0 px-3 text-xs font-semibold transition-colors',
              isActive
                ? 'border-slate-200 bg-[#f3f7fb] text-slate-800'
                : 'border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-800'
            )}
          >
            {isActive && (
              <span className="absolute left-2 right-2 top-0 h-[3px] rounded-b bg-gradient-to-r from-blue-600 to-cyan-500" />
            )}
            <button
              type="button"
              onClick={() => router.push(path)}
              className="max-w-[150px] truncate"
              title={moduleLabel(path)}
            >
              {moduleLabel(path)}
            </button>
            {path !== '/' && (
              <button
                type="button"
                onClick={() => close(path)}
                className="rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
                title="Fechar aba"
              >
                <X size={11} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
