'use client'

import { cn } from '@/lib/utils'
import type { PortalTab } from './types'

const TABS: Array<{ id: PortalTab; label: string }> = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'processes', label: 'Processos' },
  { id: 'payments', label: 'Pagamentos' },
  { id: 'receivables', label: 'Recebíveis' },
]

interface PortalTabsProps {
  tab: PortalTab
  onChange: (tab: PortalTab) => void
  counts: Partial<Record<PortalTab, number>>
}

export function PortalTabs({ tab, onChange, counts }: PortalTabsProps) {
  return (
    <nav className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 border-b border-slate-200/80 bg-[#f4f6fa]/85 backdrop-blur-xl">
      <div className="ij-tabbar mx-auto flex w-full max-w-[1180px] gap-1 overflow-x-auto px-3.5 py-2 sm:px-6 sm:py-2.5">
        {TABS.map((item) => {
          const active = tab === item.id
          const count = counts[item.id]
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-transparent px-3 py-2 text-xs font-extrabold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900',
                active &&
                  'bg-[#0f172a] text-white shadow-[0_8px_20px_-8px_rgba(15,23,42,0.5)] hover:bg-[#0f172a] hover:text-white',
              )}
            >
              {item.label}
              {count !== undefined && (
                <span
                  className={cn(
                    'rounded-full bg-slate-100 px-1.5 py-px text-[9px] font-extrabold text-slate-500',
                    active && 'bg-white/15 text-slate-200',
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
