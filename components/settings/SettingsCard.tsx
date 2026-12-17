import { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

interface SettingsCardProps {
  title: string
  description?: string
  icon?: LucideIcon
  actions?: ReactNode
  children: ReactNode
  footer?: ReactNode
  danger?: boolean
  className?: string
}

/**
 * Card SYNAPSE do módulo de configurações: borda #e3e8f2 e sombra suave.
 * Espelha a API do Card compartilhado sem alterar o componente global.
 */
export function SettingsCard({
  title,
  description,
  icon: Icon,
  actions,
  children,
  footer,
  danger = false,
  className = '',
}: SettingsCardProps) {
  return (
    <section
      className={`overflow-hidden rounded-2xl border bg-white shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)] ${
        danger ? 'border-red-200' : 'border-[#e3e8f2]'
      } ${className}`}
    >
      <header
        className={`flex flex-wrap items-start gap-3 border-b px-3.5 py-3.5 sm:px-6 sm:py-5 ${
          danger ? 'border-red-100 bg-red-50/30' : 'border-[#eef2f8]'
        }`}
      >
        {Icon && (
          <span
            className={`mt-0.5 inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${
              danger ? 'bg-red-100 text-red-600' : 'bg-[#edf5ff] text-[#2563eb]'
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className={`text-[15px] font-bold leading-6 tracking-tight ${danger ? 'text-red-700' : 'text-[#16263f]'}`}>
            {title}
          </h3>
          {description && (
            <p className={`mt-1 text-sm leading-relaxed ${danger ? 'text-red-600/80' : 'text-[#6f83a0]'}`}>
              {description}
            </p>
          )}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className="min-w-0 px-3.5 py-3.5 sm:px-6 sm:py-5">{children}</div>
      {footer && <div className="border-t border-[#eef2f8] bg-[#f8fafd] px-3.5 py-3.5 sm:px-6 sm:py-4">{footer}</div>}
    </section>
  )
}
