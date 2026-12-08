'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'

const SESSION_KEY = 'ij:env-entry-toast'

/**
 * Aviso único por sessão de que o usuário entrou na homologação. Aparece
 * depois da hidratação (é um toast, não desloca layout) e some ao fechar.
 */
export function EnvEntryToast() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let dismissed = false
    try {
      dismissed = Boolean(window.sessionStorage.getItem(SESSION_KEY))
      if (!dismissed) window.sessionStorage.setItem(SESSION_KEY, '1')
    } catch {
      // sessionStorage indisponível: mostra uma vez por carregamento.
    }
    if (dismissed) return

    // Entra depois do primeiro paint (toast não desloca layout).
    const timer = window.setTimeout(() => setOpen(true), 250)
    return () => window.clearTimeout(timer)
  }, [])

  if (!open) return null

  return (
    <div
      role="status"
      className="env-toast fixed bottom-14 right-4 z-[1001] flex w-[min(320px,calc(100vw-2rem))] items-start gap-2.5 rounded-xl border border-amber-300/60 bg-slate-900 px-3.5 py-3 text-white shadow-2xl animate-in fade-in slide-in-from-bottom-2"
    >
      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-amber-400/20 text-amber-300">
        <AlertTriangle size={11} />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-extrabold leading-4">Ambiente de homologação</p>
        <p className="mt-0.5 text-[10px] leading-relaxed text-slate-300">
          Dados fictícios para testes e aprendizado. Nada aqui afeta a produção.
        </p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label="Fechar aviso"
        className="ml-auto shrink-0 rounded p-0.5 text-slate-400 transition-colors hover:text-white"
      >
        <X size={12} />
      </button>
    </div>
  )
}
