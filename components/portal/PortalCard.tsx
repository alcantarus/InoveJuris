import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { CARD } from './portal-utils'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn(CARD, className)}>{children}</section>
}

interface CardHeaderProps {
  title: string
  subtitle?: string
  action?: ReactNode
}

export function CardHeader({ title, subtitle, action }: CardHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-3 sm:px-[18px] sm:py-[15px]">
      <div className="min-w-0">
        <h3 className="text-[13px] font-extrabold tracking-[-0.01em] text-slate-900">{title}</h3>
        {subtitle && <p className="mt-0.5 text-[10px] font-semibold text-slate-400">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}
