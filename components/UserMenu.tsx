'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { LogOut, Settings, ShieldCheck, Bell, ChevronDown } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { getIsProduction } from '@/lib/env'
import { cn } from '@/lib/utils'

/**
 * Cluster do usuario na topbar: avatar com painel de conta (dropdown) e
 * botao de saida rapido apenas com icone.
 */
export function UserMenu({ initials }: { initials: string }) {
  const { user, logout, organizations, activeOrganizationId } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const isProduction = getIsProduction()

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
        className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-[11px] font-extrabold text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,.7)] transition-transform hover:scale-105"
        title={user?.name}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {initials}
      </button>
      <button
        type="button"
        onClick={() => { if (window.confirm('Deseja sair do sistema?')) logout() }}
        title="Sair do sistema"
        className="grid h-9 w-9 place-items-center rounded-[10px] text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
      >
        <LogOut size={16} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_50px_-16px_rgba(20,35,50,.28)]"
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

          <div className="p-1.5">
            <Link
              href="/organizacao"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ShieldCheck size={15} className="text-blue-600" /> Meu perfil e acessos
            </Link>
            <Link
              href="/notificacoes"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Bell size={15} className="text-amber-600" /> Notificações
            </Link>
            <Link
              href="/configuracoes"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Settings size={15} className="text-slate-500" /> Configurações
            </Link>
          </div>

          <div className="border-t border-slate-100 p-1.5">
            <button
              type="button"
              onClick={logout}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-bold text-rose-600 transition-colors hover:bg-rose-50"
            >
              <LogOut size={15} /> Sair do sistema
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
