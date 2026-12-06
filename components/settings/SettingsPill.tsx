import { ReactNode } from 'react'

export type SettingsPillTone = 'blue' | 'cyan' | 'green' | 'amber' | 'red' | 'slate'

const TONES: Record<SettingsPillTone, string> = {
  blue: 'bg-[#e8f1ff] text-[#2563eb]',
  cyan: 'bg-[#e6fbff] text-[#0891b2]',
  green: 'bg-[#eaf8ef] text-[#16a34a]',
  amber: 'bg-[#fff7e6] text-[#d97706]',
  red: 'bg-[#fff0f2] text-[#ef4444]',
  slate: 'bg-[#f1f5f9] text-[#475569]',
}

interface SettingsPillProps {
  children: ReactNode
  tone?: SettingsPillTone
  dot?: boolean
  className?: string
}

/** Pill de status do módulo de configurações (apenas visual). */
export function SettingsPill({ children, tone = 'blue', dot = false, className = '' }: SettingsPillProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.08em] ${TONES[tone]} ${className}`}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  )
}
