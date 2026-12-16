'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { moduleLabel, resolveModulePath, WORKSPACE_OPEN_EVENT } from '@/lib/navigation'

const STORAGE_KEY = 'ij_workspace_tabs'
const MAX_TABS = 8

/**
 * Normaliza o que veio do sessionStorage: descarta lixo de versões antigas,
 * reduz subrotas ao módulo raiz (/clientes/123 -> /clientes) e remove
 * duplicatas mantendo a ordem de visita.
 */
function readStoredTabs(): string[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const normalized = parsed
      .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      .map((item) => resolveModulePath(item))
    return Array.from(new Set(normalized))
  } catch {
    return []
  }
}

function persistTabs(tabs: string[]) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tabs))
  } catch {
    /* armazenamento indisponível: abas valem só para a sessão em memória */
  }
}

/**
 * Aplica o limite de abas mantendo a rota atual visível: sem isso, abrir
 * mais de MAX_TABS módulos poderia remover justamente a aba em que se está.
 */
function limitTabs(tabs: string[], current?: string): string[] {
  if (tabs.length <= MAX_TABS) return tabs
  const limited = tabs.slice(-MAX_TABS)
  if (current && !limited.includes(current)) {
    limited.shift()
    limited.push(current)
  }
  return limited
}

function addTab(tabs: string[], path: string): string[] {
  if (tabs.includes(path)) return tabs
  return limitTabs([...tabs, path], path)
}

/**
 * Abas de trabalho da topbar (estilo SYNAPSE): os módulos visitados ficam
 * abertos na sessão, com fechamento e navegação rápida. Não cria dados no
 * servidor: o estado vive em sessionStorage.
 *
 * Nada é forçado: o Dashboard só ganha aba quando visitado ou escolhido no
 * menu, e qualquer aba (inclusive ele) pode ser fechada.
 */
export function WorkspaceTabs() {
  const pathname = usePathname()
  const router = useRouter()
  const [tabs, setTabs] = useState<string[]>([])
  const [ready, setReady] = useState(false)
  const activeRef = useRef<HTMLDivElement | null>(null)
  const active = resolveModulePath(pathname)

  // Carga inicial: abas guardadas na sessão + a rota atual.
  useEffect(() => {
    setTabs(limitTabs(Array.from(new Set([...readStoredTabs(), active])), active))
    setReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cada navegação abre a aba do módulo visitado.
  useEffect(() => {
    if (!ready) return
    setTabs((previous) => addTab(previous, active))
  }, [active, ready])

  // Escolher um módulo no menu reabre a aba mesmo que a rota não mude
  // (ex.: fechar o Dashboard estando nele e selecioná-lo na sidebar).
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ path?: string }>).detail
      const path = resolveModulePath(String(detail?.path || ''))
      if (!path) return
      setTabs((previous) => addTab(previous, path))
    }
    window.addEventListener(WORKSPACE_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(WORKSPACE_OPEN_EVENT, onOpen)
  }, [])

  useEffect(() => {
    if (ready) persistTabs(tabs)
  }, [tabs, ready])

  // Com muitas abas a rolagem horizontal poderia esconder a aba ativa.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active, tabs])

  const close = useCallback(
    (path: string) => {
      const index = tabs.indexOf(path)
      if (index < 0) return
      const next = tabs.filter((tab) => tab !== path)
      setTabs(next)
      if (path === active) {
        // Vai para a aba vizinha (esquerda primeiro) em vez de saltar para a
        // última aberta. Sem vizinha, permanece na página atual.
        const target = next[index - 1] ?? next[index] ?? next[next.length - 1]
        if (target) router.push(target)
      }
    },
    [tabs, active, router]
  )

  if (!ready || tabs.length === 0) return <div className="min-w-0 flex-1" />

  return (
    <div
      role="tablist"
      aria-label="Módulos abertos"
      className="flex min-w-0 flex-1 items-end gap-1 self-end overflow-x-auto pb-px scrollbar-hide"
    >
      {tabs.map((path) => {
        const isActive = path === active
        return (
          <div
            key={path}
            ref={isActive ? activeRef : undefined}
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
              role="tab"
              aria-selected={isActive}
              onClick={() => router.push(path)}
              className="flex min-h-[40px] max-w-[120px] items-center truncate xl:max-w-[150px]"
              title={moduleLabel(path)}
            >
              {moduleLabel(path)}
            </button>
            <button
              type="button"
              onClick={() => close(path)}
              className="grid h-6 w-6 shrink-0 place-items-center rounded text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
              title="Fechar aba"
              aria-label={`Fechar aba ${moduleLabel(path)}`}
            >
              <X size={11} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
