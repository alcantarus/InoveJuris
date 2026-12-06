'use client'

import React from 'react'
import { usePathname } from 'next/navigation'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { getAppEnv } from '@/lib/env'

export function EnvBanner() {
  const [mounted, setMounted] = React.useState(false);
  const pathname = usePathname();

  React.useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  // Na tela de login o ambiente ainda nao foi escolhido: a tarja so aparece
  // depois que o usuario seleciona a empresa e entra no painel.
  if (pathname === '/login') return null;

  const env = getAppEnv();

  // Indicador compacto (canto inferior direito) no lugar da tarja de topo.
  if (env === 'production') {
    return (
      <div className="fixed bottom-4 right-4 z-[1000] hidden h-6 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 shadow-sm sm:flex">
        <ShieldCheck size={11} />
        Produção
      </div>
    )
  }

  if (env === 'test') {
    return (
      <>
        {/* Faixa inferior estatica: o usuario sempre sabe que esta na base de demonstracao. */}
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[1000]">
          <div className="flex items-center justify-center gap-2 border-t border-orange-200 bg-orange-50/85 py-1 text-[9px] font-extrabold uppercase tracking-[0.16em] text-orange-700 backdrop-blur-[2px]">
            <AlertTriangle size={11} />
            Base de demonstração · dados fictícios · não lance informações reais
          </div>
        </div>
      </>
    )
  }

  return null
}
