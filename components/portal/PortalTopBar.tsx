'use client'

import Image from 'next/image'
import { Scale } from 'lucide-react'
import { useSettings } from '@/components/providers/SettingsProvider'
import { GlobalPrivacyToggle } from '@/components/GlobalPrivacyToggle'

export function PortalTopBar() {
  const { settings } = useSettings()

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="mx-auto flex h-14 w-full max-w-[1180px] items-center gap-3 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6">
        <div className="flex items-center gap-2.5">
          {settings.office_logo ? (
            <div className="relative h-8 w-[min(120px,34vw)]">
              <Image
                src={settings.office_logo}
                alt="Logomarca do escritório"
                fill
                className="object-contain object-left"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : (
            <div className="grid h-8 w-8 place-items-center rounded-[10px] bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_8px_18px_-8px_rgba(37,99,235,0.6)]">
              <Scale size={16} />
            </div>
          )}
          <div className="leading-tight">
            <span className="block text-[13px] font-extrabold tracking-tight text-slate-900">InoveJuris</span>
            <span className="block text-[7px] font-extrabold uppercase tracking-[0.2em] text-cyan-600">SYNAPSE</span>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-slate-500 sm:inline-flex">
            Portal do indicador
          </span>
          <GlobalPrivacyToggle compact />
        </div>
      </div>
    </header>
  )
}
