'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { LogOut, Settings, ShieldCheck, Bell, Building2, Beaker, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/lib/auth'
import { AppEnv, getIsProduction } from '@/lib/env'
import { useEnvUi } from '@/components/env/EnvUiProvider'
import { cn } from '@/lib/utils'

/**
 * Cluster do usuario na topbar: avatar com painel de conta (dropdown) e
 * botao de saida rapido apenas com icone.
 */
export function UserMenu({ initials }: { initials: string }) {
  const { user, logout, organizations, activeOrganizationId, switchEnvironment, switchOrganization } = useAuth()
  const [open, setOpen] = useState(false)
  const [switching, setSwitching] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const isProduction = getIsProduction()
  const envUi = useEnvUi()
  const sortedOrgs = organizations
    ?.slice()
    .sort((a, b) => Number(a.is_demo) - Number(b.is_demo)) || []

  async function handleOrgChange(id: string) {
    const org = sortedOrgs.find((item) => item.id === id)
    if (!org || switching || id === activeOrganizationId) return

    const targetEnv: AppEnv = org.is_demo ? 'test' : 'production'
    const label = targetEnv === 'test' ? 'Homologação' : 'Produção'

    const envs: string[] = Array.isArray(user?.environments) ? user.environments : []
    if (targetEnv === 'test' && !envs.includes('test')) {
      toast.error('Você não tem acesso à homologação.')
      return
    }
    if (targetEnv === 'production' && !envs.includes('production')) {
      toast.error('Você não tem acesso à produção.')
      return
    }

    setSwitching(true)
    const loading = toast.loading(`Alternando para ${label}: ${org.name}`)
    const envResult = await switchEnvironment(targetEnv, { reload: false })
    if (!envResult.success) {
      toast.error(envResult.error || 'Falha ao trocar o ambiente.', { id: loading })
      setSwitching(false)
      return
    }
    const result = await switchOrganization(id, { reload: false })
    if (!result.success) {
      toast.error(result.error || 'Falha ao trocar a empresa.', { id: loading })
      setSwitching(false)
      return
    }
    toast.success(`Ambiente: ${label}`, { id: loading, description: `Organização: ${org.name}` })
    window.location.reload()
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const activeOrg = organizations?.find((org) => org.id === activeOrganizationId) || organizations?.[0]
  const roleLabel = user?.role_name === 'admin' ? 'Administrador' : 'Usuário'

  return (
    <div ref={ref} className="relative flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-11 w-11 shrink-0 items-center lg:h-9 lg:w-9 justify-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-[11px] font-extrabold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.7)] transition-transform hover:scale-105",
          envUi.avatarRing && "ring-2 ring-amber-400 ring-offset-2 ring-offset-white"
        )}
        title={user?.name}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {initials}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 max-h-[calc(100dvh-5rem)] w-[min(300px,calc(100vw-1rem))] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white shadow-[0_20px_50px_-16px_rgba(20,35,50,.28)]"
        >
          <div className="flex items-center gap-3 border-b border-slate-100 p-4">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-sm font-extrabold text-white">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900">{user?.name || 'Usuário'}</p>
              <p className="truncate text-[11px] text-slate-500">
                {roleLabel}
                {activeOrg ? ` · ${activeOrg.name}` : ''}
              </p>
            </div>
            <span
              className={cn(
                'ml-auto shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-extrabold',
                isProduction
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                  : 'border-amber-200 bg-amber-50 text-amber-600'
              )}
            >
              {isProduction ? 'PROD' : 'TESTE'}
            </span>
          </div>

          <div className="border-b border-slate-100 p-3">
            <p className="mb-1.5 text-[9px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
              Organização / ambiente
            </p>
            <div className="relative">
              <Building2 size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <select
                value={activeOrganizationId || ''}
                onChange={(event) => handleOrgChange(event.target.value)}
                disabled={switching}
                className="h-11 w-full appearance-none lg:h-9 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-8 text-[11px] font-semibold text-slate-700 outline-none transition-colors focus:border-blue-300 focus:bg-white disabled:opacity-60"
              >
                {sortedOrgs.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} · {org.is_demo ? 'Homologação' : 'Produção'}
                  </option>
                ))}
              </select>
              {switching ? (
                <Loader2 size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-blue-600" />
              ) : (
                <Beaker size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              )}
            </div>
          </div>

          <div className="p-1.5">
            <Link
              href="/organizacao"
              onClick={() => setOpen(false)}
              className="flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 lg:min-h-0 text-[12.5px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ShieldCheck size={15} className="text-blue-600" /> Meu perfil e acessos
            </Link>
            <Link
              href="/notificacoes"
              onClick={() => setOpen(false)}
              className="flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 lg:min-h-0 text-[12.5px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Bell size={15} className="text-amber-600" /> Notificações
            </Link>
            <Link
              href="/configuracoes"
              onClick={() => setOpen(false)}
              className="flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 lg:min-h-0 text-[12.5px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Settings size={15} className="text-slate-500" /> Configurações
            </Link>
          </div>

          <div className="border-t border-slate-100 p-1.5">
            <button
              type="button"
              onClick={logout}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 lg:min-h-0 text-[12.5px] font-bold text-rose-600 transition-colors hover:bg-rose-50"
            >
              <LogOut size={15} /> Sair do sistema
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
