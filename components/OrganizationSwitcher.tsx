'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Building2, Beaker, ChevronDown, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { AppEnv } from '@/lib/env'
import { cn } from '@/lib/utils'

/**
 * Pílula compacta no topo para trocar a empresa ativa.
 * A empresa define o ambiente: demonstracao -> teste, producao -> producao.
 * Nao e renderizada na tela de login, onde o ambiente ainda nao foi escolhido.
 */
export function OrganizationSwitcher() {
  const pathname = usePathname()
  const {
    user,
    organizations,
    activeOrganizationId,
    switchEnvironment,
    switchOrganization,
  } = useAuth()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [])

  if (pathname === '/login') return null

  const sorted = organizations
    .slice()
    .sort((a, b) => Number(a.is_demo) - Number(b.is_demo))
  const active = sorted.find((org) => org.id === activeOrganizationId) || sorted[0]
  const activeIsDemo = active?.is_demo === true

  async function handleSelect(id: string) {
    const org = sorted.find((item) => item.id === id)
    if (!org || busy || id === activeOrganizationId) return

    const targetEnv: AppEnv = org.is_demo ? 'test' : 'production'
    const label = targetEnv === 'test' ? 'HOMOLOGAÇÃO' : 'PRODUÇÃO'

    if (targetEnv === 'test' && user?.canAccessTestEnv !== true) {
      toast.error('Você não tem acesso à homologação.')
      return
    }
    if (targetEnv === 'production' && user?.canAccessProdEnv === false) {
      toast.error('Você não tem acesso à produção.')
      return
    }

    setBusy(true)
    setOpen(false)
    const loading = toast.loading(`Alternando para ${label} · ${org.name}`, {
      description: 'Re-assinando a sessão e aplicando o isolamento por empresa.',
    })

    const envResult = await switchEnvironment(targetEnv, { reload: false })
    if (!envResult.success) {
      toast.error(envResult.error || 'Falha ao trocar o ambiente.', { id: loading })
      setBusy(false)
      return
    }

    const result = await switchOrganization(id, { reload: false })
    if (!result.success) {
      toast.error(result.error || 'Falha ao trocar a empresa.', { id: loading })
      setBusy(false)
      return
    }

    toast.success(`Ambiente: ${label}`, {
      id: loading,
      description: `Empresa ativa: ${org.name}`,
      duration: 3500,
    })
    window.location.reload()
  }

  if (!active) return null

  return (
    <div
      ref={ref}
      className="fixed right-2 top-0.5 z-[1100] sm:right-4"
    >
      <button
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
        className={cn(
          'flex items-center gap-1.5 rounded-full border bg-white/95 px-2.5 py-0.5 text-[11px] font-bold shadow-sm backdrop-blur transition-colors',
          activeIsDemo ? 'border-amber-300 text-amber-800' : 'border-emerald-300 text-emerald-800',
          busy && 'opacity-70'
        )}
        title="Trocar empresa ativa"
      >
        {busy ? (
          <Loader2 size={13} className="animate-spin" />
        ) : (
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              activeIsDemo ? 'bg-amber-500' : 'bg-emerald-600'
            )}
          />
        )}
        <span className="max-w-[96px] truncate sm:max-w-[190px]">{active.name}</span>
        <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[280px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
          <p className="px-2 py-1.5 text-[9px] font-extrabold uppercase tracking-widest text-slate-400">
            Empresa ativa
          </p>
          {sorted.map((org) => {
            const isActive = org.id === activeOrganizationId
            return (
              <button
                key={org.id}
                onClick={() => handleSelect(org.id)}
                disabled={busy}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs transition-colors',
                  isActive ? 'bg-indigo-50' : 'hover:bg-slate-50',
                  busy && 'cursor-not-allowed opacity-60'
                )}
              >
                <span
                  className={cn(
                    'grid h-7 w-7 shrink-0 place-items-center rounded-lg',
                    org.is_demo
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-emerald-100 text-emerald-700'
                  )}
                >
                  {org.is_demo ? <Beaker size={14} /> : <Building2 size={14} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-slate-800">{org.name}</span>
                  <span className="block text-[10px] text-slate-500">
                    {org.is_demo ? 'Homologação · testes' : 'Produção'}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                  {org.role_key}
                </span>
                {isActive && <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-500" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
