'use client'

import { useEffect, useState } from 'react'
import { formatCurrency } from '@/lib/utils'
import { usePrivacyVersion } from '@/lib/usePrivacyVersion'
import type { PortalTotals } from './types'

const RING_RADIUS = 58
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

interface PartnerHeroProps {
  name: string
  totals: PortalTotals
}

export function PartnerHero({ name, totals }: PartnerHeroProps) {
  usePrivacyVersion()
  const [progress, setProgress] = useState(0)

  const ratio = totals.totalCommission > 0 ? totals.totalPaid / totals.totalCommission : 0
  const percent = Math.round(ratio * 100)

  useEffect(() => {
    const timer = window.setTimeout(() => setProgress(ratio), 250)
    return () => window.clearTimeout(timer)
  }, [ratio])

  return (
    <section className="relative overflow-hidden border-b border-[#d4af37]/20 bg-[#0a1120] text-slate-50">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(900px 420px at 85% 8%, rgba(6,182,212,0.20), transparent 60%), radial-gradient(760px 420px at 8% -10%, rgba(37,99,235,0.30), transparent 62%), radial-gradient(620px 320px at 52% 120%, rgba(37,99,235,0.12), transparent 60%)',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-100"
        style={{
          backgroundImage:
            'linear-gradient(rgba(148,163,184,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.06) 1px, transparent 1px)',
          backgroundSize: '46px 46px',
          maskImage: 'radial-gradient(720px 420px at 50% 0%, #000 25%, transparent 78%)',
          WebkitMaskImage: 'radial-gradient(720px 420px at 50% 0%, #000 25%, transparent 78%)',
        }}
      />

      <div className="relative mx-auto w-full max-w-[1180px] px-3.5 pb-5 pt-6 sm:px-6 sm:pb-9 sm:pt-12">
        <div className="flex flex-wrap items-center justify-between gap-4 sm:gap-9">
          <div className="min-w-0 flex-1 basis-full sm:basis-[520px]">
            <div className="inline-flex items-center gap-2 text-[9px] font-extrabold uppercase tracking-[0.2em] text-slate-400">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
              InoveJuris · Portal do Indicador
            </div>

            <h1 className="mt-2.5 break-words text-[22px] font-extrabold leading-tight sm:mt-3.5 sm:leading-[1.02] tracking-[-0.045em] sm:text-5xl md:text-[58px]">
              Olá, {name}
              <span className="text-[#d4af37]">.</span>
            </h1>

            <p className="mt-2.5 max-w-[600px] text-[13px] sm:mt-3.5 sm:text-sm font-medium leading-relaxed text-slate-400">
              Sua indicação chega ao escritório como uma causa nossa. Acompanhe aqui cada processo que tramita por
              você,{' '}
              <em className="font-serif text-sm italic sm:text-[16px] text-[#e9d9a4]">
                o que já foi pago e o que ainda é seu a receber.
              </em>
            </p>

            <div className="mt-4 flex flex-wrap gap-2 sm:mt-5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d4af37]/40 bg-gradient-to-br from-[#d4af37]/20 to-[#d4af37]/5 px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[0.1em] text-[#f1d98a]">
                &#9670; Parceiro InoveJuris
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[0.1em] text-slate-400">
                Acesso seguro por link
              </span>
            </div>
          </div>

          <div className="relative mx-auto grid h-[168px] w-[168px] sm:h-[206px] sm:w-[206px] flex-none place-items-center lg:mx-0">
            <svg viewBox="0 0 140 140" aria-hidden className="absolute inset-0 -rotate-90">
              <defs>
                <linearGradient id="portalRingGradient" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#22d3ee" />
                  <stop offset="1" stopColor="#3b82f6" />
                </linearGradient>
              </defs>
              <circle cx="70" cy="70" r={RING_RADIUS} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="9" />
              <circle
                cx="70"
                cy="70"
                r={RING_RADIUS}
                fill="none"
                stroke="url(#portalRingGradient)"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
                className="transition-[stroke-dashoffset] duration-[1400ms] ease-out"
                
              />
            </svg>
            <div className="relative px-5 text-center">
              <span className="block text-[8px] font-extrabold uppercase tracking-[0.18em] text-slate-400">
                Já recebido
              </span>
              <span className="mt-1 block text-[19px] font-extrabold tracking-[-0.03em] tabular-nums">
                {formatCurrency(totals.totalPaid)}
              </span>
              <span className="mt-0.5 block text-[8.5px] font-semibold text-slate-500">
                {percent}% de {formatCurrency(totals.totalCommission)} em comissões
              </span>
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:mt-9 lg:grid-cols-4">
          <HeroStat
            label="Processos indicados"
            value={String(totals.processes)}
            sub={`${totals.receivableProcesses} com saldo em aberto`}
          />
          <HeroStat
            label="Comissões geradas"
            value={formatCurrency(totals.totalCommission)}
            sub={`em ${totals.processes} processos`}
          />
          <HeroStat
            label="Já recebido"
            value={formatCurrency(totals.totalPaid)}
            sub={`${totals.paymentCount} pagamentos registrados`}
          />
          <HeroStat
            label="A receber"
            value={formatCurrency(totals.totalRemaining)}
            sub={`${totals.receivableProcesses} processos com saldo`}
          />
        </div>
      </div>
    </section>
  )
}

function HeroStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="group relative overflow-hidden rounded-[15px] border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.025] px-3 py-3.5 backdrop-blur transition hover:-translate-y-px hover:border-[#d4af37]/35 sm:px-4">
      <p className="text-[8.5px] font-extrabold uppercase tracking-[0.14em] text-slate-400">{label}</p>
      <p className="mt-1.5 break-words text-[clamp(16px,4.6vw,22px)] font-extrabold leading-tight tracking-[-0.03em] tabular-nums">{value}</p>
      <p className="mt-1.5 text-[10px] font-semibold text-slate-500">{sub}</p>
    </div>
  )
}
