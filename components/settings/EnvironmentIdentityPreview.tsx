'use client'

import { AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { EnvUiConfig } from '@/lib/env-appearance'

const NAV_LINES = ['Dashboard', 'Clientes', 'Processos', 'Contratos', 'Prazos']

/**
 * Prévia reduzida do InoveJuris usada na tela de configuração. É a mesma
 * linguagem visual das camadas reais, mas isolada: não aplica nada ao app.
 */
export function EnvironmentIdentityPreview({ config }: { config: EnvUiConfig }) {
  const accent = config.theme
    ? {
        logo: 'from-orange-600 to-amber-500',
        strip: 'from-orange-300 via-orange-400 to-orange-600',
        soft: 'border-orange-200 bg-orange-50 text-orange-700',
        active: 'border-orange-200 bg-orange-50 text-orange-700',
      }
    : {
        logo: 'from-blue-600 to-cyan-500',
        strip: 'from-blue-300 via-blue-400 to-blue-600',
        soft: 'border-blue-200 bg-blue-50 text-blue-700',
        active: 'border-blue-200 bg-blue-50 text-blue-700',
      }

  return (
    <div className="overflow-hidden rounded-2xl border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,0.06),0_2px_6px_rgba(20,35,70,0.04)]">
      {/* Aba do navegador */}
      <div className="flex items-end gap-2 bg-[#dde4ee] px-3 pt-2">
        <div className="flex gap-1 pb-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#b6c2d2]" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#b6c2d2]" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#b6c2d2]" />
        </div>
        <div className="flex max-w-[240px] items-center gap-1.5 overflow-hidden rounded-t-md bg-white px-2 py-1 text-[7.5px] font-semibold text-slate-600">
          <span className={cn('h-2 w-2 shrink-0 rounded-[2px] bg-gradient-to-br', accent.logo)} />
          <span className="truncate">
            {config.tabTitle ? '[HOMOLOG] ' : ''}InoveJuris · Dashboard
          </span>
        </div>
      </div>

      {/* Aplicação */}
      <div className="relative overflow-hidden bg-[#f5f7fb]">
        {config.topbar && <div className={cn('h-1 bg-gradient-to-r', accent.strip)} />}

        {config.stripes && (
          <div
            className="pointer-events-none absolute inset-0 z-[2]"
            style={{
              background:
                'repeating-linear-gradient(135deg, rgba(234,88,12,.05) 0 2px, transparent 2px 14px)',
            }}
          />
        )}

        {config.frame && (
          <div className="pointer-events-none absolute inset-0 z-[6] border-[3px] border-amber-400/80" />
        )}

        {config.hazard && (
          <>
            <div
              className="pointer-events-none absolute right-0 top-0 z-[5] h-10 w-10"
              style={{
                background: 'repeating-linear-gradient(45deg,#f59e0b 0 5px,#111827 5px 10px)',
                clipPath: 'polygon(0 0,100% 0,100% 100%)',
              }}
            />
            <div
              className="pointer-events-none absolute bottom-0 left-0 z-[5] h-10 w-10"
              style={{
                background: 'repeating-linear-gradient(45deg,#f59e0b 0 5px,#111827 5px 10px)',
                clipPath: 'polygon(0 0,100% 100%,0 100%)',
              }}
            />
          </>
        )}

        {config.watermark && (
          <div className="pointer-events-none absolute inset-0 z-[2] grid place-items-center overflow-hidden">
            <div className="rotate-[-24deg] scale-150 text-center text-[15px] font-black uppercase leading-[2.3] tracking-[0.08em] text-orange-600/[0.07]">
              Homologação · dados fictícios
              <br />
              Dados fictícios · homologação
              <br />
              Homologação · dados fictícios
            </div>
          </div>
        )}

        <div className="relative z-[1] grid grid-cols-[98px_minmax(0,1fr)]">
          {/* Sidebar */}
          <div
            className={cn(
              'border-r border-slate-200 p-2',
              config.sidebarTint ? 'bg-amber-50' : 'bg-white'
            )}
          >
            <div className="flex items-start gap-1.5 pb-2">
              <span
                className={cn(
                  'grid h-5 w-5 shrink-0 place-items-center rounded-md bg-gradient-to-br text-[6.5px] font-black text-white',
                  accent.logo
                )}
              >
                IJ
              </span>
              <div className="min-w-0">
                <p className="text-[7px] font-extrabold leading-none text-slate-800">InoveJuris</p>
                <p className="mt-0.5 text-[4.5px] font-bold tracking-[0.14em] text-slate-400">SYNAPSE</p>
                {config.logoBadge && (
                  <span
                    className={cn(
                      'mt-1 inline-flex items-center gap-0.5 rounded-full border px-1 py-px text-[4px] font-extrabold uppercase tracking-wide',
                      accent.soft
                    )}
                  >
                    <span className="h-0.5 w-0.5 rounded-full bg-current" />
                    Homologação
                  </span>
                )}
              </div>
            </div>

            {NAV_LINES.map((name, index) => (
              <div
                key={name}
                className={cn(
                  'mb-0.5 flex items-center gap-1 rounded px-1 py-[3px] text-[5.5px] font-semibold',
                  index === 0 ? accent.active : 'text-slate-500'
                )}
              >
                <span className="h-1.5 w-1.5 rounded-[2px] bg-current opacity-60" />
                {name}
              </div>
            ))}
          </div>

          {/* Conteúdo */}
          <div className="min-w-0 p-2">
            <div className="flex items-center gap-1 border-b border-slate-100 pb-1.5">
              <span className="h-4 w-16 rounded border border-slate-200 bg-white" />
              <span className="h-4 flex-1 rounded border border-slate-200 bg-white" />
              {config.headerChip && (
                <span
                  className={cn(
                    'rounded-full border px-1.5 py-px text-[4.5px] font-extrabold uppercase tracking-wide',
                    accent.soft
                  )}
                >
                  Dados fictícios
                </span>
              )}
              <span className="h-1 w-1 rounded-full bg-slate-300" />
              <span
                className={cn(
                  'grid h-4 w-4 place-items-center rounded-full bg-blue-100 text-[4.5px] font-black text-blue-700',
                  config.avatarRing && 'ring-2 ring-amber-400 ring-offset-1'
                )}
              >
                MA
              </span>
            </div>

            <div className="pt-2">
              <div className="h-1.5 w-20 rounded bg-slate-300" />
              <div className="mt-1 h-1 w-28 rounded bg-slate-200" />

              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {[0, 1, 2].map((index) => (
                  <div
                    key={index}
                    className={cn(
                      'relative rounded-md border bg-white p-1.5',
                      index === 0 ? accent.soft : 'border-slate-100'
                    )}
                  >
                    {config.kpiStamp && (
                      <span className="absolute right-1 top-1 rounded-full border border-amber-200 bg-amber-50 px-1 text-[3.5px] font-extrabold uppercase text-amber-700">
                        Sim
                      </span>
                    )}
                    <div className="h-1 w-6 rounded bg-slate-200" />
                    <div className="mt-1 h-2 w-10 rounded bg-slate-300" />
                  </div>
                ))}
              </div>

              <div className="mt-1.5 space-y-1 rounded-md border border-slate-100 bg-white p-1.5">
                {[0, 1, 2, 3].map((index) => (
                  <div key={index} className="flex items-center gap-1">
                    <span className="h-1 rounded bg-slate-200" style={{ width: `${34 + index * 9}px` }} />
                    <span className="h-1 rounded bg-slate-100" style={{ width: `${22 + index * 5}px` }} />
                    <span className="ml-auto h-1.5 w-6 rounded-full bg-slate-100" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {config.ribbon && (
          <div className="relative z-[3] flex items-center justify-center gap-1 border-t border-orange-200 bg-orange-100/90 px-2 py-1 text-[5.5px] font-extrabold uppercase tracking-[0.12em] text-orange-800">
            <AlertTriangle size={6} />
            Ambiente de homologação · dados fictícios
          </div>
        )}

        {config.toast && (
          <div className="absolute bottom-6 right-2 z-[5] flex max-w-[150px] items-start gap-1 rounded-md bg-slate-900 px-2 py-1.5 text-white shadow-lg">
            <span className="grid h-3 w-3 shrink-0 place-items-center rounded-full bg-amber-400/20 text-[5px] font-black text-amber-300">
              !
            </span>
            <div className="min-w-0">
              <p className="text-[5px] font-extrabold leading-tight">Ambiente de homologação</p>
              <p className="mt-0.5 text-[4.5px] leading-tight text-slate-300">
                Dados fictícios para testes.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
